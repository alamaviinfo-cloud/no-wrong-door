// The page's functions the assistant can use. The page's own buttons call the same ones.
import { App } from "./js/app.js";
import { Shapes } from "./js/shapes.js";

class SiteActions {
  static registerActions(actions) {
    actions.register({
      name: "get_door_state",
      description: "Read this charity's services with their next free day, areas, contact details, today's date, the neighbours with what they help with and their page links, where to turn for needs no charity covers, and the visitor's request codes. Call it once at the start of a turn that needs any of these.",
      effect: "read",
      inputSchema: Shapes.NOTHING,
      execute: () => App.page.getState(),
    });
    actions.register({
      name: "check_help",
      description: `${Shapes.CHECK_TEXT} Changes nothing on the page.`,
      effect: "read",
      inputSchema: Shapes.SITUATION,
      execute: (args) => App.page.check(args),
    });
    actions.register({
      name: "show_doors",
      description: "Fill in the question on the page and show this charity's answer there. Call it after check_help when this charity can help, or when the visitor wants to send a request here. The visitor then presses the button under this charity's door and types a name and phone number there. Sends nothing.",
      effect: "write",
      inputSchema: Shapes.SITUATION,
      execute: (args) => App.page.show(args),
    });
    actions.register({
      name: "note_request",
      description: "Put a request on the visitor's list on this page after a neighbour gave a code. Use the charity's name, its exact code and what was asked with the day. Never add a person's name or phone number. The visitor can remove it.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["door", "reference", "items"],
        properties: {
          door: { type: "string", minLength: 1, maxLength: 60, description: "The charity's name as get_door_state gives it." },
          reference: { type: "string", minLength: 4, maxLength: 20, description: "The code the charity gave." },
          items: {
            type: "array",
            minItems: 1,
            maxItems: 6,
            items: { type: "string", minLength: 1, maxLength: 90 },
            description: "What was asked, each with its day, such as \"Food parcel, Thursday 7 January\".",
          },
        },
      },
      execute: (args) => App.page.noteHandoff(args),
    });
    actions.register(Shapes.rulesAction());
  }
}

export const registerActions = SiteActions.registerActions;
