// The rules that decide what a family is told.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Calendar } from "../template/js/calendar.js";
import { Door } from "../template/js/door.js";
import { Requests } from "../template/js/requests.js";

const read = async (name) => JSON.parse(await readFile(new URL(`../neighbourhood/${name}.json`, import.meta.url), "utf8"));
const shared = await read("shared");
const lantern = new Door(await read("doors/lantern-house"), shared);
const rivergate = new Door(await read("doors/rivergate-food-bank"), shared);
const home = { area: "mill_row", people: 5, babies: 1, urgency: "this_week" };
Calendar.fixedToday = "2027-01-06"; // A Wednesday.
Calendar.fixedHour = 10;

test("a full charity says its next day, and a neighbour has one in time", () => {
  const full = lantern.check("food_parcel", home);
  assert.deepEqual([full.canHelp, full.reasonCode, full.nextDate], [false, "too_late", "2027-01-26"]);
  const free = rivergate.check("food_parcel", home);
  assert.deepEqual([free.canHelp, free.date], [true, "2027-01-07"]);
});

test("the same full charity can help when it can wait", () => {
  const answer = lantern.check("food_parcel", { ...home, urgency: "can_wait" });
  assert.deepEqual([answer.canHelp, answer.date], [true, "2027-01-26"]);
});

test("today means today: only a same-day service counts", () => {
  assert.equal(rivergate.check("food_parcel", { ...home, urgency: "today" }).reasonCode, "too_late");
  assert.equal(rivergate.check("hot_meal", { ...home, urgency: "today" }).date, "2027-01-06");
  Calendar.fixedHour = 17;
  assert.equal(rivergate.check("hot_meal", { ...home, urgency: "today" }).reasonCode, "too_late");
  assert.equal(rivergate.check("hot_meal", home).date, "2027-01-07");
  Calendar.fixedHour = 10;
});

test("a week that is over moves to the next one, also across a month", () => {
  Calendar.fixedToday = "2027-01-31"; // A Sunday: no pickup day is left this week.
  assert.equal(rivergate.check("food_parcel", home).date, "2027-02-02");
  Calendar.fixedToday = "2027-01-06";
});

test("area, baby and unknown services are refused with a reason", () => {
  assert.equal(rivergate.check("food_parcel", { ...home, area: "northfield" }).reasonCode, "outside_area");
  assert.equal(rivergate.check("baby_supplies", { ...home, babies: 0 }).reasonCode, "no_baby");
  assert.equal(rivergate.check("school_kit", home).reasonCode, "not_offered");
});

test("a need nobody covers still comes with a place to turn", () => {
  const { results } = lantern.checkAll(["housing", "food_parcel"], home);
  assert.match(results[0].signpost, /town hall/);
  assert.equal(results[1].signpost, undefined);
});

test("an impossible household is refused and names the field", () => {
  assert.equal(lantern.checkAll(["food_parcel"], { ...home, area: "" }).field, "area");
  assert.equal(lantern.checkAll(["food_parcel"], { ...home, people: 16 }).field, "people");
  assert.equal(lantern.checkAll(["food_parcel"], { ...home, people: 1, babies: 1 }).field, "babies");
});

test("a request needs a free day, a name, a number and a yes", async () => {
  const requests = new Requests(rivergate);
  const person = { name: "Amal", phone: "+90 555 010 22 33", consent: true };
  const receipt = await requests.send(["food_parcel", "baby_supplies"], home, person);
  assert.match(receipt.reference, /^RG-[A-Z2-9]{4}$/);
  assert.equal(receipt.items.length, 2);
  assert.ok(!JSON.stringify(receipt).includes("Amal"));
  assert.equal((await requests.send(["food_parcel", "school_kit"], home, person)).ok, false);
  assert.deepEqual(Object.keys((await requests.send(["food_parcel"], home, { name: " ", phone: "12", consent: false })).errors), ["name", "phone", "consent"]);
});
