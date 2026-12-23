import test from "node:test";
import assert from "node:assert/strict";
import { cleanContent, keysFor, settingsFor, lookOf, withLook, windowId } from "../mods/windows/home.js";

test("no shortcut of another window can reach the main window's tabs, panes or agents", () => {
  const main = { global: {
    "ctrl-shift-w": "tab.close", "ctrl-shift-x": "pane.close", "ctrl-shift-n": "space.new", "alt-1": "space.select:1", "ctrl-3": "tab.select:3", "ctrl-tab": "tab.next",
    "ctrl-shift-p": "app.palette", "ctrl-q": "app.quit", "f2": "tab.rename", "ctrl-=": "app.zoom_in", "ctrl-shift-o": "pane.split:right", "alt-z": "terminal.kill",
    "ctrl-alt-t": { command: "tab.new", args: { mod: "trello", name: "Trello" } }, "ctrl-alt-c": { command: "tab.close" }, "ctrl-alt-x": { command: "tab.close", args: { id: "t" } },
    "ctrl-alt-e": { command: "tab.new", args: { argv: ["claude"] } }, "ctrl-alt-r": "tests.run", "ctrl-alt-n": "trello.reload", "ctrl-alt-m": "mod.open:trello",
  }, terminal: { "ctrl-shift-c": "terminal.copy", "ctrl-left": "send:\u001bb", "ctrl-k": "terminal.kill", "ctrl-w": "tab.close" }, "layout:x": { a: "tab.close" } };
  assert.deepEqual(keysFor(main, ["trello"]), { global: {
    "ctrl-shift-w": "windows.close-tab", "ctrl-shift-x": "windows.close-pane", "ctrl-3": "windows.tab-3", "ctrl-tab": "windows.next-tab", "ctrl-=": "app.zoom_in",
    "ctrl-shift-o": "windows.split-right", "ctrl-alt-t": "windows.open-trello", "ctrl-alt-c": "windows.close-tab", "ctrl-alt-n": "trello.reload",
  }, terminal: { "ctrl-shift-c": "terminal.copy", "ctrl-left": "send:\u001bb" } });
  assert.deepEqual(keysFor(null), { global: {}, terminal: {} });
  // A mod named like one of Herdr's own groups doesn't open the door.
  assert.deepEqual(keysFor({ global: { a: "tab.close", b: "space.close" } }, ["space", "tab"]).global, { a: "windows.close-tab" });
});

test("quiet, and looks like the main one", () => {
  assert.deepEqual(settingsFor({ zoom: 1.2, sounds: { enabled: true, done: "x.mp3" }, updates: "auto" }), { zoom: 1.2, sounds: { enabled: false, done: "x.mp3" }, updates: "off", telemetry: false });
  const look = lookOf({ theme: "a", children: [1], floating: [2], title: "Main", type: "row" });
  assert.deepEqual(look, { theme: "a", toast: "windows", divider: { width: 1, color: "border" } });
  assert.deepEqual(withLook({ type: "column", theme: "old", font: "gone", children: [] }, look), { theme: "a", toast: "windows", divider: { width: 1, color: "border" }, type: "column", children: [] });
});

test("free names", () => assert.equal(windowId(["w1", "w3"]), "w2"));

test("a message can only ask for a mod or a terminal", () => {
  assert.deepEqual(cleanContent({ terminal: "t2z", x: 1 }), { terminal: "t2z" });
  assert.deepEqual(cleanContent({ terminal: "vps/t7" }), { terminal: "vps/t7" });
  assert.deepEqual(cleanContent({ mod: "trello", props: { a: 1 }, on: 2 }), { mod: "trello", props: { a: 1 } });
  for (const bad of [null, {}, "t1", { mod: "../x" }, { mod: "a/b" }, { mod: "windows", props: { role: "bar" } }, { mod: "a b" }, { terminal: "t1; rm" }, { terminal: 3 }]) assert.equal(cleanContent(bad), null, JSON.stringify(bad));
});
