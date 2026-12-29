// What this charity shares with other agent sites. It runs in a hidden frame on this
// charity's own address, so the answers come from here, not from a copy.
import { DOOR, SHARED, NEIGHBOURS, PAGE } from "../js/data.js";
import { Calendar } from "../js/calendar.js";
import { Door } from "../js/door.js";
import { Shapes } from "../js/shapes.js";
import { RequestWindow } from "./request-window.js";

class BridgeActions {
  /** These reads return only what the public page shows, so every site may call them. */
  static EVERYONE = { availability: "bridge", callerOrigins: ["*"] };

  static registerActions(actions) {
    const door = new Door(DOOR, SHARED);
    actions.register({
      name: "get_door_state",
      description: "Read this charity's services with their next free day, areas, contact details, page link and today's date.",
      effect: "read",
      inputSchema: Shapes.NOTHING,
      execute: () => ({
        charity: DOOR.name,
        about: DOOR.about,
        page: PAGE,
        today: { date: Calendar.today(), day: Calendar.label(Calendar.today()) },
        contact: { phone: DOOR.phone, address: DOOR.address, hours: DOOR.hours },
        services: door.services(),
        areas: SHARED.areas,
      }),
      ...BridgeActions.EVERYONE,
    });
    actions.register({
      name: "check_help",
      description: `${Shapes.CHECK_TEXT} Changes nothing.`,
      effect: "read",
      inputSchema: Shapes.SITUATION,
      execute: ({ needs, area, people, babies = 0, urgency }) => ({
        ...door.checkAll(needs, { area, people, babies, urgency }),
        page: PAGE,
      }),
      ...BridgeActions.EVERYONE,
    });
    actions.register(Shapes.rulesAction(BridgeActions.EVERYONE));
    // Only the neighbours on this street may open a request here.
    actions.register(RequestWindow.definition(door, NEIGHBOURS.map((entry) => new URL(entry.page).origin)));
  }
}

export const registerActions = BridgeActions.registerActions;
