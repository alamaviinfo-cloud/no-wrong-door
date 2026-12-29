// What the built sites publish. Run `npm run build` first.
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";

const built = new URL("../dist/local/", import.meta.url);
const read = (path) => readFile(new URL(path, built), "utf8");
const doors = await readdir(built);

for (const slug of doors) {
  const door = JSON.parse(await read(`${slug}/door.json`));
  const network = JSON.parse(await read(`${slug}/${door.network}.network.json`));
  const manifest = JSON.parse(await read(`${slug}/agent-manifest.json`));

  test(`${door.name}: its assistant can ask every neighbour, and nobody else`, () => {
    const front = network.tools.find((agent) => agent.name === door.agent);
    const partners = front.tools.filter((tool) => tool.startsWith("http"));
    assert.equal(partners.length, doors.length - 1);
    assert.deepEqual(partners.map((url) => new URL(url).origin).sort(), [...manifest.allowed_peers].sort());
    assert.equal(manifest.peer_policy.mode, "closed");
  });

  test(`${door.name}: no action asks an assistant for a name or a phone number`, async () => {
    globalThis.document ??= undefined;
    const shared = [];
    const { registerActions } = await import(new URL(`${slug}/bridge/bridge-actions.js`, built));
    registerActions({ register: (action) => shared.push(action) });
    for (const action of shared) {
      assert.doesNotMatch(Object.keys(action.inputSchema.properties).join(), /name|phone|email|address/);
    }
    const write = shared.filter((action) => action.effect !== "read");
    assert.deepEqual(write.map((action) => action.name), ["request_help"]);
    assert.ok(!write[0].callerOrigins.includes("*"), "Only the neighbours may open a request.");
  });

  test(`${door.name}: the case system's address is not in the public list`, async () => {
    assert.ok(!(await read(`${slug}/door.json`)).includes("echodesk"));
  });
}
