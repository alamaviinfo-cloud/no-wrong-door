// Builds one agentic website for each charity in a neighbourhood.
//
//   node scripts/build.mjs [local|public]
//
// Reads neighbourhood/shared.json, neighbourhood/addresses.<name>.json and each file in
// neighbourhood/doors/. Writes dist/<name>/<charity>/, ready for any static host.
import { spawnSync } from "node:child_process";
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Door } from "../template/js/door.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SKILL = path.join(ROOT, "vendor/agentify-website");

const json = async (file) => JSON.parse(await readFile(file, "utf8"));
const escape = (text) => String(text).replace(/[&<>"]/g, (letter) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[letter]);

/** Builds the sites of one neighbourhood for one set of addresses. */
export class Neighbourhood {
  constructor(target) {
    this.target = target;
    this.out = path.join(ROOT, "dist", target);
  }

  async load() {
    const folder = path.join(ROOT, "neighbourhood");
    this.shared = await json(path.join(folder, "shared.json"));
    this.addresses = await json(path.join(folder, `addresses.${this.target}.json`));
    // Optional and never committed: the EchoDesk Open form that receives a charity's requests.
    this.inboxes = await json(path.join(folder, `inboxes.${this.target}.json`)).catch(() => ({}));
    this.doors = [];
    for (const slug of Object.keys(this.addresses)) {
      const door = await json(path.join(folder, "doors", `${slug}.json`));
      if (this.inboxes[slug]) {
        door.echodesk = this.inboxes[slug];
      }
      this.checkDoor(door, slug);
      this.doors.push(door);
    }
    const files = (await readdir(path.join(folder, "doors"))).map((name) => path.basename(name, ".json"));
    const missing = files.filter((slug) => !this.addresses[slug]);
    if (missing.length) {
      throw new Error(`No address for ${missing.join(", ")} in addresses.${this.target}.json.`);
    }
  }

  /** Stop on a mistake in a charity's file, before it becomes a wrong answer to a family. */
  checkDoor(door, slug) {
    const problem = (text) => {
      throw new Error(`${slug}.json: ${text}`);
    };
    if (door.slug !== slug) {
      problem("slug must be the file's name.");
    }
    for (const service of door.services) {
      if (!this.shared.needs[service.need]) {
        problem(`unknown need "${service.need}".`);
      }
      const area = service.areas.find((entry) => !this.shared.areas[entry]);
      if (area) {
        problem(`unknown area "${area}".`);
      }
      if (!service.days.length || service.days.some((day) => !/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/.test(day))) {
        problem(`"${service.need}" needs days such as "Tue".`);
      }
    }
  }

  page(door) {
    return `${this.addresses[door.slug]}/`;
  }

  networkUrl(door) {
    return `${this.addresses[door.slug]}/${door.network}`;
  }

  offers(door) {
    return door.services.map((service) => this.shared.needs[service.need]);
  }

  /** What build steps put in the templates' {{places}}. */
  values(door, neighbours) {
    const options = (entries, selected) => entries
      .map(([id, text]) => `<option value="${id}"${id === selected ? " selected" : ""}>${escape(text)}</option>`).join("");
    const actions = ["get_door_state", "check_help", "show_doors", "note_request", "request_help"].map((name) => `website_${name}`);
    return {
      ...Object.fromEntries(Object.entries(door).filter(([, value]) => typeof value === "string")),
      town: this.shared.town,
      emergency: this.shared.emergency,
      phoneLink: door.phone.replace(/\D/g, ""),
      needOptions: Object.entries(this.shared.needs)
        .map(([id, text]) => `<label><input type="checkbox" name="need" value="${id}"> ${escape(text)}</label>`).join(""),
      areaOptions: options(Object.entries(this.shared.areas)),
      urgencyOptions: options(Object.entries(Door.URGENCY).map(([id, entry]) => [id, entry.label]), "this_week"),
      rules: Object.entries(door.rules)
        .map(([title, text]) => `<div><dt>${escape(title)}</dt><dd>${escape(text)}</dd></div>`).join(""),
      inboxNote: door.echodesk
        ? `Your request goes into ${door.name}'s own case system, EchoDesk Open.`
        : "In this demonstration your request is not sent anywhere.",
      networkDescription: this.description(door),
      sampleQueries: JSON.stringify(this.sampleQueries(door)),
      linkLabels: JSON.stringify(Object.fromEntries(neighbours.map((entry) => [this.networkUrl(entry), entry.name]))),
      neighbourLines: neighbours
        .map((entry) => `  ${entry.network}: ${this.offers(entry).join(", ")}.`).join("\n"),
      agentTools: JSON.stringify([...actions, door.guide, ...neighbours.map((entry) => this.networkUrl(entry))]),
    };
  }

  description(door) {
    return `Tell us what you need. We check ${door.name} first, then ask a neighbour if we cannot help in time.`;
  }

  sampleQueries(door) {
    const first = this.shared.needs[door.services[0].need].toLowerCase();
    return [
      `We are 5 at home with a baby, in Mill Row. We need a food parcel, nappies and blankets this week.`,
      `Which day can you help us with this: ${first}? We are 4 people in Northfield, and it can wait.`,
      "Bu hafta battaniyeye ihtiyacımız var. Old Quay'de 3 kişiyiz.",
      "Do I need to show papers?",
      "We have nowhere to stay tonight.",
      "Can you give me cash for the rent?",
    ];
  }

  fill(text, values, clean = (value) => value) {
    return text.replace(/\{\{(\w+)\}\}/g, (place, name) => {
      if (!Object.hasOwn(values, name)) {
        throw new Error(`Nothing to put in ${place}.`);
      }
      return clean(values[name], name);
    });
  }

  manifest(door, neighbours) {
    const names = { network: door.network, front_man: door.agent };
    return {
      brand: door.name,
      networks: [{
        name: door.network,
        front_man: door.agent,
        hocon: `./${door.network}.network.json`,
        description: this.description(door),
        tags: ["agentified-website", "charity", "referral"],
        sample_queries: this.sampleQueries(door),
      }],
      llm_router: {
        base_url: "https://api.otari.ai/api/v1",
        mock: false,
        byok_router: "https://api.otari.ai/api/v1",
      },
      allowed_peers: neighbours.map((entry) => new URL(this.page(entry)).origin),
      peer_policy: {
        mode: "closed",
        deny_origins: [],
        note: "Calls only the neighbour charities in allowed_peers, after the visitor agrees.",
      },
      agent_mcp: {
        protocol: "nsdeploy-agent-mcp/v1",
        ...names,
        available: false,
        reason: "This is a static bundle; a public MCP facade requires an application host.",
      },
      theme: { primary: door.color },
      linking: {
        protocol: "nsdeploy-link/v1",
        exports: [{ ...names, aliases: [door.network, door.agent], url: door.network }],
        imports: [],
        link_updates: { mode: "browser-local" },
      },
      deployment: {
        mode: "static",
        self_contained_runtime: true,
        browser_mock: false,
        direct_byok: true,
        direct_mcp_requires_cors: true,
        public_mcp_facade: false,
      },
      actions: {
        version: 1,
        module: "./site-actions.js",
        bridge: "./bridge/action-bridge.html",
        agentTools: ["get_door_state", "check_help", "show_doors", "note_request", "get_house_rules", "request_help"],
      },
    };
  }

  /** Response headers in the format Cloudflare Pages and Netlify read. */
  headers(door) {
    const open = ["agent-manifest.json", `${door.network}.network.json`, "links.json", "agent-mcp.json", "door.json",
      ".well-known/nsdeploy.json", ".well-known/nsdeploy-agent.json"];
    return [
      ...open.map((file) => `/${file}\n  Access-Control-Allow-Origin: *`),
      "/runtime/sandbox-worker.js\n  Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'",
      "/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin",
      "",
    ].join("\n");
  }

  async buildDoor(door) {
    const out = path.join(this.out, door.slug);
    const neighbours = this.doors.filter((entry) => entry !== door);
    const values = this.values(door, neighbours);
    await mkdir(out, { recursive: true });
    await cp(path.join(ROOT, "template"), out, { recursive: true });
    await cp(path.join(SKILL, "runtime"), path.join(out, "runtime"), { recursive: true });
    const markup = new Set(["needOptions", "areaOptions", "urgencyOptions", "rules"]);
    for (const file of ["index.html", "favicon.svg"]) {
      const text = await readFile(path.join(out, file), "utf8");
      await writeFile(path.join(out, file), this.fill(text, values, (value, name) => (markup.has(name) ? value : escape(value))));
    }
    const network = await readFile(path.join(out, "network.hocon"), "utf8");
    await rm(path.join(out, "network.hocon"));
    const hocon = path.join(out, `${door.network}.hocon`);
    await writeFile(hocon, this.fill(network, values));
    const manifest = path.join(out, "agent-manifest.json");
    await writeFile(manifest, `${JSON.stringify(this.manifest(door, neighbours), null, 2)}\n`);
    await writeFile(path.join(out, "links.json"), `${JSON.stringify({ version: 1, networks: { [door.network]: {} } }, null, 2)}\n`);
    const { echodesk, ...publicDoor } = door;
    await writeFile(path.join(out, "door.json"), `${JSON.stringify(publicDoor, null, 2)}\n`);
    const others = neighbours.map((entry) => ({
      slug: entry.slug,
      name: entry.name,
      color: entry.color,
      colorDark: entry.colorDark,
      address: entry.address,
      phone: entry.phone,
      page: this.page(entry),
      helpsWith: this.offers(entry),
    }));
    await writeFile(path.join(out, "js/data.js"), [
      "// Written by scripts/build.mjs from neighbourhood/. Change the files there.",
      `export const DOOR = ${JSON.stringify(door, null, 2)};`,
      `export const SHARED = ${JSON.stringify(this.shared, null, 2)};`,
      `export const NEIGHBOURS = ${JSON.stringify(others, null, 2)};`,
      `export const PAGE = ${JSON.stringify(this.page(door))};`,
      "",
    ].join("\n"));
    await writeFile(path.join(out, "_headers"), this.headers(door));
    const report = spawnSync(process.execPath, [path.join(SKILL, "scripts/build_network.mjs"), hocon, "--manifest", manifest], { encoding: "utf8" });
    const notes = report.stdout.split("\n").filter((line) => /^(WARNING|ERROR|OK|FAILED)|instruction chars/.test(line.trim()));
    console.log(`\n${door.name}: ${this.page(door)}\n${notes.join("\n")}`);
    if (report.status !== 0) {
      throw new Error(`The network of ${door.name} did not build.\n${report.stdout}${report.stderr}`);
    }
  }

  async build() {
    await this.load();
    await rm(this.out, { recursive: true, force: true });
    for (const door of this.doors) {
      await this.buildDoor(door);
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await new Neighbourhood(process.argv[2] || "local").build();
}
