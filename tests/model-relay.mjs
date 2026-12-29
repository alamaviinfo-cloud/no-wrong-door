// Lets the tests use a real AI model without the key ever reaching a page or a file.
//
//   node tests/model-relay.mjs [log file]
//
// You paste the key here, in your own terminal. It is not shown, not saved and not logged:
// it stays in this program's memory until you close it with Ctrl+C. The page under test
// gets a stand-in key and the address http://127.0.0.1:8099/v1 (or the port in RELAY_PORT), and this program adds the
// real key on the way to the provider.
import { createServer } from "node:http";
import { appendFileSync } from "node:fs";
import { Readable } from "node:stream";

const PROVIDERS = [
  { name: "DeepSeek", url: "https://api.deepseek.com", model: "deepseek-flash", extra: { thinking: { type: "disabled" } } },
  { name: "Google AI Studio (has a free tier)", url: "https://generativelanguage.googleapis.com/v1beta/openai", model: "models/gemini-3.8-flash" },
  { name: "OpenRouter", url: "https://openrouter.ai/api/v1", model: "qwen/qwen3.8-flash" },
  { name: "OpenAI", url: "https://api.openai.com/v1", model: "gpt-4.1-mini" },
  { name: "Anthropic (Claude)", url: "https://api.anthropic.com/v1", model: "claude-haiku-5-5" },
  { name: "Otari", url: "https://api.otari.ai/api/v1", model: "alibaba/qwen3.8-flash" },
];
const PORT = Number(process.env.RELAY_PORT || 8099);
/** A hard stop on what one run can spend. */
const MAX_REQUESTS = 200;
const MAX_BODY = 200_000;
const MAX_TOKENS = 1500;

/** Read one line from the terminal. When hidden, nothing is printed. */
function ask(question, hidden = false) {
  process.stdout.write(question);
  return new Promise((resolve) => {
    let text = "";
    const input = process.stdin;
    if (input.isTTY) {
      input.setRawMode(true);
    }
    input.setEncoding("utf8");
    input.resume();
    const onData = (part) => {
      // Terminals wrap pasted text in these marks.
      for (const letter of part.replace(/\x1b\[20[01]~/g, "")) {
        if (letter === "\x03") {
          process.stdout.write("\n");
          process.exit(130);
        }
        if (letter === "\r" || letter === "\n") {
          input.off("data", onData);
          input.pause();
          process.stdout.write("\n");
          resolve(text.trim());
          return;
        }
        if (letter === "\x7f") {
          text = text.slice(0, -1);
          if (!hidden) {
            process.stdout.write("\b \b");
          }
        } else if (letter >= " ") {
          // Only a digit is shown, so a key pasted at the wrong question stays off the screen.
          text += letter;
          if (!hidden && /\d/.test(letter) && part.length === 1) {
            process.stdout.write(letter);
          }
        }
      }
    };
    input.on("data", onData);
  });
}

console.log("Which provider is your key from?");
PROVIDERS.forEach((entry, index) => console.log(`  ${index + 1}) ${entry.name}`));
let provider = null;
while (!provider) {
  const answer = await ask("Number (1-6): ");
  provider = PROVIDERS[Number(answer) - 1];
  if (!provider) {
    console.log("Type a number from 1 to 6 first. The key comes next.");
  }
}
const upstream = process.env.RELAY_UPSTREAM || provider.url;
let key = "";
while (!key) {
  key = await ask("Paste the key and press Enter (it is not shown): ", true);
  if (!/^[\x21-\x7e]{16,}$/.test(key)) {
    console.log("That does not look like a key. Try again.");
    key = "";
    continue;
  }
  process.stdout.write("Trying it… ");
  const check = await fetch(`${upstream}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: provider.model, messages: [{ role: "user", content: "Say OK." }], ...provider.extra }),
  }).catch(() => ({ ok: false, status: "no connection" }));
  // The provider's own text is not printed: some repeat part of the key in it.
  if (!check.ok) {
    const why = { 400: "the model or the request was refused", 401: "the key is not valid", 402: "no credit", 403: "not allowed", 404: "model not found", 429: "over a limit or out of credit" }[check.status] || "";
    console.log(`it failed (${check.status}${why ? `: ${why}` : ""}).`);
    key = "";
  }
}
console.log("the key works.");

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Private-Network": "true" };
let count = 0;
const note = (entry) => process.argv[2] && appendFileSync(process.argv[2], `${JSON.stringify(entry)}\n`);

createServer(async (request, response) => {
  const reply = (status, body) => response.writeHead(status, { ...cors, "Content-Type": "application/json" }).end(JSON.stringify(body));
  if (request.method === "OPTIONS") {
    response.writeHead(204, cors).end();
    return;
  }
  if (request.method === "GET") {
    reply(200, { object: "list", data: [{ id: provider.model, object: "model" }] });
    return;
  }
  // Only the test's stand-in key may spend, so no other page on this computer can.
  if (request.headers.authorization !== "Bearer stand-in") {
    reply(401, { error: { message: "This relay serves only the tests." } });
    return;
  }
  let text = "";
  for await (const part of request) {
    text += part;
    if (text.length > MAX_BODY) {
      reply(413, { error: { message: "Too long for this test relay." } });
      return;
    }
  }
  count += 1;
  if (count > MAX_REQUESTS) {
    reply(429, { error: { message: "This test run has used all its requests." } });
    return;
  }
  try {
    const body = { ...JSON.parse(text), model: provider.model, max_tokens: MAX_TOKENS, ...provider.extra };
    const answer = await fetch(`${upstream}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    process.stdout.write(`\rRequests: ${count} / ${MAX_REQUESTS}  (last: ${answer.status}) `);
    if (!answer.ok) {
      const reason = (await answer.text()).replaceAll(key, "[key]").replace(/\b(sk|gsk|AIza|otk)[\w*.-]{6,}/g, "[key]").slice(0, 400);
      note({ status: answer.status, reason });
      reply(answer.status, { error: { message: `The provider answered ${answer.status}.` } });
      return;
    }
    const chunks = [];
    response.writeHead(200, { ...cors, "Content-Type": answer.headers.get("content-type") || "application/json" });
    const stream = Readable.fromWeb(answer.body);
    stream.on("data", (chunk) => chunks.push(chunk));
    stream.on("end", () => note({ messages: body.messages, answer: Buffer.concat(chunks).toString("utf8") }));
    stream.on("error", () => response.end());
    stream.pipe(response);
  } catch {
    if (!response.headersSent) {
      reply(502, { error: { message: "The provider could not be reached." } });
    } else {
      response.end();
    }
  }
}).listen(PORT, "127.0.0.1", () => console.log("Ready. Leave this window open and run the tests in another one. Ctrl+C ends it and forgets the key."));
