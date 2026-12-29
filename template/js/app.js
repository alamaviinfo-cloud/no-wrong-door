// The page: the question at the top, the three doors, the contact form and the list of
// requests. The assistant uses the same functions as the page's own buttons.
import { DOOR, SHARED, NEIGHBOURS } from "./data.js";
import { Calendar } from "./calendar.js";
import { Door } from "./door.js";
import { Requests } from "./requests.js";

/** The running page. */
export class App {
  static STORE = "no-wrong-door.handoffs";
  static page = null;

  constructor() {
    this.door = new Door(DOOR, SHARED);
    this.requests = new Requests(this.door);
    this.question = null;
    this.answers = {};
    this.reading = new Set();
    this.asking = [];
    this.handoffs = App.storedHandoffs();
    this.form = document.querySelector("#ask-form");
    this.contact = document.querySelector("#contact-form");
    this.form.addEventListener("submit", this.onAsk.bind(this));
    this.contact.addEventListener("submit", this.onSend.bind(this));
    for (const form of [this.form, this.contact]) {
      form.addEventListener("input", (event) => App.clearError(form, event.target.name));
    }
    document.querySelector("#contact-cancel").addEventListener("click", this.closeContact.bind(this));
    this.renderServices();
    this.renderIntro();
    this.renderHandoffs();
  }

  // What the assistant reads

  /** Everything a visitor can see here, as plain data. No names and no phone numbers. */
  getState() {
    const today = Calendar.today();
    return {
      charity: DOOR.name,
      about: DOOR.about,
      today: { date: today, day: Calendar.label(today) },
      contact: { phone: DOOR.phone, address: DOOR.address, hours: DOOR.hours },
      emergency: SHARED.emergency,
      services: this.door.services(),
      areas: SHARED.areas,
      needs: SHARED.needs,
      signposts: SHARED.signposts,
      neighbours: NEIGHBOURS.map(({ name, page, helpsWith }) => ({ name, page, helpsWith })),
      onThePage: this.question,
      requests: this.handoffs,
    };
  }

  /** Answer from this charity's list, without changing the page. */
  check({ needs, ...situation }) {
    return this.door.checkAll(needs, App.situation(situation));
  }

  // What changes the page

  /**
   * Put a situation in the form and open this charity's door.
   *
   * The neighbours' lists are read only after the visitor presses a button for it:
   * the one under the question, or the one under a neighbour's door.
   */
  show({ needs, ...rest }) {
    const situation = App.situation(rest);
    const own = this.door.checkAll(needs, situation);
    if (!own.ok) {
      return own;
    }
    this.clearErrors(this.form);
    this.question = { needs: [...new Set(needs)], ...situation };
    this.fillForm();
    this.closeContact();
    this.answers = { [DOOR.slug]: own };
    this.reading = new Set();
    this.renderDoors();
    return {
      ok: true,
      shown: this.question,
      results: own.results,
      note: "The page now shows this charity's answers. To ask this charity, the visitor presses the button under its door and types a name and phone number there. The neighbours' doors on the page stay closed until the visitor presses the button under one.",
    };
  }

  /** Read these neighbours' lists, after the visitor pressed a button for it. */
  async readNeighbours(neighbours) {
    const question = this.question;
    neighbours.forEach((entry) => this.reading.add(entry.slug));
    this.renderDoors();
    await Promise.all(neighbours.map(this.readNeighbour.bind(this)));
    // A newer question has its own doors.
    if (question === this.question) {
      neighbours.forEach((entry) => this.reading.delete(entry.slug));
      this.renderDoors();
    }
  }

  /** Read a neighbour's public list and answer from it here. It is not told what was asked. */
  async readNeighbour(neighbour) {
    const { needs, ...situation } = this.question;
    const answers = this.answers;
    try {
      const response = await fetch(new URL("door.json", neighbour.page), { credentials: "omit" });
      if (!response.ok) {
        throw new Error(String(response.status));
      }
      answers[neighbour.slug] = new Door(await response.json(), SHARED).checkAll(needs, situation);
    } catch (error) {
      console.warn(`Could not read ${neighbour.name}`, error);
      answers[neighbour.slug] = {
        ok: false,
        reason: `We could not read their list just now. You can call them: ${neighbour.phone}.`,
      };
    }
  }

  /** Keep a request on the visitor's list. It holds a code, never a name. */
  noteHandoff({ door, reference, items }) {
    const known = [DOOR, ...NEIGHBOURS].find((entry) => entry.name === door);
    if (!known) {
      return { ok: false, field: "door", reason: "This is not one of the three charities on this page." };
    }
    if (!/^[A-Z0-9][A-Z0-9-]{3,19}$/.test(reference)) {
      return { ok: false, field: "reference", reason: "Give the code exactly as the charity gave it." };
    }
    if (this.handoffs.some((entry) => entry.reference === reference)) {
      return { ok: true, note: "It is already on the list.", requests: this.handoffs };
    }
    this.handoffs = [...this.handoffs, { door, phone: known.phone, reference, items }];
    this.saveHandoffs();
    return { ok: true, requests: this.handoffs };
  }

  /** Take a request off the list. The charity keeps the request itself. */
  removeHandoff(reference) {
    this.handoffs = this.handoffs.filter((entry) => entry.reference !== reference);
    this.saveHandoffs();
  }

  // Page events

  async onAsk(event) {
    event.preventDefault();
    this.clearErrors(this.form);
    const data = new FormData(this.form);
    const needs = data.getAll("need");
    if (!needs.length) {
      this.showError(this.form, "need", "Choose at least one thing you need.");
      return;
    }
    const answer = this.show({
      needs,
      area: data.get("area"),
      people: Number(data.get("people")),
      babies: Number(data.get("babies")),
      urgency: data.get("urgency"),
    });
    if (!answer.ok) {
      this.showError(this.form, answer.field, answer.reason);
      return;
    }
    this.readNeighbours(NEIGHBOURS);
    document.querySelector("#doors-heading").focus({ preventScroll: true });
    document.querySelector("#doors").scrollIntoView({ block: "start" });
  }

  openContact(needs) {
    this.asking = needs;
    const titles = needs.map((need) => SHARED.needs[need].toLowerCase());
    document.querySelector("#contact-what").textContent =
      `You are asking ${DOOR.name} for: ${Door.list(titles)}.`;
    document.querySelector("#contact").hidden = false;
    this.requests.prepare().catch((error) => console.warn("Case system not ready", error));
    this.contact.elements.name.focus();
  }

  closeContact() {
    document.querySelector("#contact").hidden = true;
    this.contact.reset();
    this.clearErrors(this.contact);
  }

  async onSend(event) {
    event.preventDefault();
    this.clearErrors(this.contact);
    const contact = {
      name: this.contact.elements.name.value,
      phone: this.contact.elements.phone.value,
      consent: this.contact.elements.consent.checked,
    };
    const errors = Requests.contactErrors(contact);
    if (Object.keys(errors).length) {
      for (const [field, reason] of Object.entries(errors).reverse()) {
        this.showError(this.contact, field, reason);
      }
      return;
    }
    const button = this.contact.querySelector("button[type=submit]");
    button.disabled = true;
    const { needs, ...situation } = this.question;
    let receipt;
    try {
      receipt = await this.requests.send(this.asking, situation, contact);
    } catch (error) {
      console.error("Sending failed", error);
      receipt = { ok: false, reason: `We could not send it. Please call us: ${DOOR.phone}.` };
    }
    button.disabled = false;
    if (!receipt.ok) {
      this.showError(this.contact, "send", receipt.reason);
      return;
    }
    this.closeContact();
    this.noteHandoff({
      door: DOOR.name,
      reference: receipt.reference,
      items: receipt.items.map((item) => `${item.title}, ${item.day}`),
    });
    document.querySelector("#handoffs-heading").focus();
  }

  // Drawing

  /** The three doors beside the title, all still closed. */
  renderIntro() {
    document.querySelector("#intro-street").replaceChildren(...[DOOR, ...NEIGHBOURS].map((entry) => {
      const frame = App.element("div", "", "closed");
      frame.style.setProperty("--door", entry.color);
      frame.style.setProperty("--door-dark", entry.colorDark);
      frame.append(App.doorPicture(entry, 0));
      return frame;
    }));
  }

  /** One door: its leaf with the house number, and how many needs it can meet inside. */
  static doorPicture(entry, count) {
    const door = App.element("div", "", "door");
    door.setAttribute("aria-hidden", "true");
    const leaf = App.element("div", "", "leaf");
    leaf.append(App.element("span", entry.address.match(/\d+/)[0], "plate"), App.element("span", "", "knob"));
    const inside = App.element("div", "", "inside");
    inside.append(App.element("b", count ? String(count) : ""));
    door.append(inside, leaf);
    return door;
  }

  renderDoors() {
    document.querySelector("#doors").hidden = false;
    const street = document.querySelector("#street");
    street.replaceChildren(...[DOOR, ...NEIGHBOURS].map((entry) => this.doorColumn(entry)));
  }

  doorColumn(entry) {
    const answer = this.answers[entry.slug];
    const helped = answer?.ok ? answer.results.filter((result) => result.canHelp) : [];
    const own = entry.slug === DOOR.slug;
    let state = "closed";
    if (answer) {
      state = helped.length ? "open" : "shut";
    }
    const column = App.element("article", "", `door-column ${state}`);
    column.style.setProperty("--door", entry.color);
    column.style.setProperty("--door-dark", entry.colorDark);
    const door = App.doorPicture(entry, helped.length);
    const text = App.element("div", "", "door-text");
    text.append(App.element("h3", entry.name));
    text.append(App.element("p", own ? "You are here" : entry.helpsWith.join(", "), "door-sub"));
    if (answer) {
      text.append(...this.answerLines(entry, answer, helped, own));
    } else if (this.reading.has(entry.slug)) {
      text.append(App.element("p", "Reading their list…", "door-wait"));
    } else {
      const button = App.element("button", "See if they can help", "door-action");
      button.type = "button";
      button.setAttribute("aria-label", `See if ${entry.name} can help`);
      button.addEventListener("click", this.readNeighbours.bind(this, [entry]));
      text.append(App.element("p", "Not asked yet", "door-wait"), button);
    }
    column.append(door, text);
    return column;
  }

  answerLines(entry, answer, helped, own) {
    if (!answer.ok) {
      return [App.element("p", answer.reason)];
    }
    const list = App.element("ul", "", "answers");
    // A neighbour is asked about everything, but only what it does is worth a line.
    for (const result of answer.results) {
      if (own || result.reasonCode !== "not_offered") {
        const item = App.element("li", "", result.canHelp ? "yes" : "no");
        item.append(App.element("b", result.title));
        item.append(App.element("span", result.canHelp ? result.day : result.reason));
        if (result.canHelp) {
          item.append(App.element("span", `Have ready: ${result.bring}`, "quiet"));
        }
        if (own && result.signpost) {
          item.append(App.element("span", `Nobody on this street does. Try ${result.signpost}.`, "signpost"));
        }
        list.append(item);
      }
    }
    if (!list.children.length) {
      list.append(App.element("li", "Nothing on your list is done here.", "no"));
    }
    if (!helped.length) {
      return [list];
    }
    if (own) {
      const button = App.element("button", `Ask ${entry.name}`, "door-action");
      button.type = "button";
      button.addEventListener("click", this.openContact.bind(this, helped.map((result) => result.need)));
      return [list, button];
    }
    const link = App.element("a", `Go to ${entry.name} with these answers`, "door-action");
    link.href = `${entry.page}#ask=${this.fragment(helped.map((result) => result.need))}`;
    return [list, link];
  }

  /** The situation for a neighbour's page, after "#", which browsers never send to a server. */
  fragment(needs) {
    const { area, people, babies, urgency } = this.question;
    return [needs.join("+"), area, people, babies, urgency].join(".");
  }

  /** Read a situation that came with the address, such as "#ask=food_parcel.mill_row.5.1.this_week". */
  static fromFragment(hash) {
    const match = /^#ask=([a-z_+]+)\.([a-z_]+)\.(\d{1,2})\.(\d)\.([a-z_]+)$/.exec(hash);
    if (!match) {
      return null;
    }
    const needs = match[1].split("+").filter((need) => Object.hasOwn(SHARED.needs, need));
    return needs.length
      ? { needs, area: match[2], people: Number(match[3]), babies: Number(match[4]), urgency: match[5] }
      : null;
  }

  renderServices() {
    const body = document.querySelector("#services-body");
    body.replaceChildren(...this.door.services().map((service) => {
      const row = document.createElement("tr");
      const name = App.element("th", service.title);
      name.scope = "row";
      row.append(
        name,
        App.element("td", service.what),
        App.element("td", service.areas.length === Object.keys(SHARED.areas).length ? "All of Alder Bay" : service.areas.join(", ")),
        App.element("td", service.nextDay),
      );
      return row;
    }));
  }

  renderHandoffs() {
    document.querySelector("#handoffs").hidden = !this.handoffs.length;
    document.querySelector("#handoffs-list").replaceChildren(...this.handoffs.map((entry) => {
      const item = App.element("li", "");
      const text = App.element("div", "");
      text.append(App.element("b", entry.door), App.element("span", entry.items.join(" · ")));
      text.append(App.element("span", `If nobody calls you, call ${entry.phone} and give this code.`, "quiet"));
      const remove = App.element("button", "Remove", "plain");
      remove.type = "button";
      remove.setAttribute("aria-label", `Remove request ${entry.reference}`);
      remove.addEventListener("click", this.removeHandoff.bind(this, entry.reference));
      item.append(App.element("code", entry.reference), text, remove);
      return item;
    }));
  }

  fillForm() {
    const { needs, area, people, babies, urgency } = this.question;
    for (const box of this.form.querySelectorAll("input[name=need]")) {
      box.checked = needs.includes(box.value);
    }
    this.form.elements.area.value = area;
    this.form.elements.people.value = people;
    this.form.elements.babies.value = babies;
    this.form.elements.urgency.value = urgency;
  }

  showError(form, field, reason) {
    const line = form.querySelector(`[data-error="${field}"]`);
    line.textContent = reason;
    line.hidden = false;
    const input = form.querySelector(`[name="${field}"]`);
    if (input) {
      input.setAttribute("aria-invalid", "true");
      input.focus();
    }
  }

  /** Take a field's error away once the visitor changes it. */
  static clearError(form, field) {
    const line = form.querySelector(`[data-error="${field}"]`);
    if (line) {
      line.textContent = "";
      line.hidden = true;
      form.querySelector(`[name="${field}"]`).removeAttribute("aria-invalid");
    }
  }

  clearErrors(form) {
    for (const line of form.querySelectorAll("[data-error]")) {
      line.textContent = "";
      line.hidden = true;
    }
    for (const input of form.querySelectorAll("[aria-invalid]")) {
      input.removeAttribute("aria-invalid");
    }
  }

  saveHandoffs() {
    try {
      // This tab only: the list goes away when the tab is closed, as on a shared computer it should.
      sessionStorage.setItem(App.STORE, JSON.stringify(this.handoffs));
    } catch (error) {
      console.warn("The list stays only until you reload", error);
    }
    this.renderHandoffs();
  }

  static storedHandoffs() {
    try {
      return JSON.parse(sessionStorage.getItem(App.STORE)) || [];
    } catch {
      return [];
    }
  }

  static situation({ area, people, babies = 0, urgency = "this_week" }) {
    return { area, people, babies, urgency };
  }

  static element(tag, text, className = "") {
    const element = document.createElement(tag);
    element.textContent = text;
    if (className) {
      element.className = className;
    }
    return element;
  }

  static async start() {
    App.page = new App();
    const asked = App.fromFragment(location.hash);
    if (asked) {
      App.page.show(asked);
      document.querySelector("#doors").scrollIntoView({ block: "start" });
    }
  }
}

if (typeof window !== "undefined") {
  App.start().catch((error) => console.error("The page could not start", error));
}
