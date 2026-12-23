import test from "node:test";
import assert from "node:assert/strict";
import { relayPlan } from "../mods/windows/relay.js";

const none = { copy: [], seen: [], taken: [], drop: [], unsee: [], answers: [] };
const plan = (o) => relayPlan({ mainInbox: [], inbox: [], outbox: [], known: new Set(), ...o });

test("a request is copied once, seen, taken and answered", () => {
  const known = new Set(["aaaaaa"]);
  assert.deepEqual(plan({ mainInbox: ["aaaaaa.json", "bbbbbb.tmp"] }), { ...none, copy: ["aaaaaa"] });
  assert.deepEqual(plan({ mainInbox: ["aaaaaa.json"], inbox: ["aaaaaa.json"], known }), none);
  assert.deepEqual(plan({ mainInbox: ["aaaaaa.json"], inbox: ["aaaaaa.json", "aaaaaa.seen"], known }), { ...none, seen: ["aaaaaa"] });
  assert.deepEqual(plan({ mainInbox: ["aaaaaa.json", "aaaaaa.seen"], inbox: ["aaaaaa.json", "aaaaaa.seen"], known }), none);
  assert.deepEqual(plan({ mainInbox: ["aaaaaa.json", "aaaaaa.seen"], outbox: ["aaaaaa.json"], known }), { ...none, taken: ["aaaaaa"], answers: ["aaaaaa"] });
});
test("taken in another window, or given up: gone here too", () => {
  assert.deepEqual(plan({ inbox: ["aaaaaa.json", "aaaaaa.seen"], known: new Set(["aaaaaa"]) }), { ...none, drop: ["aaaaaa"], unsee: ["aaaaaa"] });
});
test("names that aren't a request's are left alone", () => {
  assert.deepEqual(plan({ mainInbox: ["../x.json", "a b.json", "x.json"], outbox: ["..json"] }), none);
});
