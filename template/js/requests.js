// Sends one request for help to this charity, with the person's own contact details.
// A name and a phone number go from the form to the charity. No assistant sees them.
import { Door } from "./door.js";
import { EchoDeskInbox } from "./echodesk-inbox.js";

/** Checks and sends a request, for the page's form and for the window a neighbour opens. */
export class Requests {
  static LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

  constructor(door) {
    this.door = door;
    this.inbox = door.data.echodesk ? new EchoDeskInbox(door.data.echodesk) : null;
  }

  /** Messages by field for the contact details, empty when all is fine. */
  static contactErrors({ name, phone, consent }) {
    const errors = {};
    if (!String(name || "").trim()) {
      errors.name = "Tell us what to call you. A first name is enough.";
    }
    const digits = String(phone || "").replace(/\D/g, "");
    if (digits.length < 7 || digits.length > 15 || /[^\d\s()+.-]/.test(phone)) {
      errors.phone = "Write a phone number we can call, with 7 to 15 digits.";
    }
    if (consent !== true) {
      errors.consent = "We need your yes to keep your name and number for this request.";
    }
    return errors;
  }

  /** Ask the charity's own case system for its form early, so sending is quick. */
  async prepare() {
    if (this.inbox) {
      await this.inbox.prepare();
    }
  }

  /**
   * Check a request without sending it.
   *
   * :param needs: One or more needs, asked together.
   * :return: {ok: true, items} with a day for each need, or {ok: false, reason}.
   */
  plan(needs, situation) {
    const items = [];
    for (const need of new Set(needs)) {
      const answer = this.door.check(need, situation);
      if (!answer.canHelp) {
        return { ok: false, reason: `${answer.title || need}: ${answer.reason}` };
      }
      items.push(answer);
    }
    if (!items.length) {
      return { ok: false, reason: "Choose at least one thing you need." };
    }
    return { ok: true, items };
  }

  /**
   * Send the request.
   *
   * :return: {ok: true, reference, items, storedIn} or {ok: false, reason, errors}.
   */
  async send(needs, situation, contact) {
    const plan = this.plan(needs, situation);
    if (!plan.ok) {
      return plan;
    }
    const errors = Requests.contactErrors(contact);
    if (Object.keys(errors).length) {
      return { ok: false, reason: Object.values(errors)[0], errors };
    }
    const receipt = {
      ok: true,
      door: this.door.data.name,
      items: plan.items.map(({ need, title, date, day, bring }) => ({ need, title, date, day, bring })),
    };
    if (this.inbox) {
      const reference = await this.inbox.send(plan.items, situation, contact, this.door.shared);
      return { ...receipt, reference, storedIn: "echodesk" };
    }
    return { ...receipt, reference: this.demoReference(), storedIn: "demo" };
  }

  /** A code for the demo, where no case system is connected. */
  demoReference() {
    const values = crypto.getRandomValues(new Uint8Array(4));
    const code = [...values].map((value) => Requests.LETTERS[value % Requests.LETTERS.length]).join("");
    return `${this.door.data.code}-${code}`;
  }

  /** The situation in one line, such as "5 people, 1 baby under 2, Mill Row". */
  static describe(situation, shared) {
    const parts = [`${situation.people} ${situation.people === 1 ? "person" : "people"}`];
    if (situation.babies > 0) {
      parts.push(`${situation.babies} ${situation.babies === 1 ? "baby" : "babies"} under 2`);
    }
    parts.push(shared.areas[situation.area]);
    parts.push(Door.URGENCY[situation.urgency].label.toLowerCase());
    return parts.join(", ");
  }
}
