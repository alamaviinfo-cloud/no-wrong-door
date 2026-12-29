# No Wrong Door

**Ask at any charity's door. If it cannot help in time, its assistant finds the neighbour that can.**

A mother asks a family charity for food this week. The charity is full until the 19th. Today that is where it ends: she gets a phone number, starts again, and tells her story once more. Many people stop there.

Here, the charity's assistant asks the assistants of the charities next door, after she agrees. One of them has a food parcel on Thursday. She says yes, that charity's own window opens, and she types her name there. The first charity and the AI model never see it.

![Three doors: Lantern House is full, so the doors of its two neighbours open with the day each can help](docs/doors.png)

| Site | Does |
|---|---|
| [Lantern House](https://nwd-lantern-house.pages.dev/) | Family worker visits, school supplies, food parcels |
| [Rivergate Food Bank](https://nwd-rivergate.pages.dev/) | Food parcels, nappies and baby milk, hot meals |
| [Millbrook Warm Homes](https://nwd-millbrook.pages.dev/) | Bedding, winter coats, heating bills |

Each site is its own [open agentic website](https://github.com/cognizant-ai-labs/agentic-web) on its own address. You can start at any of the three. The town and the charities are invented.

## How a family is handed over

1. **Its own door first.** The assistant checks the charity's real list: area, household, babies, free places, days.
2. **Then the neighbours.** For what is missing, it asks only the neighbour that does it. The browser shows a card with the exact words before anything is sent.
3. **The neighbour answers from its own data.** Its assistant runs in the visitor's browser and reads its own site's list through its bridge.
4. **The person walks through.** After a yes, the neighbour opens a window on its own address. The name and phone number are typed there.
5. **A code comes back.** The first page keeps the code and the day, so the person can call if nobody phones.

If no charity on the street covers a need, the page and the assistant give the place that does, such as the housing desk.

It also works without AI. Press the button under the question and the page reads the neighbours' public lists and opens the same doors. It reads none before that.

![The chat after both neighbours answered, with a day from each](docs/answer.png)

## What each side learns

| | Need, area, household size | Name and phone |
|---|---|---|
| First charity's page | Yes | No |
| The visitor's AI provider | Yes | No, unless the visitor types them in the chat |
| Neighbour, when asked | Yes, after the visitor agrees | No |
| Neighbour, when requested | Yes | Yes, typed in its own window |

No action has a field for a name, phone number or address, and a test checks that. The browser test reads everything the model was sent and looks for the name.

## One file per charity

A small charity should not need a developer. A door is one JSON file:

```json
{
  "need": "food_parcel",
  "areas": ["old_quay", "mill_row"],
  "days": ["Tue", "Thu", "Sat"],
  "weekly": 45,
  "taken": [38, 21, 4],
  "bring": "A trolley or two strong bags."
}
```

Add a file to `neighbourhood/doors/`, give it an address in `neighbourhood/addresses.local.json`, and build. The builder writes the page, the agent network, the manifest, the bridge and the response headers, and links the new charity with every neighbour. It stops when a file names an unknown need, area or day.

## Requests can land in EchoDesk Open

[EchoDesk Open](https://github.com/alamaviinfo-cloud/echodesk-open) is our open-source case system for small charities. Give a door an application form of an EchoDesk Open server and its requests arrive there as applications for a worker to review:

```json
{ "rivergate-food-bank": { "api": "https://cases.example.org/api/v1", "form": "<the form's public token>" } }
```

Save this as `neighbourhood/inboxes.local.json`, which is not committed. We tried it against a local EchoDesk Open 0.1.0. The public demonstration is not connected: requests there are not sent anywhere.

## Run it

You need Node.js 22 or newer.

```bash
npm run build
npm start
```

Open http://127.0.0.1:8080/. To use the assistant, add a key from an AI provider in **AI model settings**.

```bash
npm test
```

The browser test needs Chrome, `npm install` and the running sites. It uses a scripted stand-in for the model, not a real one:

```bash
npm run test:browser
```

To hear a real model, run `node tests/model-relay.mjs`, paste a key there, and in a second terminal run `node tests/real-model.browser.mjs local`. The key stays in the first program's memory. The conversations are printed for a person to judge, and the script checks that a neighbour is asked with the visitor's own facts.

## Limits

- Free places come from a file. A real charity would update it from its own system.
- The assistant's words depend on the model the visitor picks. Days, places and refusals come from the site's code.
- The network's instructions tell the assistant to leave names out of a request to a neighbour. The software does not filter them, so the visitor sees the first 140 characters on the card.
- A neighbour's assistant runs on the visitor's key and adds to its cost.

MIT licensed. Built on the browser runtime and templates of the Open Agentic Web project (Apache 2.0): see [THIRD_PARTY.md](THIRD_PARTY.md).
