// Notifications in the other windows: what their own mods say. News about agents is the main
// window's to tell; twice would be noise.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, closeOverlay, props, run, theme } from "herdr";

const DOT = { error: "blocked", warning: "working", success: "done", info: "accent" };
const ABOUT_AGENTS = /^(agent|terminal|pane|tab|space)\./;

export class Toast {
  constructor(cx, p) {
    // So is the layout of a space changing, which every window hears of when a tab opens in the main one.
    this.quiet = ABOUT_AGENTS.test(p.action?.name ?? "") || p.title === "Layout changed elsewhere";
    if (this.quiet && !checking()) cx.timer.after(1, () => closeOverlay(p.overlay));
  }
  render() {
    if (this.quiet) return div();
    const t = theme(), p = props() ?? {};
    return h_flex().id("toast").size_full().px(16).gap(11).items_center().bg(t.popover).cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click(() => { if (p.action?.name) run(p.action.name, p.action.args ?? {}); closeOverlay(p.overlay); })
      .child(div().size(8).rounded(4).flex_none().bg(t[DOT[p.level] ?? "accent"]))
      .child(v_flex().flex_1().min_w(0).child(div().truncate().text_size(13).font_semibold().text_color(t.foreground).child(p.title ?? ""))
        .when(Boolean(p.body), (el) => el.child(div().truncate().text_size(12).text_color(t.muted).child(String(p.body).split("\n")[0]))));
  }
}
