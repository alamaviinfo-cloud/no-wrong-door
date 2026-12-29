// What the assistant may send to this charity's functions. The page and the bridge use
// the same shapes, so a neighbour's assistant asks exactly what this page's own one does.
import { DOOR, SHARED } from "./data.js";
import { Door } from "./door.js";

export class Shapes {
  static NOTHING = { type: "object", properties: {}, additionalProperties: false };

  static CHECK_TEXT = `Check whether ${DOOR.name} can help one household, for up to 6 needs at once. Returns for each need the day and what to bring, or the reason it cannot, and where to turn when no charity here covers it. Ask the visitor first for anything missing: where they live, how many people, and how soon. Ask about babies only for baby supplies.`;

  static SITUATION = {
    type: "object",
    additionalProperties: false,
    required: ["needs", "area", "people", "urgency"],
    properties: {
      needs: {
        type: "array",
        minItems: 1,
        maxItems: 6,
        items: { type: "string", enum: Object.keys(SHARED.needs) },
        description: "Everything the household needs.",
      },
      area: { type: "string", enum: Object.keys(SHARED.areas), description: "The part of town they live in." },
      people: { type: "integer", minimum: 1, maximum: 99, description: "Everyone at home, babies too." },
      babies: { type: "integer", minimum: 0, maximum: 20, description: "Babies under 2. Leave it out when there are none." },
      urgency: {
        type: "string",
        enum: Object.keys(Door.URGENCY),
        description: "today, this_week (within 7 days) or can_wait. Tonight or no food at home means today.",
      },
    },
  };

  /** The house rules, which are the same on the page and for a neighbour. */
  static rulesAction(extra = {}) {
    return {
      name: "get_house_rules",
      description: `Read ${DOOR.name}'s house rules: who can ask, papers, languages, what happens next and who to call when something goes wrong.`,
      effect: "read",
      inputSchema: Shapes.NOTHING,
      execute: () => ({ charity: DOOR.name, rules: DOOR.rules, phone: DOOR.phone }),
      ...extra,
    };
  }
}
