// An empty pane: what to put in it. The mods first, then every agent and terminal that is running.
import { div, image, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, layout, notify, panes as terminalPanes, spaces, terminals, theme } from "herdr";
import * as T from "./tree.js";
import { modTitle, openableMods } from "./host.js";
import { bring, change, describe } from "./panes.js";

export class Launcher {
  constructor(cx, props) {
    this.pane = props.pane;
    this.mods = null;
    this.opening = null;
    if (checking()) return;
    cx.spawn(async (cx) => { try { this.mods = await openableMods(); } catch { this.mods = []; } cx.notify(); });
  }

  choose(content, cx) {
    if (this.opening) return;
    this.opening = content.mod ?? content.terminal;
    cx.spawn(async (cx) => {
      try { await bring(content); change(T.setContent(layout(), this.pane, content)); }
      catch (e) { notify({ title: "Could not open it", body: String(e.message ?? e), level: "error" }); }
      this.opening = null;
      cx.notify();
    });
  }

  render() {
    const t = theme();
    const heading = (text) => div().pt(14).pb(6).text_size(11.5).font_semibold().text_color(t.dim).child(text);
    const row = (id, left, title, right, dot, content) => h_flex().id(id).w_full().h(34).px(10).gap(9).items_center().rounded(7).cursor_pointer().text_size(13)
      .hover((s) => s.bg(t.hover)).when(this.opening === id, (el) => el.opacity(0.5)).on_click((_e, cx) => { this.choose(content, cx); cx.notify(); })
      .when(Boolean(left), (el) => el.child(left)).child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(title))
      .when(Boolean(right), (el) => el.child(div().flex_none().text_size(12).text_color(t.dim).child(right)))
      .when(Boolean(dot), (el) => el.child(div().size(7).rounded(4).flex_none().bg(dot)));
    const all = spaces(), names = new Map(all.flatMap((s) => s.tabs.map((tab) => [tab.id, s.name])));
    const order = new Map(all.map((s, i) => [s.name, i]));
    const live = new Set(terminals().map((x) => x.address));
    const running = terminalPanes().filter((p) => p.terminal && live.has(p.terminal)).map((p) => ({ ...describe({ terminal: p.terminal }), terminal: p.terminal, space: names.get(p.tab) ?? "" }))
      .sort((a, b) => Boolean(b.status) - Boolean(a.status) || (order.get(a.space) ?? 0) - (order.get(b.space) ?? 0));
    const term = (r) => row(r.terminal, r.program?.icon ? (r.program.tint ? svg(r.program.icon).size(15).flex_none().text_color(t.muted) : image(r.program.icon).w(15).h(15).flex_none()) : null,
      r.title, r.space, r.status ? t[r.status] ?? t.dim : null, { terminal: r.terminal });
    const agents = running.filter((r) => r.status), others = running.filter((r) => !r.status);
    const tabs = (this.mods ?? []).filter((m) => m.tab), more = (this.mods ?? []).filter((m) => !m.tab);
    const mod = (m) => row(m.name, null, m.title ?? modTitle(m.name), null, null, { mod: m.name });
    return div().id("launcher").size_full().bg(t.background).overflow_y_scroll().child(v_flex().w_full().max_w(520).mx_auto().px(16).pt(18).pb(24)
      .child(div().text_size(15).font_semibold().text_color(t.foreground).child("Open here"))
      .when(this.mods === null, (el) => el.child(heading("Reading the mods…")))
      .when(tabs.length > 0, (el) => el.child(heading("Mods")).children(tabs.map(mod)))
      .when(agents.length > 0, (el) => el.child(heading("Agents")).children(agents.map(term)))
      .when(others.length > 0, (el) => el.child(heading("Terminals")).children(others.map(term)))
      .when(more.length > 0, (el) => el.child(heading("Other mods")).children(more.map(mod))));
  }
}
