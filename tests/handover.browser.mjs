// The whole handover in a real Chrome, with the scripted stand-in model:
// Lantern House is full, two neighbours are asked after a yes, and Rivergate takes the
// request in its own window. Needs `npm start` running. Pictures go to the given folder.
//
//   node tests/handover.browser.mjs [picture folder] [local|public]
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PICTURES = process.argv[2];
const SITES = JSON.parse(await readFile(new URL(`../neighbourhood/addresses.${process.argv[3] || "local"}.json`, import.meta.url), "utf8"));
const START = SITES["lantern-house"];
const NEIGHBOURS = [SITES["rivergate-food-bank"], SITES["millbrook-warm-homes"]];
const MODEL = `http://127.0.0.1:${process.env.MODEL_PORT || 8099}/v1`;
const NAME = "Zeynab Testperson";
const PHONE = "555 010 7788";
const folder = await mkdtemp(path.join(os.tmpdir(), "no-wrong-door-"));
const log = path.join(folder, "model.log");
const model = spawn(process.execPath, [fileURLToPath(new URL("scripted-model.mjs", import.meta.url)), log], { stdio: ["ignore", "pipe", "inherit"] });
await new Promise((resolve) => model.stdout.once("data", resolve));
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, userDataDir: path.join(folder, "profile"), args: [
  "--window-size=1280,1000",
  // The published page is https and the stand-in model runs on this computer.
  "--disable-features=LocalNetworkAccessChecks",
] });

const picture = async (page, name) => {
  if (PICTURES) {
    await page.screenshot({ path: path.join(PICTURES, `${name}.png`) });
  }
};

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 2 });
  const contacted = [];
  page.on("request", (request) => contacted.push(request.url()));
  await page.goto(`${START}/`);
  await page.evaluate((model) => {
    sessionStorage.setItem("nsweb-byok-tab-key", "stand-in");
    sessionStorage.setItem("nsweb-byok-key", "stand-in");
    sessionStorage.setItem("nsweb-byok-model", "scripted");
    sessionStorage.setItem("nsweb-byok-router", model);
  }, MODEL);
  await page.reload();
  await page.waitForFunction(() => document.querySelector("#assistant-status").textContent.includes("ready"));
  contacted.length = 0;
  const say = async (text) => {
    await page.type("#ns-input", text);
    await page.click("#ns-send");
  };
  const press = async (label) => {
    const handle = await page.waitForFunction((wanted) => [...document.querySelectorAll("#ns-msgs button")]
      .find((button) => button.textContent.trim() === wanted && !button.disabled), {}, label);
    await handle.evaluate((button) => button.scrollIntoView({ block: "center" }));
    return handle;
  };

  await say("We are 5 at home with a baby, in Mill Row. We need a food parcel, nappies and blankets this week.");
  const first = await press("Allow");
  assert.deepEqual(contacted.filter((url) => NEIGHBOURS.includes(new URL(url).origin)), [], "No neighbour is contacted before the visitor agrees.");
  await picture(page, "consent");
  await first.click();
  await (await press("Allow")).click();
  await page.waitForFunction(() => document.querySelector("#ns-msgs").textContent.includes("Shall I send"));
  await picture(page, "answer");

  await say("Yes please");
  await (await press("Allow")).click();
  const open = await press("Open Rivergate Food Bank");
  const popup = new Promise((resolve) => page.once("popup", resolve));
  await open.click();
  const desk = await popup;
  await desk.setViewport({ width: 720, height: 860, deviceScaleFactor: 2 });
  await desk.waitForSelector("#window-name");
  assert.equal(new URL(desk.url()).origin, NEIGHBOURS[0], "The window belongs to the food bank.");
  await desk.click("button[type=submit]");
  assert.equal(await desk.$$eval(".error:not([hidden])", (lines) => lines.length), 3, "Empty fields are refused.");
  await desk.type("#window-name", NAME);
  await desk.type("#window-phone", PHONE);
  await desk.click("input[name=consent]");
  assert.equal(await desk.$$eval(".error:not([hidden])", (lines) => lines.length), 0, "Errors go away once fixed.");
  assert.match(await desk.$eval("main", (element) => element.textContent), /You came here from Lantern House/);
  await picture(desk, "window");
  await desk.click("button[type=submit]");
  await page.waitForFunction(() => document.querySelector("#handoffs-list code"), { timeout: 20000 });
  await page.waitForFunction(() => document.querySelector("#ns-msgs").textContent.includes("Done. Your code"));
  const code = await page.$eval("#handoffs-list code", (element) => element.textContent);
  await page.$eval("#handoffs", (element) => element.scrollIntoView({ behavior: "instant" }));
  await picture(page, "done");

  // The same question without AI: the form opens the doors.
  const plain = await browser.newPage();
  await plain.setViewport({ width: 1280, height: 900, deviceScaleFactor: 2 });
  const quietStart = [];
  plain.on("request", (request) => quietStart.push(request.url()));
  await plain.goto(`${START}/#ask=food_parcel+baby_supplies+warm_bedding+housing.mill_row.5.1.this_week`);
  await plain.waitForSelector(".door-column.closed .door-action");
  assert.deepEqual(quietStart.filter((url) => NEIGHBOURS.includes(new URL(url).origin)), [], "The page reads no neighbour's list by itself.");
  await plain.click("#ask-form button[type=submit]");
  await plain.waitForFunction(() => document.querySelectorAll(".door-column.open").length === 2);
  assert.match(await plain.$eval("#street", (element) => element.textContent), /town hall, housing desk/);
  await new Promise((resolve) => setTimeout(resolve, 900));
  await plain.$eval("#doors", (element) => element.scrollIntoView({ behavior: "instant" }));
  await picture(plain, "doors");

  const seen = await readFile(log, "utf8");
  assert.ok(!seen.includes(NAME) && !seen.includes(PHONE), "The model never sees the name or the number.");
  const stored = await page.evaluate(() => JSON.stringify([{ ...sessionStorage }, document.body.textContent]));
  assert.ok(!stored.includes(NAME) && !stored.includes(PHONE), "Neither does the page that handed the family over.");
  console.log(`PASS: handed over with code ${code}. The model saw ${seen.trim().split("\n").length} requests, none with a name or number.`);
} catch (error) {
  console.error("FAIL", error);
  process.exitCode = 1;
} finally {
  model.kill();
  // Chrome can take minutes to close by itself.
  browser.process().kill("SIGKILL");
}
process.exit();
