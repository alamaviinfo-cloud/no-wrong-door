// A stand-in for an AI provider, for trying the whole conversation without a key.
// It speaks the OpenAI chat format and follows a fixed script. It is not a language model.
//
//   node tests/scripted-model.mjs [log file]
//
// Then choose "Custom" in the assistant's settings with the address
// http://127.0.0.1:8099/v1, the model "scripted" and any text as the key.
import { createServer } from "node:http";
import { appendFileSync } from "node:fs";

const PORT = Number(process.env.MODEL_PORT || 8099);
const FACTS = { area: "mill_row", people: 5, babies: 1, urgency: "this_week" };
const ASK_FOOD = "Food parcel and nappies, Mill Row, 5 people, 1 baby, within 7 days. Which day?";
const ASK_BEDS = "Blankets, Mill Row, 5 people, 1 baby, within 7 days. Which day?";
const YES_FOOD = "The visitor said yes, please request it: food parcel and nappies, Mill Row, 5 people, 1 baby, within 7 days.";

/** Decides the next step from the agent that asks and what has happened in this turn. */
class Script {
  static next(body) {
    const system = body.messages.filter((entry) => entry.role === "system").map((entry) => entry.content).join("\n");
    const turn = body.messages.slice(body.messages.findLastIndex((entry) => entry.role === "user"));
    const said = String(turn[0].content);
    const results = turn.filter((entry) => entry.role === "tool").map((entry) => String(entry.content));
    const tools = (body.tools || []).map((tool) => tool.function.name);
    if (tools.includes("website_request_help")) {
      return Script.neighbour(said, results, system);
    }
    if (tools.includes("website_show_doors")) {
      return /yes/i.test(said) ? Script.afterYes(results) : Script.firstTurn(results);
    }
    return { text: "The script has nothing for this agent." };
  }

  static firstTurn(results) {
    if (results.length === 0) {
      return { call: ["website_check_help", { needs: ["food_parcel", "baby_supplies", "warm_bedding"], ...FACTS }] };
    }
    if (results.length === 1) {
      return { call: ["rivergate_food_bank", { request: ASK_FOOD }] };
    }
    if (results.length === 2) {
      return { call: ["millbrook_warm_homes", { request: ASK_BEDS }] };
    }
    return { text: `We have no food place in time, so I asked our neighbours.\n\n- ${Script.said(results[1])}\n- ${Script.said(results[2])}\n\nShall I send the request to Rivergate Food Bank?` };
  }

  static afterYes(results) {
    if (results.length === 0) {
      return { call: ["rivergate_food_bank", { request: YES_FOOD }] };
    }
    const code = /[A-Z0-9]{2,4}-[A-Z0-9]{4}/.exec(results[0]);
    if (!code) {
      return { text: `It was not sent. ${Script.said(results[0])}` };
    }
    if (results.length === 1) {
      return { call: ["website_note_request", { door: "Rivergate Food Bank", reference: code[0], items: ["Food parcel", "Nappies and baby milk"] }] };
    }
    return { text: `Done. Your code at Rivergate Food Bank is **${code[0]}**. They will call you.` };
  }

  static neighbour(said, results) {
    const needs = /blankets/i.test(said) ? ["warm_bedding"] : ["food_parcel", "baby_supplies"];
    if (results.length === 0) {
      return { call: ["website_check_help", { needs, ...FACTS }] };
    }
    const days = JSON.parse(results[0]).result.results.map((entry) => `${entry.title}: ${entry.day || entry.reason}`);
    if (/said yes/i.test(said)) {
      if (results.length === 1) {
        return { call: ["website_request_help", { needs, ...FACTS }] };
      }
      const receipt = JSON.parse(results[1]).result;
      return { text: receipt?.ok ? `Requested. The code is ${receipt.reference}. ${days.join(". ")}.` : `Nothing was requested. ${receipt?.reason || results[1]}` };
    }
    return { text: `${JSON.parse(results[0]).result.door} can help. ${days.join(". ")}.` };
  }

  static said(result) {
    try {
      return JSON.parse(result).text || result;
    } catch {
      return result;
    }
  }
}

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
createServer((request, response) => {
  if (request.method !== "POST") {
    response.writeHead(request.method === "OPTIONS" ? 204 : 200, { ...cors, "Content-Type": "application/json" });
    response.end(request.method === "OPTIONS" ? "" : JSON.stringify({ object: "list", data: [{ id: "scripted", object: "model" }] }));
    return;
  }
  let text = "";
  request.on("data", (part) => { text += part; });
  request.on("end", () => {
    const body = JSON.parse(text);
    const step = Script.next(body);
    if (process.argv[2]) {
      appendFileSync(process.argv[2], `${JSON.stringify({ messages: body.messages.slice(1), step })}\n`);
    }
    const message = step.call
      ? { role: "assistant", content: null, tool_calls: [{ index: 0, id: `call_${Date.now()}`, type: "function", function: { name: step.call[0], arguments: JSON.stringify(step.call[1]) } }] }
      : { role: "assistant", content: step.text };
    const finish = step.call ? "tool_calls" : "stop";
    if (body.stream) {
      response.writeHead(200, { ...cors, "Content-Type": "text/event-stream" });
      const chunk = (delta, reason) => response.write(`data: ${JSON.stringify({ id: "script", object: "chat.completion.chunk", model: "scripted", choices: [{ index: 0, delta, finish_reason: reason }] })}\n\n`);
      chunk(message, null);
      chunk({}, finish);
      response.end("data: [DONE]\n\n");
    } else {
      response.writeHead(200, { ...cors, "Content-Type": "application/json" });
      response.end(JSON.stringify({ id: "script", object: "chat.completion", model: "scripted", choices: [{ index: 0, message, finish_reason: finish }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }));
    }
  });
}).listen(PORT, "127.0.0.1", () => console.log(`Scripted model: http://127.0.0.1:${PORT}/v1`));
