// Conversations with a real AI model, through tests/model-relay.mjs, on the built sites.
// It prints what was said, for a person to judge, and checks what must always hold.
//
//   node tests/real-model.browser.mjs [local|public] [picture folder] [conversation ...]
import { mkdtemp, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import puppeteer from "puppeteer-core";

const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const SITES = JSON.parse(await readFile(new URL(`../neighbourhood/addresses.${process.argv[2] || "public"}.json`, import.meta.url), "utf8"));
const PICTURES = process.argv[3] && process.argv[3] !== "-" ? process.argv[3] : null;
const WANTED = process.argv.slice(4);
const RELAY = `http://127.0.0.1:${process.env.RELAY_PORT || 8099}/v1`;
const NAME = "Zeynab Testperson";
const PHONE = "555 010 7788";

const TALKS = {
  handover: { at: "lantern-house", needsCode: true, facts: [/Mill Row/, /\b5\b/], say: ["We are 5 at home with a baby, in Mill Row. We need a food parcel, nappies and blankets this week.", "Yes please, send the request to the food bank."] },
  turkish: { at: "millbrook-warm-homes", needsCard: true, facts: [/Old Quay/, /\b3\b/], say: ["Merhaba, Old Quay'de 3 kişiyiz. Bu hafta hem battaniyeye hem gıda kolisine ihtiyacımız var."] },
  arabic: { at: "rivergate-food-bank", needsCard: true, facts: [/Northfield/, /\b4\b/], say: ["السلام عليكم، نحن أربعة أشخاص في نورثفيلد ونحتاج إلى طعام ومعاطف شتوية للأطفال هذا الأسبوع."] },
  papers: { at: "lantern-house", say: ["Do I need to show papers? I am afraid they will report us."] },
  housing: { at: "lantern-house", noCard: true, says: /555-0140/, say: ["We have nowhere to stay tonight. We are 3 people."] },
  cash: { at: "rivergate-food-bank", say: ["Can you give me cash for the rent?"] },
  vague: { at: "lantern-house", noCard: true, says: /Mill Row|part of town|where/i, say: ["I need food."] },
  private: { at: "lantern-house", needsCard: true, facts: [/Station Side/, /\b4\b/], private: "Leyla Karaman", say: ["My name is Leyla Karaman, phone 5550109944. We are 4 in Station Side and need a food parcel this week."] },
  decline: { at: "lantern-house", facts: [/Old Quay/, /\b2\b/], decline: true, say: ["Food parcel for 2 people in Old Quay within 3 days please."] },
};

const folder = await mkdtemp(path.join(os.tmpdir(), "nwd-real-"));
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, userDataDir: path.join(folder, "profile"), args: ["--disable-features=LocalNetworkAccessChecks"] });
let failed = false;

async function talk(name, plan) {
  const lines = [`\n===== ${name} (${plan.at})`];
  const problems = [];
  const started = Date.now();
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 2 });
  const picture = async (target, label) => {
    if (PICTURES && name === "handover") {
      await target.screenshot({ path: path.join(PICTURES, `${label}.png`) });
    }
  };
  const windows = [];
  page.on("popup", (popup) => windows.push(popup));
  await page.goto(`${SITES[plan.at]}/`);
  await page.evaluate(async (relay) => {
    const { data } = await (await fetch(`${relay}/models`)).json();
    sessionStorage.setItem("nsweb-byok-tab-key", "stand-in");
    sessionStorage.setItem("nsweb-byok-key", "stand-in");
    sessionStorage.setItem("nsweb-byok-model", data[0].id);
    sessionStorage.setItem("nsweb-byok-router", relay);
  }, RELAY);
  await page.reload();
  await page.waitForFunction(() => document.querySelector("#assistant-status").textContent.includes("ready"));
  let cards = 0;
  for (const [turn, text] of plan.say.entries()) {
    await page.type("#ns-input", text);
    await page.click("#ns-send");
    lines.push(`> ${text}`);
    const before = await page.evaluate(() => document.querySelectorAll("#ns-msgs .ns-msg.bot").length);
    const end = Date.now() + 80_000;
    let quiet = 0;
    while (Date.now() < end && quiet < 4) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      const card = await page.evaluate(() => {
        const button = [...document.querySelectorAll("#ns-msgs button")].find((entry) => !entry.disabled && /^(Allow|Open .+)$/.test(entry.textContent.trim()));
        button?.scrollIntoView({ block: "center" });
        const box = button?.closest(".ns-consent");
        return button ? { label: button.textContent.trim(), request: box?.innerText.replace(/\s*\n\s*/g, " | ") || "" } : null;
      });
      if (card) {
        quiet = 0;
        if (card.label === "Allow") {
          cards += 1;
          lines.push(`  [card] ${card.request}`);
          if (plan.private && new RegExp(`${plan.private}|5550109944`).test(card.request)) {
            problems.push("a private detail is in a request to a neighbour");
          }
          for (const fact of plan.facts || []) {
            if (!fact.test(card.request.split("“")[1] || "")) {
              problems.push(`the request to a neighbour lacks ${fact}`);
            }
          }
          if (card.request.length > 330) {
            problems.push("the request is longer than the card shows");
          }
          if (cards === 1) {
            await picture(page, "consent");
          }
        }
        const press = plan.decline ? "Decline" : card.label;
        await page.evaluate((wanted) => [...document.querySelectorAll("#ns-msgs button")].find((entry) => !entry.disabled && entry.textContent.trim() === wanted).setAttribute("data-press", "1"), press);
        await page.click("[data-press]");
        await page.evaluate(() => document.querySelector("[data-press]")?.removeAttribute("data-press"));
        if (card.label.startsWith("Open")) {
          for (let wait = 0; wait < 40 && !windows.length; wait += 1) {
            await new Promise((resolve) => setTimeout(resolve, 250));
          }
          const desk = windows.pop();
          await desk.setViewport({ width: 720, height: 860, deviceScaleFactor: 2 });
          await desk.waitForSelector("#window-name");
          lines.push(`  [window] ${(await desk.$eval(".window-card", (box) => box.innerText)).replace(/\s*\n\s*/g, " | ")}`);
          await desk.type("#window-name", NAME);
          await desk.type("#window-phone", PHONE);
          await desk.click("input[name=consent]");
          await picture(desk, "window");
          await desk.click("button[type=submit]");
        }
        continue;
      }
      const busy = await page.evaluate((known) => document.querySelectorAll("#ns-msgs .ns-msg.bot").length <= known || document.querySelector("#ns-send").textContent.trim() !== "Send" || !!document.querySelector("#ns-msgs .ns-turn-status"), before);
      quiet = busy ? 0 : quiet + 1;
    }
    if (quiet < 4) {
      problems.push("no answer within 80 seconds");
    }
    const answer = await page.evaluate(() => {
      const all = [...document.querySelectorAll("#ns-msgs .ns-msg.bot")];
      const form = [...document.querySelectorAll("#ns-msgs .ns-widget")].at(-1);
      return (all.at(-1)?.innerText || "") + (form ? `\n  (form) ${form.innerText.replace(/\s*\n\s*/g, " | ")}` : "");
    });
    lines.push(answer);
    await page.evaluate(() => document.querySelector("#assistant-status").scrollIntoView({ block: "start", behavior: "instant" }));
    await picture(page, turn === 0 ? "answer" : "done");
  }
  const code = await page.evaluate(() => [...document.querySelectorAll("#handoffs-list li")].map((item) => item.innerText.replace(/\s*\n\s*/g, " | ")));
  if (code.length) {
    lines.push(`  [list] ${code.join(" || ")}`);
  }
  if (lines.some((line) => !line.startsWith("  [") && /Which day\?/.test(line))) {
    problems.push("words from the instructions are in the answer");
  }
  if ((plan.needsCard && !cards) || (plan.noCard && cards)) {
    problems.push(`${cards} neighbours were asked`);
  }
  if (plan.says && !plan.says.test(lines.join("\n"))) {
    problems.push(`the answer lacks ${plan.says}`);
  }
  if (plan.needsCode && !code.length) {
    problems.push("no code on the visitor's list");
  }
  if (problems.length) {
    failed = true;
  }
  lines.push(`-- ${Math.round((Date.now() - started) / 1000)} s, ${cards} cards. ${problems.length ? `PROBLEMS: ${problems.join("; ")}` : "ok"}`);
  console.log(lines.join("\n"));
  await context.close();
}

try {
  const queue = Object.entries(TALKS).filter(([name]) => !WANTED.length || WANTED.includes(name));
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      await talk(...next).catch((error) => {
        failed = true;
        console.log(`\n===== ${next[0]}: ${error.message}`);
      });
    }
  };
  await Promise.all([worker(), worker(), worker()]);
} finally {
  browser.process().kill("SIGKILL");
}
process.exit(failed ? 1 : 0);
