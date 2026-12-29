// One charity's door: what it can do, for whom, and on which day it next has a place.
// The page, the assistant and the neighbours' assistants all ask this one class.
import { Calendar } from "./calendar.js";

/** Answers "can this charity help with this, there, that soon?" from its published list. */
export class Door {
  /** How soon the help is needed: the words people see, and the last day that still counts. */
  static URGENCY = {
    today: { label: "Today", days: 0 },
    this_week: { label: "In the next 7 days", days: 7 },
    can_wait: { label: "It can wait", days: 60 },
  };

  static MAX_PEOPLE = 15;
  static MAX_BABIES = 4;
  static WEEKS_AHEAD = 9;

  /**
   * :param data: The charity's published list (door.json).
   * :param shared: The words the whole neighbourhood uses (needs, areas, signposts).
   */
  constructor(data, shared) {
    this.data = data;
    this.shared = shared;
  }

  /** The published list of services, with the next free day of each. */
  services() {
    return this.data.services.map((service) => {
      const next = this.nextPlace(service);
      return {
        need: service.need,
        title: this.shared.needs[service.need],
        what: service.what,
        areas: service.areas.map((area) => this.shared.areas[area]),
        days: service.days,
        nextDate: next ? next.date : null,
        nextDay: next ? Calendar.label(next.date) : "No free place in the next two months",
        placesLeftThatWeek: next ? next.left : 0,
        bring: service.bring,
      };
    });
  }

  /**
   * The first day this service has a free place.
   *
   * "taken" counts the places already given in this week, the next week and so on. Weeks
   * after the list has none taken. A service with "sameDayUntil" can still be had today
   * before that hour. Every other one starts tomorrow.
   */
  nextPlace(service) {
    const today = Calendar.today();
    const first = Calendar.hour() < (service.sameDayUntil ?? 0) ? today : Calendar.add(today, 1);
    const monday = Calendar.monday(today);
    for (let week = 0; week < Door.WEEKS_AHEAD; week += 1) {
      const left = service.weekly - (service.taken[week] || 0);
      if (left <= 0) {
        continue;
      }
      for (let offset = 0; offset < 7; offset += 1) {
        const date = Calendar.add(monday, week * 7 + offset);
        if (date >= first && service.days.includes(Calendar.weekday(date))) {
          return { date, left };
        }
      }
    }
    return null;
  }

  /**
   * Check a household's situation before anything else.
   *
   * :return: A message for the visitor, or null when the situation is complete.
   */
  situationProblem({ area, people, babies = 0, urgency }) {
    if (!Object.hasOwn(this.shared.areas, area)) {
      return { field: "area", reason: "Choose the part of town you live in." };
    }
    if (!Number.isInteger(people) || people < 1 || people > Door.MAX_PEOPLE) {
      return { field: "people", reason: `Say how many people live with you, from 1 to ${Door.MAX_PEOPLE}.` };
    }
    if (!Number.isInteger(babies) || babies < 0 || babies > Door.MAX_BABIES) {
      return { field: "babies", reason: `Say how many babies under 2 there are, from 0 to ${Door.MAX_BABIES}.` };
    }
    if (babies >= people) {
      return { field: "babies", reason: "Count the babies in the number of people too." };
    }
    if (!Object.hasOwn(Door.URGENCY, urgency)) {
      return { field: "urgency", reason: "Say how soon you need it." };
    }
    return null;
  }

  /**
   * Answer for one need.
   *
   * :return: {canHelp, need, title, reasonCode, reason, ...}. When canHelp is true, also
   *   the day, what the household gets and what to bring.
   */
  check(need, situation) {
    const title = this.shared.needs[need];
    const answer = { door: this.data.name, need, title };
    if (!title) {
      return { ...answer, canHelp: false, reasonCode: "unknown", reason: "We do not know this kind of help." };
    }
    const problem = this.situationProblem(situation);
    if (problem) {
      return { ...answer, canHelp: false, reasonCode: "incomplete", ...problem };
    }
    const service = this.data.services.find((entry) => entry.need === need);
    if (!service) {
      return { ...answer, canHelp: false, reasonCode: "not_offered", reason: `${this.data.name} does not do this.` };
    }
    if (!service.areas.includes(situation.area)) {
      const names = service.areas.map((area) => this.shared.areas[area]);
      return {
        ...answer,
        canHelp: false,
        reasonCode: "outside_area",
        reason: `${this.data.name} does this only in ${Door.list(names)}.`,
      };
    }
    if (service.needsBaby && !(situation.babies > 0)) {
      return { ...answer, canHelp: false, reasonCode: "no_baby", reason: "This is for homes with a baby under 2." };
    }
    const next = this.nextPlace(service);
    const last = Calendar.add(Calendar.today(), Door.URGENCY[situation.urgency].days);
    if (!next || next.date > last) {
      return {
        ...answer,
        canHelp: false,
        reasonCode: "too_late",
        nextDate: next ? next.date : null,
        reason: next
          ? `The next free place is ${Calendar.label(next.date)}, which is later than you need.`
          : "There is no free place in the next two months.",
      };
    }
    return {
      ...answer,
      canHelp: true,
      reasonCode: "ok",
      date: next.date,
      day: Calendar.label(next.date),
      placesLeftThatWeek: next.left,
      what: service.what,
      bring: service.bring,
      reason: `${this.data.name} has a place on ${Calendar.label(next.date)}.`,
    };
  }

  /** Answer for several needs at once, with a place to turn for needs no charity covers. */
  checkAll(needs, situation) {
    const problem = this.situationProblem(situation);
    if (problem) {
      return { ok: false, ...problem };
    }
    const results = [...new Set(needs)].map((need) => {
      const answer = this.check(need, situation);
      const signpost = this.shared.signposts[need];
      return signpost && !answer.canHelp ? { ...answer, signpost } : answer;
    });
    return { ok: true, door: this.data.name, today: Calendar.today(), results };
  }

  /** Join names for a sentence, such as "Old Quay, Mill Row and Station Side". */
  static list(names) {
    if (names.length < 2) {
      return names.join("");
    }
    return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  }
}
