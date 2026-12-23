// The panes of this window, seen from its own mods.
import { agents, layout, openOverlay, run, setShared, shared, terminals } from "herdr";
import { activeTab, contentOf, panes } from "./tree.js";
import { host, modTitle } from "./host.js";

export const change = (next) => {
  if (next === layout()) return;
  run("layout.set", { layout: next });
  run("layout.select", { stack: "win-tabs", child: activeTab(next).id });
};

export function describe(content) {
  if (!content) return { title: "New", status: null, program: null };
  if (content.mod) return { title: modTitle(content.mod), status: null, program: null };
  const agent = agents().find((a) => a.address === content.terminal), term = terminals().find((t) => t.address === content.terminal);
  return { title: agent?.pane_name || agent?.title || term?.title || agent?.program?.name || term?.program?.name || content.terminal, status: agent?.status ?? null, program: agent?.program ?? term?.program ?? null };
}

export const titleOf = (tab) => {
  const all = panes(tab).map((p) => describe(contentOf(p)));
  return { ...all[0], title: all.length > 1 ? `${all[0].title} +${all.length - 1}` : all[0]?.title ?? "New", status: all.map((a) => a.status).find((s) => s === "blocked") ?? all.map((a) => a.status).find(Boolean) ?? null };
};

// A press that travels becomes a drag; from there the drop overlay follows the pointer.
export class Drag {
  press(what, event) { this.from = { what, x: event.position.x, y: event.position.y }; }
  move(event) {
    if (!this.from) return;
    if (event.pressed_button !== "left") { this.from = null; return; }
    if (Math.hypot(event.position.x - this.from.x, event.position.y - this.from.y) < 8) return;
    setShared("windows.drag", this.from.what);
    this.from = null;
    openOverlay({ mod: "windows", props: { role: "drop" }, kind: "window", frame: "none", width: 1, height: 1, at: { x: 0, y: 0 } });
  }
  release() { this.from = null; }
}

// Mods must be in this window's folder before a block asks for them.
const ready = new Set();
export async function bring(content) {
  if (!content?.mod || content.mod === "windows" || ready.has(content.mod)) return;
  await host({ do: "sync", id: shared("windows.self"), mods: [content.mod] });
  ready.add(content.mod);
}
