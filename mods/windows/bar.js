// The bar of a window: its tabs, the window's buttons, and everything that keeps it in step with
// the main window (the shown space, the look, what other windows send).
import * as fs from "fs/promises";
import { div, image, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { appHome, checking, focused, layout, nextCommand, notify, run, setShared, setWindowTitle, shared, spaces, terminals, theme, watchFolder, window } from "herdr";
import * as T from "./tree.js";
import { cleanContent, parse, same } from "./home.js";
import { LINUX, MAIN, SELF, host, iconButton, mainFiles, meta, openWindow, readJson, tell, zoom } from "./host.js";
import { relayPlan } from "./relay.js";
import { Drag, bring, change, titleOf } from "./panes.js";

const STATUS = { working: "working", blocked: "blocked", done: "done", idle: "idle" };
export const TAB_MAX = 190, TAB_MIN = 70, LEFT = 8, RIGHT = 260;
export const tabWidth = (width, count) => Math.max(TAB_MIN, Math.min(TAB_MAX, (width - LEFT - RIGHT) / Math.max(1, count)));

export class Bar {
  constructor(cx) {
    this.drag = new Drag();
    this.width = 1100;
    this.gone = 0;
    this.name = "";
    if (checking() || !SELF) return;
    setShared("windows.self", SELF);
    cx.timer.every(400, (cx) => { cx.spawn(async (cx) => { await this.tick(cx); }); });
    cx.timer.every(4000, (cx) => { cx.spawn(async (cx) => { await this.mirror(cx); }); });
    cx.spawn(async (cx) => { await this.mirror(cx); });
    // Wayland doesn't tell where windows are: there, letting go outside always makes a new one (drop.js).
    if (LINUX) cx.spawn(async () => { try { setShared("windows.blind", !(await host({ do: "places" })).places); } catch (e) { this.trouble = String(e?.message ?? e); } });
    cx.timer.every(1000, (cx) => { cx.spawn(async () => { await this.relay(); }); });
    cx.spawn(async (cx) => { for (;;) { this.command(await nextCommand(), cx); cx.notify(); } });
  }

  async tick(cx) {
    if (this.busy) return;
    this.busy = true;
    try {
      const away = shared("windows.away");
      if (away) {
        setShared("windows.away", null);
        try { await this.away(away.what, away.at); } catch (e) { notify({ title: "Could not move it", body: String(e.message ?? e), level: "error" }); }
      }
      await this.follow();
      await this.inbox(cx);
      const live = terminals().map((t) => t.address);
      if (live.length) {
        const next = T.dropTerminals(layout(), new Set(live));
        // Twice in a row: the list can be short while the core reconnects.
        if (next === layout() || same(next, layout())) this.gone = 0;
        else if (++this.gone > 4) { this.gone = 0; change(next); }
      }
    } catch (e) { this.trouble = String(e?.message ?? e); }
    this.busy = false;
  }

  // The same space and tab as the main window, so mods that go by the shown project change with it.
  // When a mod here goes somewhere (to an agent, say), the main window is where it can be seen.
  async follow() {
    const view = await readJson(`${MAIN}/view.json`);
    const space = view?.active, tab = view?.spaces?.[space];
    const now = focused();
    const went = this.at && now?.tab && now.tab !== this.at.tab && spaces().some((s) => s.tabs.some((t) => t.id === this.at.tab));
    if (went) {
      const target = now.tab;
      this.at = { space: now.space, tab: target };
      this.seen = `${space} ${tab}`;
      await host({ do: "main", command: "tab.select", args: { id: target }, show: true });
      return;
    }
    if (!space || shared("windows.pinned")) { this.at = now?.tab ? { space: now.space, tab: now.tab } : null; return; }
    if (this.seen !== `${space} ${tab}`) {
      this.seen = `${space} ${tab}`;
      if (!spaces().some((s) => s.id === space)) { this.seen = null; return; }
      this.at = null;
      run("space.select", { id: space });
      if (tab) run("tab.select", { id: tab });
      return;
    }
    if (!this.at && now?.tab) this.at = { space: now.space, tab: now.tab };
  }

  async inbox(cx) {
    const box = `${appHome()}/inbox`;
    let files = [];
    try { files = (await fs.readdir(box)).map((f) => String(f).replace(/\\/g, "/").split("/").pop()).filter((f) => f.endsWith(".json")).sort(); } catch {}
    for (const file of files) {
      const message = parse(await fs.readFile(`${box}/${file}`, "utf8"));
      if (!message) continue; // still being written
      await fs.unlink(`${box}/${file}`);
      const content = cleanContent(message.add);
      if (content) await this.add(content);
      cx.notify();
    }
  }

  // An agent's requests to SQL Server's console, both ways (relay.js).
  async relay() {
    this.asked ??= new Set();
    if (this.relaying || !(this.asked.size || T.usedMods(layout()).includes("sqlserver"))) return;
    this.relaying = true;
    try {
      const from = `${MAIN}/data/sqlserver/inbox`, own = `${appHome()}/data/sqlserver`;
      const names = async (dir) => { try { return (await fs.readdir(dir)).map((f) => String(f).replace(/\\/g, "/").split("/").pop()); } catch { return []; } };
      const [mainInbox, inbox, outbox] = await Promise.all([names(from), names(`${own}/inbox`), names(`${own}/outbox`)]);
      const plan = relayPlan({ mainInbox, inbox, outbox, known: this.asked });
      for (const id of plan.copy) {
        const text = await fs.readFile(`${from}/${id}.json`, "utf8");
        if (!parse(text)) continue;
        await fs.mkdir(`${own}/inbox`, { recursive: true });
        await fs.writeFile(`${own}/inbox/${id}.json`, text);
        this.asked.add(id);
      }
      for (const id of plan.drop) await fs.unlink(`${own}/inbox/${id}.json`);
      for (const id of plan.unsee) await fs.unlink(`${own}/inbox/${id}.seen`);
      const { seen, taken, answers } = plan;
      if (seen.length + taken.length + answers.length) await host({ do: "relay", id: SELF, seen, taken, answers });
      const left = new Set(mainInbox);
      for (const id of this.asked) if (!left.has(`${id}.json`) && !answers.includes(id)) this.asked.delete(id);
    } catch (e) { this.trouble = String(e?.message ?? e); }
    this.relaying = false;
  }

  async add(content) {
    await bring(content);
    // An empty pane in the shown tab gives its place.
    const empty = T.panes(T.activeTab(layout())).find((p) => !T.contentOf(p));
    change(empty ? T.setContent(layout(), empty.id, content) : T.addTab(layout(), content));
  }

  // A tab or a pane let go outside: to the window under the pointer, to the main one, or to a new one.
  async away(what, at) {
    const under = await host({ do: "under", id: SELF, x: at.x, y: at.y, width: at.width });
    if (under.window === SELF) return;
    const l = layout();
    const list = (what.pane ? [T.findPane(l, what.pane)] : T.panes(T.tabs(l).find((t) => t.id === what.tab))).filter(Boolean);
    const contents = list.map(T.contentOf).filter(Boolean);
    if (!contents.length) return;
    if (under.main) {
      // An agent never left the main window; a mod opens there as a tab.
      for (const c of contents) {
        const { ok } = await host({ do: "main", show: true, ...(c.terminal ? { command: "pane.focus", args: { terminal: c.terminal } } : { command: "tab.new", args: { mod: c.mod } }) });
        if (!ok && c.mod) throw new Error("The main window did not open it");
      }
    } else {
      let id = under.window;
      for (const c of contents) {
        if (id) await tell(id, { add: c });
        else id = await openWindow({ content: c, at: under.x === null ? null : { x: under.x - 120, y: under.y - 16 } });
      }
    }
    change(list.reduce((next, p) => T.closePane(next, p.id), layout()));
  }

  // Look, settings, shortcuts and mods as the main window has them now.
  async mirror(cx) {
    if (this.mirroring) return;
    this.mirroring = true;
    try {
      const mods = T.usedMods(layout()).filter((m) => m !== "windows");
      const f = await mainFiles(layout(), mods), home = appHome();
      if (!same(f.keys, await readJson(`${home}/keys.json`))) await fs.writeFile(`${home}/keys.json`, JSON.stringify(f.keys, null, 2));
      const text = JSON.stringify(f.settings);
      if (text !== this.settings) {
        this.settings = text;
        if (!same(f.settings, await readJson(`${home}/settings.json`))) await fs.writeFile(`${home}/settings.json`, JSON.stringify(f.settings, null, 2));
      }
      const look = JSON.stringify({ ...f.layout, children: null });
      if (look !== JSON.stringify({ ...JSON.parse(JSON.stringify(layout())), children: null }) && look !== this.look) change(f.layout);
      this.look = look;
      for (const mod of [...mods, "windows"]) this.watch(mod, cx);
      const m = await meta(SELF);
      if (m.name !== this.name) { this.name = m.name; setWindowTitle(m.name); cx.notify(); }
      if (await this.mainGone()) run("window.close");
    } catch (e) { this.trouble = String(e?.message ?? e); }
    this.mirroring = false;
  }

  // The main window writes a beat; only when it stops is it worth asking the system.
  async mainGone() {
    const beat = await readJson(`${MAIN}/data/windows/beat.json`);
    if (!beat?.t || Date.now() - beat.t < 15000) return false;
    return !(await host({ do: "alive" })).alive;
  }

  watch(mod, cx) {
    this.watched ??= new Set();
    if (this.watched.has(mod)) return;
    this.watched.add(mod);
    cx.spawn(async (cx) => {
      for (;;) {
        await watchFolder(`${MAIN}/mods/${mod}`);
        await cx.sleep(600);
        try { await host({ do: "sync", id: SELF, mods: [mod] }); } catch (e) { this.trouble = String(e?.message ?? e); }
      }
    });
  }

  command(name, cx) {
    const l = layout(), tab = T.activeTab(l);
    // The pane that has the keyboard, else the tab's last.
    const terminal = focused()?.terminal;
    const all = T.panes(tab), pane = all.find((p) => T.contentOf(p)?.terminal && T.contentOf(p).terminal === terminal) ?? all[all.length - 1];
    const nth = /^tab-([1-9])$/.exec(name)?.[1], open = /^open-([\w-]+)$/.exec(name)?.[1];
    if (nth) { const t = T.tabs(l)[nth - 1]; if (t) change(T.activate(l, t.id)); }
    else if (open) cx.spawn(async () => { try { await this.add({ mod: open }); } catch (e) { notify({ title: `Could not open ${open}`, body: String(e.message ?? e), level: "error" }); } });
    else if (name === "new-tab") change(T.addTab(l, null));
    else if (name === "close-tab") change(T.closeTab(l, tab.id));
    else if (name === "next-tab") change(T.step(l, 1));
    else if (name === "previous-tab") change(T.step(l, -1));
    else if (name === "close-pane") change(T.closePane(l, pane.id));
    else if (name === "split-right") change(T.split(l, pane.id, "right"));
    else if (name === "split-down") change(T.split(l, pane.id, "bottom"));
  }

  render() {
    const t = theme(), l = layout(), w = window();
    if (!T.isWindowLayout(l)) return div();
    const all = T.tabs(l), active = T.activeTab(l), width = tabWidth(this.width, all.length), pinned = Boolean(shared("windows.pinned"));
    const tab = (node) => {
      const on = node.id === active.id, d = titleOf(node), p = d.program;
      return div().w(width).flex_none().pr(4).child(h_flex().id(node.id).w_full().h(29).pl(10).pr(4).gap(7).items_center().rounded(7).cursor_pointer().text_size(12.5)
        .bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted).when(!on, (el) => el.hover((s) => s.bg(t.hover)))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.drag.press({ tab: node.id }, e); })
        .on_mouse_down("middle", (_e, cx) => { cx.stop_propagation(); change(T.closeTab(layout(), node.id)); })
        .on_click(() => { if (!on) change(T.activate(layout(), node.id)); })
        .when(Boolean(p?.icon), (el) => el.child(p.tint ? svg(p.icon).size(13).flex_none().text_color(t.muted) : image(p.icon).w(13).h(13).flex_none()))
        .child(div().flex_1().min_w(0).truncate().child(d.title))
        .when(Boolean(d.status), (el) => el.child(div().size(7).rounded(4).flex_none().bg(t[STATUS[d.status]] ?? t.dim)))
        .child(iconButton(`${node.id}-close`, "close", "Close the tab. An agent in it keeps running.", () => change(T.closeTab(layout(), node.id)), { size: 20, glyph: 11 })));
    };
    return h_flex().id("windows-bar").size_full().bg(t.chrome).border_b(1).border_color(t.border).pl(LEFT).pr(6).items_center()
      .on_size_change((size, cx) => { this.width = size.width / zoom(); cx.notify(); })
      .on_window_mouse_move((e) => this.drag.move(e)).on_window_mouse_up("left", () => this.drag.release())
      .child(h_flex().flex_1().min_w(0).items_center().overflow_hidden().children(all.map(tab)).child(iconButton("new-tab", "plus", "New tab", () => change(T.addTab(layout(), null)))))
      .child(div().flex_none().max_w(110).truncate().px(8).text_size(12).text_color(t.dim).child(this.name))
      .child(iconButton("pin", "pin", pinned ? "Stays on this project. Click to follow the main window again." : "Follows the main window's project. Click to stay on this one.", () => setShared("windows.pinned", !pinned), { on: pinned }))
      .when(Boolean(w?.buttons), (el) => el
        .child(iconButton("minimize", "min", "Minimize", () => run("window.minimize"), { size: 30 }))
        .child(iconButton("maximize", w.maximized ? "restore" : "max", w.maximized ? "Restore" : "Maximize", () => run("window.maximize"), { size: 30 }))
        .child(iconButton("close-window", "close", "Close the window", () => run("window.close"), { size: 30 })));
  }
}

// On top of each pane, when a tab has more than one.
export class Head {
  constructor(_cx, props) { this.pane = props.pane; this.drag = new Drag(); }
  render() {
    const t = theme(), l = layout(), pane = T.findPane(l, this.pane);
    const d = titleOf({ children: pane ? [pane] : [] });
    return h_flex().id("head").size_full().bg(t.chrome).border_b(1).border_color(t.border).pl(10).pr(4).gap(6).items_center().text_size(12).text_color(t.muted)
      .on_mouse_down("left", (e) => this.drag.press({ pane: this.pane }, e)).on_window_mouse_move((e) => this.drag.move(e)).on_window_mouse_up("left", () => this.drag.release())
      .when(Boolean(d.status), (el) => el.child(div().size(7).rounded(4).flex_none().bg(t[STATUS[d.status]] ?? t.dim)))
      .child(div().flex_1().min_w(0).truncate().child(d.title ?? ""))
      .child(iconButton("split-right", "right", "Split right", () => change(T.split(layout(), this.pane, "right")), { size: 20, glyph: 12 }))
      .child(iconButton("split-down", "down", "Split down", () => change(T.split(layout(), this.pane, "bottom")), { size: 20, glyph: 12 }))
      .child(iconButton("close-pane", "close", "Close the pane. An agent in it keeps running.", () => change(T.closePane(layout(), this.pane)), { size: 20, glyph: 11 }));
  }
}
