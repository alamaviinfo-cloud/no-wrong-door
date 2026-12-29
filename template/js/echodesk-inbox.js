// Puts a request into EchoDesk Open, the open-source case system of small charities
// (https://github.com/alamaviinfo-cloud/echodesk-open), through its public application
// form. A worker reviews it there like any other application.

/** One EchoDesk Open application form that receives this charity's requests. */
export class EchoDeskInbox {
  /** The server refuses a form sent faster than a person could fill it in. */
  static MIN_FILL_MS = 3500;

  /**
   * :param config: {api, form}: the address of the server's API, and the form's public token.
   */
  constructor(config) {
    this.url = `${config.api.replace(/\/$/, "")}/public/forms/${encodeURIComponent(config.form)}`;
    this.form = null;
    this.openedAt = 0;
  }

  /** Read the form's questions and its one-day ticket. */
  async prepare() {
    const response = await fetch(this.url, { credentials: "omit" });
    if (!response.ok) {
      throw new Error(`The charity's case system answered ${response.status}.`);
    }
    this.form = await response.json();
    this.openedAt = Date.now();
  }

  /**
   * Send one request.
   *
   * :return: The reference code the case system gave.
   */
  async send(items, situation, contact, shared) {
    if (!this.form) {
      await this.prepare();
    }
    const wait = EchoDeskInbox.MIN_FILL_MS - (Date.now() - this.openedAt);
    if (wait > 0) {
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
    const body = new FormData();
    body.set("payload", JSON.stringify({
      answers: this.answers(items, situation, contact, shared),
      consent: contact.consent === true,
      ticket: this.form.ticket,
      language: "en",
      website: "",
    }));
    const response = await fetch(`${this.url}/submit`, { method: "POST", body, credentials: "omit" });
    if (response.status !== 201) {
      throw new Error(`The charity's case system answered ${response.status}.`);
    }
    return (await response.json()).reference_code;
  }

  /** Fill the form's own questions by the record field each one belongs to. */
  answers(items, situation, contact, shared) {
    const values = {
      first_name: contact.name.trim(),
      phone: contact.phone.trim(),
      household_size: situation.people,
      district: shared.areas[situation.area],
      situation: [
        ...items.map((item) => `${item.title}: planned for ${item.day}.`),
        `Babies under 2: ${situation.babies || 0}.`,
        `Asked through ${contact.from || "this charity's own page"}.`,
      ].join("\n"),
    };
    const answers = {};
    for (const field of this.form.fields) {
      if (Object.hasOwn(values, field.maps_to)) {
        answers[field.id] = values[field.maps_to];
      }
    }
    return answers;
  }
}
