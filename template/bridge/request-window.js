// The window this charity opens when a neighbour's assistant hands a household over.
// The person sees what is being asked and types a name and phone number here, on this
// charity's own address. The neighbour's chat gets back a code and the days, nothing more.
import { DOOR, NEIGHBOURS, SHARED } from "../js/data.js";
import { Requests } from "../js/requests.js";
import { Shapes } from "../js/shapes.js";

export class RequestWindow {
  static definition(door, callers) {
    return {
      name: "request_help",
      description: `Ask ${DOOR.name} for help for a household, after the visitor said yes to it. Call check_help first and pass only needs it can help with. A window opens at ${DOOR.name}, where the visitor types a name and phone number, so never ask for them. Returns only when the visitor has sent it or cancelled: a code and the days, or ok false with the reason.`,
      effect: "irreversible",
      availability: "bridge",
      callerOrigins: callers,
      confirmsInWindow: true,
      inputSchema: Shapes.SITUATION,
      execute: ({ needs, area, people, babies = 0, urgency }, context) =>
        new RequestWindow(door, needs, { area, people, babies, urgency }, context?.callerOrigin).open(),
    };
  }

  constructor(door, needs, situation, callerOrigin) {
    this.requests = new Requests(door);
    this.needs = needs;
    this.situation = situation;
    this.caller = RequestWindow.hostOf(callerOrigin);
    this.done = false;
  }

  /** Refuse at once what the charity cannot do. Otherwise show the form and wait. */
  open() {
    const plan = this.requests.plan(this.needs, this.situation);
    if (!plan.ok) {
      return plan;
    }
    this.plan = plan;
    this.requests.prepare().catch((error) => console.warn("Case system not ready", error));
    return new Promise((resolve) => {
      this.resolve = resolve;
      this.show();
    });
  }

  show() {
    document.title = DOOR.name;
    document.documentElement.lang = "en";
    document.body.style.setProperty("--own", DOOR.color);
    document.body.style.setProperty("--own-dark", DOOR.colorDark);
    const sheet = document.createElement("link");
    sheet.rel = "stylesheet";
    sheet.href = new URL("../styles.css", import.meta.url).href;
    document.head.append(sheet);
    const make = RequestWindow.element;
    const header = make("header", "", "top");
    const bar = make("div", "", "wrap");
    bar.append(make("p", DOOR.name, "brand"));
    header.append(bar);
    this.main = make("main", "", "window-main");
    const card = make("section", "", "window-card");
    card.append(make("h2", "What you are asking for"));
    const list = make("ul", "");
    for (const item of this.plan.items) {
      list.append(make("li", `${item.title}, ${item.day}`));
    }
    card.append(list, make("p", Requests.describe(this.situation, SHARED), "quiet"));
    this.main.append(
      make("h1", "Come in. Who should we call?"),
      make("p", `You came here from ${this.caller}. Its assistant told us only what is written below. What you type here stays with ${DOOR.name}.`),
      card,
      this.makeForm(),
    );
    document.body.append(header, this.main);
    this.form.elements.name.focus();
  }

  makeForm() {
    const make = RequestWindow.element;
    this.form = make("form", "");
    this.form.noValidate = true;
    this.form.append(
      this.field("name", "What we may call you", "text", "given-name", 80),
      this.field("phone", "Phone number", "tel", "tel", 30),
    );
    const consent = make("p", "", "consent");
    const label = make("label", "");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.name = "consent";
    label.append(box, `${DOOR.name} may keep my name and number to arrange this help.`);
    consent.append(label, this.errorLine("consent"));
    const send = make("button", "Send my request");
    send.type = "submit";
    const cancel = make("button", "Not now", "plain");
    cancel.type = "button";
    cancel.addEventListener("click", this.cancel.bind(this));
    const actions = make("p", "", "actions");
    actions.append(send, cancel);
    this.form.append(consent, this.errorLine("send"), actions);
    this.form.addEventListener("submit", this.send.bind(this));
    this.form.addEventListener("input", (event) => {
      const line = this.form.querySelector(`[data-error="${event.target.name}"]`);
      line.hidden = true;
      event.target.removeAttribute("aria-invalid");
    });
    return this.form;
  }

  field(name, text, type, autocomplete, maxLength) {
    const wrap = RequestWindow.element("p", "");
    const label = RequestWindow.element("label", text);
    label.htmlFor = `window-${name}`;
    const input = document.createElement("input");
    Object.assign(input, { id: `window-${name}`, name, type, autocomplete, maxLength });
    wrap.append(label, input, this.errorLine(name));
    return wrap;
  }

  errorLine(name) {
    const line = RequestWindow.element("span", "", "error");
    line.dataset.error = name;
    line.hidden = true;
    return line;
  }

  async send(event) {
    event.preventDefault();
    if (this.done) {
      return;
    }
    const contact = {
      name: this.form.elements.name.value,
      phone: this.form.elements.phone.value,
      consent: this.form.elements.consent.checked,
      from: this.caller,
    };
    const errors = Requests.contactErrors(contact);
    this.showErrors(errors);
    if (Object.keys(errors).length) {
      return;
    }
    const button = this.form.querySelector("button[type=submit]");
    button.disabled = true;
    let receipt;
    try {
      receipt = await this.requests.send(this.needs, this.situation, contact);
    } catch (error) {
      console.error("Sending failed", error);
      receipt = { ok: false, reason: `We could not send it. Please call us: ${DOOR.phone}.` };
    }
    button.disabled = false;
    // "Not now" may have been pressed while the request was on its way.
    if (this.done && !receipt.ok) {
      return;
    }
    if (!receipt.ok) {
      this.showErrors({ send: receipt.reason });
      return;
    }
    this.finish(`Your code is ${receipt.reference}`, `${DOOR.name} will call you. The chat at ${this.caller} now shows this code too.`);
    this.resolve(RequestWindow.receiptForChat(receipt));
  }

  /** The part of a receipt the neighbour's chat may see. */
  static receiptForChat(receipt) {
    return {
      ok: true,
      door: receipt.door,
      reference: receipt.reference,
      items: receipt.items,
      note: `${receipt.door} has the request and will call the visitor. The name and number stay there.`,
    };
  }

  cancel() {
    const sending = this.form.querySelector("button[type=submit]").disabled;
    if (this.done || sending) {
      return;
    }
    this.finish("Nothing was sent", `The chat at ${this.caller} carries on.`);
    this.resolve({ ok: false, reason: `The visitor chose "Not now" at ${DOOR.name}. Nothing was sent.` });
  }

  finish(title, text) {
    this.done = true;
    const card = RequestWindow.element("section", "", "window-card");
    card.setAttribute("role", "status");
    card.append(RequestWindow.element("h1", title), RequestWindow.element("p", text));
    this.main.replaceChildren(card);
  }

  showErrors(errors) {
    let first = null;
    for (const line of this.form.querySelectorAll("[data-error]")) {
      const name = line.dataset.error;
      line.textContent = errors[name] || "";
      line.hidden = !errors[name];
      const input = this.form.elements[name];
      input?.setAttribute("aria-invalid", errors[name] ? "true" : "false");
      first ||= errors[name] ? input : null;
    }
    first?.focus();
  }

  /** The neighbour's name, or its address when it is not one we know. */
  static hostOf(origin) {
    const known = NEIGHBOURS.find((entry) => new URL(entry.page).origin === origin);
    if (known) {
      return known.name;
    }
    try {
      return new URL(origin).host;
    } catch {
      return "another site";
    }
  }

  static element(tag, text, className = "") {
    const element = document.createElement(tag);
    element.textContent = text;
    if (className) {
      element.className = className;
    }
    return element;
  }
}
