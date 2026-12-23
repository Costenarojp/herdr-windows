// In the main window: the windows there are, and sending the terminal in use to one of them.
import { div } from "gpui-kit";
import { h_flex, InputState, Input, v_flex } from "gpui-base";
import { checking, closeOverlay, focused, props, run, setShared, shared, theme } from "herdr";
import * as fs from "fs/promises";
import { LAYOUT } from "./home.js";
import { MAIN, SELF, button, folderOf, host, icon, iconButton, listIds, meta, openWindow, readJson, tell, writeShared } from "./host.js";
import * as T from "./tree.js";
import { describe } from "./panes.js";

export async function readWindows() {
  const ids = await listIds();
  const { open, session } = ids.length ? await host({ do: "list" }) : { open: [], session: "" };
  const list = await Promise.all(ids.map(async (id) => {
    const layout = await readJson(`${folderOf(id)}/layouts/${LAYOUT}.json`);
    return { id, ...(await meta(id)), open: [].concat(open).includes(id), panes: T.isWindowLayout(layout) ? T.panes(layout).map(T.contentOf).filter(Boolean) : [] };
  }));
  return { list, session };
}
const saveMeta = (w, change) => { Object.assign(w, change); return writeShared(`${folderOf(w.id)}/window.meta.json`, JSON.stringify({ name: w.name, auto: w.auto })); };

export class Manager {
  constructor(cx) {
    this.list = null;
    this.error = null;
    this.busy = null;
    const at = focused();
    this.sending = at?.terminal ?? null;
    if (checking()) return;
    this.work(cx, null, async () => {});
  }

  work(cx, busy, action, close = false) {
    if (this.busy) return;
    this.busy = busy;
    this.error = null;
    cx.spawn(async (cx) => {
      try {
        await action();
        if (close) return void closeOverlay(props().overlay);
        this.list = (await readWindows()).list;
      } catch (e) { this.error = String(e.message ?? e); this.list ??= []; }
      this.busy = null;
      cx.notify();
    });
  }

  send(cx, w) {
    const content = { terminal: this.sending };
    this.work(cx, "Sending…", async () => {
      if (!w) await openWindow({ content });
      else if (w.open) { await tell(w.id, { add: content }); await host({ do: "open", id: w.id, show: true, files: {}, mods: [] }); }
      else await openWindow({ id: w.id, content });
    }, true);
  }

  rename(w, cx) {
    const input = InputState.new({ value: w.name });
    input.on("submit", (_e, cx) => { const name = input.value().trim().slice(0, 40); this.naming = null; if (name) this.work(cx, "Saving…", () => saveMeta(w, { name })); cx.notify(); });
    this.naming = { id: w.id, input };
    input.focus();
    cx.notify();
  }

  remove(cx, w) {
    if (this.removing !== w.id) { this.removing = w.id; return; }
    this.removing = null;
    this.work(cx, "Removing…", async () => {
      await host({ do: "remove", id: w.id });
      await writeShared(`${MAIN}/data/windows/windows.json`, JSON.stringify((await listIds()).filter((id) => id !== w.id)));
    });
  }

  render() {
    const t = theme(), list = this.list ?? [];
    const what = this.sending ? describe({ terminal: this.sending }).title : null;
    const row = (w) => h_flex().id(w.id).w_full().min_h(46).px(10).gap(8).items_center().rounded(8).hover((s) => s.bg(t.hover))
      .child(div().size(8).rounded(4).flex_none().bg(w.open ? t.done : t.border).tooltip(w.open ? "Open" : "Closed"))
      .child(this.naming?.id === w.id
        ? div().flex_1().child(Input.new(this.naming.input).h(28).px(8).rounded(7).border_1().border_color(t.input).bg(t.background).text_size(13))
        : v_flex().id(`${w.id}-name`).flex_1().min_w(0).cursor_pointer().tooltip("Rename").on_click((_e, cx) => this.rename(w, cx))
          .child(div().truncate().text_size(13).text_color(t.foreground).child(w.name))
          .child(div().truncate().text_size(12).text_color(t.dim).child(w.panes.map((c) => describe(c).title).join(" · ") || "Empty")))
      .child(iconButton(`${w.id}-auto`, "pin", w.auto ? "Opens and closes with Herdr. Click to stop." : "Click to open it with Herdr.", (cx) => this.work(cx, "Saving…", () => saveMeta(w, { auto: !w.auto })), { on: w.auto }))
      .when(what !== null, (el) => el.child(button(`${w.id}-send`, "Send here", (cx) => this.send(cx, w), { small: true })))
      .child(button(`${w.id}-open`, w.open ? "Show" : "Open", (cx) => this.work(cx, "Opening…", () => openWindow({ id: w.id }), true), { small: true }))
      .when(w.open, (el) => el.child(button(`${w.id}-close`, "Close", (cx) => this.work(cx, "Closing…", () => host({ do: "close", id: w.id })), { small: true })))
      .child(button(`${w.id}-remove`, this.removing === w.id ? "Really delete" : "Delete", (cx) => this.remove(cx, w), { small: true, danger: this.removing === w.id }));
    return v_flex().id("windows-manager").w_full().bg(t.popover).p(14).gap(8).text_color(t.foreground)
      .child(h_flex().gap(8).items_center().child(icon("windows", 16).text_color(t.muted)).child(div().flex_1().text_size(14).font_semibold().child("Windows"))
        .when(Boolean(this.busy), (el) => el.child(div().text_size(12).text_color(t.dim).child(this.busy))))
      .when(what !== null, (el) => el.child(div().text_size(12.5).text_color(t.muted).truncate().child(`Terminal in use: ${what}`)))
      .when(Boolean(this.error), (el) => el.child(div().text_size(12.5).text_color(t.blocked).whitespace_normal().child(this.error)))
      .when(this.list === null, (el) => el.child(div().py(8).text_size(12.5).text_color(t.dim).child("Looking for windows…")))
      .when(this.list?.length === 0, (el) => el.child(div().py(8).text_size(12.5).text_color(t.dim).whitespace_normal().child("None yet. A window has tabs of its own, with your mods and the agents already running, and can sit on another monitor.")))
      .children(list.map(row))
      .child(h_flex().pt(6).gap(8).justify_end()
        .when(what !== null, (el) => el.child(button("send-new", "Send to a new window", (cx) => this.send(cx, null))))
        .child(button("new", "New window", (cx) => this.work(cx, "Opening…", () => openWindow(), true), { primary: true })));
  }
}

// A small button for the main window's layout. While it is there, windows open and close with Herdr.
export class Status {
  constructor(cx) {
    this.count = 0;
    if (checking() || SELF) return;
    cx.spawn(async (cx) => { try { await this.start(); } catch (e) { this.trouble = String(e.message ?? e); } await this.beat(cx); });
    cx.timer.every(5000, (cx) => { cx.spawn(async (cx) => { await this.beat(cx); }); });
  }

  // Once per run of Herdr, however often this mod is reloaded.
  async start() {
    await fs.mkdir(`${MAIN}/data/windows`, { recursive: true });
    const { session, open } = await host({ do: "list" });
    if (!session) return;
    const last = await fs.readFile(`${MAIN}/data/windows/main.pid`, "utf8").catch(() => "");
    if (last === session) return;
    await fs.writeFile(`${MAIN}/data/windows/main.pid`, session);
    for (const id of await listIds()) if ((await meta(id)).auto && ![].concat(open).includes(id)) await openWindow({ id, show: false });
  }

  async beat(cx) {
    try {
      await fs.writeFile(`${MAIN}/data/windows/beat.json`, JSON.stringify({ t: Date.now() }));
      const count = (await listIds()).length;
      if (count !== this.count) { this.count = count; cx.notify(); }
    } catch {}
  }

  render() {
    const t = theme();
    return h_flex().id("windows-status").size_full().px(8).gap(5).items_center().justify_center().text_size(12).text_color(t.dim).cursor_pointer()
      .hover((s) => s.text_color(t.foreground)).tooltip(this.trouble ? `Windows: ${this.trouble}` : "Windows").on_click(() => run("mod.open", { name: "windows" }))
      .child(icon("windows", 13)).when(this.count > 0, (el) => el.child(String(this.count)));
  }
}
