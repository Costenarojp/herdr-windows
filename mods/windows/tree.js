// What a window shows, kept as the window's own layout file: a bar, and a stack with one child per
// tab. A tab holds one node: a pane, or a split of nodes. Everything here takes a layout and returns
// a new one, so Herdr keeps the mods whose block ids didn't change running.
//
//   content: { mod, props? } | { terminal } | null (nothing chosen yet: the launcher)

export const BAR = "win-bar", TABS = "win-tabs";
export const BAR_HEIGHT = 40, HEAD_HEIGHT = 28, GAP = 1;

const clone = (value) => JSON.parse(JSON.stringify(value));
export const isPane = (node) => /^pane-\d+$/.test(node?.id ?? "");
const isSplit = (node) => /^split-\d+$/.test(node?.id ?? "");

function* walk(node) {
  if (!node) return;
  yield node;
  for (const child of node.children ?? []) yield* walk(child);
}
const find = (root, id) => { for (const node of walk(root)) if (node.id === id) return node; return null; };
const parentOf = (root, id) => { for (const node of walk(root)) if (node.children?.some((c) => c.id === id)) return node; return null; };

function nextId(root) {
  let max = 0;
  for (const node of walk(root)) max = Math.max(max, Number(/-(\d+)$/.exec(node.id ?? "")?.[1] ?? 0));
  return max + 1;
}

const LAUNCHER = "windows";
export function contentOf(pane) {
  const content = pane?.children?.[1]?.content;
  if (!content || (content.mod === LAUNCHER && content.props?.role === "launcher")) return null;
  return content;
}

function makePane(n, content) {
  const id = `pane-${n}`;
  return { id, type: "column", size: { weight: 1 }, children: [
    { id: `head-${n}`, type: "block", size: { px: HEAD_HEIGHT }, content: { mod: LAUNCHER, props: { role: "head", pane: id } } },
    { id: `body-${n}`, type: "block", background: "background", content: content ? clone(content) : { mod: LAUNCHER, props: { role: "launcher", pane: id } } },
  ] };
}

export function emptyWindow(look = {}) {
  return addTab({ ...clone(look), type: "column", titlebar: "none", children: [
    { id: BAR, type: "block", size: { px: BAR_HEIGHT }, window_drag: true, content: { mod: LAUNCHER, props: { role: "bar" } } },
    { id: TABS, type: "stack", children: [] },
  ] }, null);
}

export const tabs = (layout) => find(layout, TABS)?.children ?? [];
export const activeTab = (layout) => tabs(layout).find((t) => t.id === find(layout, TABS)?.active) ?? tabs(layout)[0] ?? null;
export const panes = (node) => [...walk(node)].filter(isPane);
export const findPane = (layout, id) => (isPane({ id }) ? find(layout, id) : null);
export const tabOf = (layout, paneId) => tabs(layout).find((t) => find(t, paneId)) ?? null;

// Heads only where they tell panes apart: a tab with one pane is all pane.
function tidy(layout) {
  const stack = find(layout, TABS);
  for (const tab of stack.children) {
    const all = panes(tab);
    for (const pane of all) {
      if (all.length > 1) delete pane.children[0].hidden;
      else pane.children[0].hidden = true;
    }
  }
  if (!stack.children.some((t) => t.id === stack.active)) stack.active = stack.children[0]?.id;
  return layout;
}

function edit(layout, change) {
  const next = clone(layout);
  change(next, find(next, TABS));
  if (!find(next, TABS).children.length) return addTab(next, null);
  return tidy(next);
}

export function addTab(layout, content, index = Infinity) {
  return edit(layout, (next, stack) => {
    const n = nextId(next);
    const tab = { id: `tab-${n}`, type: "column", children: [makePane(n + 1, content)] };
    stack.children.splice(Math.max(0, Math.min(index, stack.children.length)), 0, tab);
    stack.active = tab.id;
  });
}

export const activate = (layout, id) => edit(layout, (_next, stack) => { if (stack.children.some((t) => t.id === id)) stack.active = id; });

export function step(layout, by) {
  const all = tabs(layout), at = all.findIndex((t) => t.id === activeTab(layout)?.id);
  return activate(layout, all[(at + by + all.length) % all.length].id);
}

export const moveTab = (layout, id, index) => edit(layout, (_next, stack) => {
  const from = stack.children.findIndex((t) => t.id === id);
  if (from < 0) return;
  const [tab] = stack.children.splice(from, 1);
  stack.children.splice(Math.max(0, Math.min(index > from ? index - 1 : index, stack.children.length)), 0, tab);
});

export const closeTab = (layout, id) => edit(layout, (_next, stack) => {
  const at = stack.children.findIndex((t) => t.id === id);
  if (at < 0) return;
  stack.children.splice(at, 1);
  if (stack.active === id) stack.active = (stack.children[at] ?? stack.children[at - 1])?.id;
});

// Takes a node out; a neighbour gets its room. A split left with one child gives its place to it.
function take(layout, id) {
  const parent = parentOf(layout, id);
  const at = parent.children.findIndex((c) => c.id === id);
  const [node] = parent.children.splice(at, 1);
  const beside = parent.children[at - 1] ?? parent.children[at];
  if (isSplit(parent) && beside) {
    if (!node.size?.px && !beside.size?.px) beside.size = { weight: (beside.size?.weight ?? 1) + (node.size?.weight ?? 1) };
    else if (node.size?.px && beside.size?.px) beside.size = { px: beside.size.px + node.size.px };
  }
  if (isSplit(parent) && parent.children.length === 1) {
    const outer = parentOf(layout, parent.id), [only] = parent.children;
    if (parent.size) only.size = parent.size;
    outer.children[outer.children.indexOf(parent)] = only;
  } else if (parent.children.length === 0) {
    const stack = find(layout, TABS), i = stack.children.indexOf(parent);
    stack.children.splice(i, 1);
    if (stack.active === parent.id) stack.active = (stack.children[i] ?? stack.children[i - 1])?.id;
  }
  return node;
}

export const closePane = (layout, id) => (findPane(layout, id) ? edit(layout, (next) => { take(next, id); }) : layout);

export const setContent = (layout, id, content) => edit(layout, (next) => {
  const pane = findPane(next, id);
  if (!pane) return;
  // A new body id: another program must not take over the old one's state.
  const n = nextId(next);
  pane.children[1] = { ...makePane(n, content).children[1] };
  if (!content) pane.children[1].content.props.pane = id;
});

const SIDES = { left: ["row", 0], right: ["row", 1], top: ["column", 0], bottom: ["column", 1] };

function place(next, node, targetId, side) {
  const [type, after] = SIDES[side];
  const target = find(next, targetId), parent = parentOf(next, targetId);
  const at = parent.children.indexOf(target);
  if (isSplit(parent) && parent.type === type) {
    // Half of the target's room, whichever unit it is measured in.
    const size = target.size?.px ? { px: Math.round(target.size.px / 2) } : { weight: (target.size?.weight ?? 1) / 2 };
    target.size = size;
    node.size = { ...size };
    parent.children.splice(at + after, 0, node);
    return;
  }
  const split = { id: `split-${nextId(next)}`, type, size: target.size ?? { weight: 1 }, gap: GAP, children: [] };
  target.size = { weight: 1 };
  node.size = { weight: 1 };
  split.children = after ? [target, node] : [node, target];
  parent.children[at] = split;
}

export const split = (layout, id, side, content = null) => (findPane(layout, id) && SIDES[side]
  ? edit(layout, (next) => place(next, makePane(nextId(next), content), id, side)) : layout);

// Beside another pane, or in the place of an empty one; the pane keeps running.
export function movePane(layout, id, targetId, side) {
  if (id === targetId || !findPane(layout, id) || !findPane(layout, targetId) || !SIDES[side]) return layout;
  return edit(layout, (next, stack) => {
    const node = take(next, id);
    const empty = !contentOf(findPane(next, targetId));
    place(next, node, targetId, side);
    stack.active = tabOf(next, targetId).id;
    if (empty) take(next, targetId);
  });
}

export function paneToTab(layout, id, index = Infinity) {
  if (!findPane(layout, id)) return layout;
  if (panes(tabOf(layout, id)).length === 1) return moveTab(layout, tabOf(layout, id).id, index);
  return edit(layout, (next, stack) => {
    const node = take(next, id);
    delete node.size;
    const tab = { id: `tab-${nextId(next)}`, type: "column", children: [node] };
    stack.children.splice(Math.max(0, Math.min(index, stack.children.length)), 0, tab);
    stack.active = tab.id;
  });
}

// Without the panes whose terminal ended. Herdr takes the block of an ended terminal out by itself,
// which leaves a pane with only its head.
export const dropTerminals = (layout, live) => panes(layout)
  .filter((p) => p.children.length < 2 || (contentOf(p)?.terminal && !live.has(contentOf(p).terminal)))
  .reduce((next, p) => closePane(next, p.id), layout);

// Where each pane of the shown tab is, in window pixels.
export function rects(layout, width, height, zoom = 1) {
  const out = [];
  const visit = (node, x, y, w, h) => {
    if (isPane(node)) return void out.push({ id: node.id, x, y, w, h });
    const kids = (node.children ?? []).filter((c) => !c.hidden);
    const along = node.type === "row" ? w : h, gap = (node.gap ?? 0) * zoom;
    const fixed = kids.reduce((sum, c) => sum + (c.size?.px ?? 0) * zoom, 0) + gap * Math.max(0, kids.length - 1);
    const weights = kids.reduce((sum, c) => sum + (c.size?.px ? 0 : c.size?.weight ?? 1), 0) || 1;
    let at = 0;
    for (const child of kids) {
      const length = child.size?.px ? child.size.px * zoom : Math.max(0, along - fixed) * (child.size?.weight ?? 1) / weights;
      if (node.type === "row") visit(child, x + at, y, length, h);
      else visit(child, x, y + at, w, length);
      at += length + gap;
    }
  };
  const bar = BAR_HEIGHT * zoom, tab = activeTab(layout);
  if (tab) visit(tab, 0, bar, width, Math.max(0, height - bar));
  return out;
}

// The pane under a point, and the side of it the point is closest to.
export function dropTarget(list, x, y) {
  const r = list.find((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
  if (!r) return null;
  const px = (x - r.x) / r.w, py = (y - r.y) / r.h;
  const [side] = [["left", px], ["right", 1 - px], ["top", py], ["bottom", 1 - py]].sort((a, b) => a[1] - b[1])[0];
  const box = { left: { ...r, w: r.w / 2 }, right: { ...r, x: r.x + r.w / 2, w: r.w / 2 }, top: { ...r, h: r.h / 2 }, bottom: { ...r, y: r.y + r.h / 2, h: r.h / 2 } }[side];
  return { pane: r.id, side, box };
}

export const usedMods = (layout) => [...new Set(panes(layout).map((p) => contentOf(p)?.mod).filter(Boolean))];

export function isWindowLayout(value) {
  return Boolean(value && find(value, BAR) && find(value, TABS)?.type === "stack" && tabs(value).length);
}
