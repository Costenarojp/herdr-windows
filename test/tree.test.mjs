import test from "node:test";
import assert from "node:assert/strict";
import * as T from "../mods/windows/tree.js";

const names = (l) => T.tabs(l).map((t) => T.panes(t).map((p) => { const c = T.contentOf(p); return c?.mod ?? c?.terminal ?? "-"; }).join("|"));
const paneWith = (l, what) => T.panes(l).find((p) => { const c = T.contentOf(p); return (c?.mod ?? c?.terminal) === what; }).id;
const ids = (n, out = []) => { if (n.id) out.push(n.id); (n.children ?? []).forEach((c) => ids(c, out)); return out; };
const sound = (l) => { const all = ids(l); assert.equal(new Set(all).size, all.length, "ids repeat"); assert.ok(T.isWindowLayout(l)); assert.ok(T.tabs(l).some((t) => t.id === T.activeTab(l).id)); };
const start = () => ["trello", "sqlserver", "gitea"].reduce((l, mod) => T.addTab(l, { mod }), T.emptyWindow());

test("a new window opens on the launcher, and choosing fills it", () => {
  let l = T.emptyWindow({ theme: "x" });
  assert.deepEqual(names(l), ["-"]);
  l = T.setContent(l, T.panes(l)[0].id, { mod: "trello" });
  assert.deepEqual(names(l), ["trello"]);
  assert.equal(l.theme, "x");
  sound(l);
});

test("tabs: order, step, close", () => {
  let l = start();
  assert.deepEqual(names(l), ["-", "trello", "sqlserver", "gitea"]);
  l = T.closeTab(l, T.tabs(l)[0].id);
  assert.equal(names({ children: [{ id: T.TABS, children: [T.activeTab(l)] }] })[0], "gitea");
  assert.deepEqual(names(T.moveTab(l, T.tabs(l)[2].id, 0)), ["gitea", "trello", "sqlserver"]);
  assert.deepEqual(names(T.moveTab(l, T.tabs(l)[0].id, 2)), ["sqlserver", "trello", "gitea"]);
  assert.equal(T.activeTab(T.step(l, 1)).id, T.tabs(l)[0].id);
  for (const t of T.tabs(l)) l = T.closeTab(l, t.id);
  assert.deepEqual(names(l), ["-"], "the last tab leaves the launcher");
  sound(l);
});

test("split, move and close keep the other panes' blocks", () => {
  let l = T.addTab(T.emptyWindow(), { mod: "trello" });
  const trello = paneWith(l, "trello"), body = T.findPane(l, trello).children[1];
  l = T.split(l, trello, "right", { terminal: "t7" });
  l = T.split(l, paneWith(l, "t7"), "bottom", { mod: "gitea" });
  assert.deepEqual(names(l)[1], "trello|t7|gitea");
  l = T.movePane(l, paneWith(l, "gitea"), trello, "left");
  assert.deepEqual(names(l)[1], "gitea|trello|t7");
  l = T.paneToTab(l, paneWith(l, "t7"), 0);
  assert.deepEqual(names(l), ["t7", "-", "gitea|trello"]);
  l = T.closePane(l, paneWith(l, "gitea"));
  assert.deepEqual(names(l)[2], "trello");
  assert.deepEqual(T.findPane(l, trello).children[1], body);
  assert.ok(!ids(l).some((id) => id.startsWith("split")), "empty splits are gone");
  sound(l);
});

test("a tab with one pane has no head", () => {
  let l = T.addTab(T.emptyWindow(), { mod: "trello" });
  const id = paneWith(l, "trello");
  assert.equal(T.findPane(l, id).children[0].hidden, true);
  l = T.split(l, id, "right");
  assert.ok(T.panes(T.activeTab(l)).every((p) => !p.children[0].hidden));
});

test("moving a pane beside itself or nowhere changes nothing", () => {
  const l = start(), id = paneWith(l, "trello");
  assert.equal(T.movePane(l, id, id, "left"), l);
  assert.equal(T.movePane(l, id, "pane-999", "left"), l);
  assert.equal(T.split(l, id, "middle"), l);
  assert.equal(T.closePane(l, "tab-1"), l);
});

test("a pane whose terminal ended goes away", () => {
  let l = T.addTab(T.emptyWindow(), { terminal: "t1" });
  l = T.split(l, paneWith(l, "t1"), "right", { terminal: "t2" });
  assert.deepEqual(names(T.dropTerminals(l, new Set(["t2"]))), ["-", "t2"]);
  assert.equal(T.dropTerminals(l, new Set(["t1", "t2"])), l);
});

test("random edits never break the tree", () => {
  let seed = 7;
  const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
  let l = T.emptyWindow();
  for (let i = 0; i < 3000; i++) {
    const p = T.panes(l), a = p[rnd(p.length)].id, b = p[rnd(p.length)].id, side = ["left", "right", "top", "bottom"][rnd(4)], t = T.tabs(l);
    l = [() => T.split(l, a, side, { mod: `m${i}` }), () => T.closePane(l, a), () => T.movePane(l, a, b, side), () => T.paneToTab(l, a, rnd(4)), () => T.addTab(l, { terminal: `t${i}` }),
      () => T.closeTab(l, t[rnd(t.length)].id), () => T.moveTab(l, t[rnd(t.length)].id, rnd(5)), () => T.setContent(l, a, rnd(2) ? { mod: "x" } : null)][rnd(8)]();
    sound(l);
    const area = T.rects(l, 1000, 800).reduce((s, r) => s + r.w * r.h, 0);
    assert.ok(area > 0 && area <= 1000 * 760 + 1);
  }
});

test("where a drop lands", () => {
  let l = T.addTab(T.emptyWindow(), { mod: "a" });
  l = T.split(l, paneWith(l, "a"), "right", { mod: "b" });
  const list = T.rects(l, 1001, 840);
  assert.deepEqual(list.map((r) => [r.x, r.y, r.w, r.h]), [[0, 40, 500, 800], [501, 40, 500, 800]]);
  assert.equal(T.dropTarget(list, 990, 400).side, "right");
  assert.equal(T.dropTarget(list, 990, 400).pane, paneWith(l, "b"));
  assert.equal(T.dropTarget(list, 250, 830).side, "bottom");
  assert.equal(T.dropTarget(list, 250, 10), null);
});

test("a pane that leaves gives its room to a neighbour", () => {
  let l = T.addTab(T.emptyWindow(), { mod: "a" });
  l = T.split(l, paneWith(l, "a"), "right", { mod: "b" });
  l = T.split(l, paneWith(l, "a"), "right", { mod: "c" });
  l = T.closePane(l, paneWith(l, "c"));
  const [a, b] = T.rects(l, 1001, 840);
  assert.equal(a.w, b.w);
});

test("a pane dropped on an empty one takes its place", () => {
  let l = T.addTab(T.emptyWindow(), { mod: "a" });
  l = T.split(l, paneWith(l, "a"), "right");
  l = T.addTab(l, { terminal: "t1" });
  const empty = T.panes(T.tabs(l)[1]).find((p) => !T.contentOf(p)).id;
  l = T.movePane(l, paneWith(l, "t1"), empty, "left");
  assert.deepEqual(names(l), ["-", "a|t1"]);
  sound(l);
});

test("Herdr took an ended terminal's block out: the headless pane goes too", () => {
  let l = T.addTab(T.emptyWindow(), { mod: "a" });
  l = T.split(l, paneWith(l, "a"), "right", { terminal: "t1" });
  T.findPane(l, paneWith(l, "t1")).children.pop();
  l = T.dropTerminals(l, new Set());
  assert.deepEqual(names(l), ["-", "a"]);
  sound(l);
});
