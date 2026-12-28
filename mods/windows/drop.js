// While a tab or a pane is dragged: covers the window, shows where it would land, and lets it go
// there, to another window, to a new one, or back to the main window.
import { div } from "gpui-kit";
import { closeOverlay, layout, props, setShared, shared, theme } from "herdr";
import * as T from "./tree.js";
import { zoom } from "./host.js";
import { LEFT, tabWidth } from "./bar.js";
import { change } from "./panes.js";

export class Drop {
  constructor() { this.what = shared("windows.drag"); this.size = null; this.at = null; }

  // { index } among the tabs, { pane, side, box } beside a pane, "out" of the window, or null.
  target(x, y) {
    const { width, height } = this.size ?? {};
    if (!width || !this.what) return null;
    if (x < 0 || y < 0 || x >= width || y >= height) return "out";
    const l = layout(), z = zoom();
    if (y < T.BAR_HEIGHT * z) {
      const count = T.tabs(l).length, w = tabWidth(width / z, count) * z;
      return { index: Math.max(0, Math.min(count, Math.round((x - LEFT * z) / w))), w };
    }
    const hit = T.dropTarget(T.rects(l, width, height, z), x, y);
    if (!hit) return null;
    const own = this.what.pane ? [this.what.pane] : T.panes(T.tabs(l).find((t) => t.id === this.what.tab)).map((p) => p.id);
    if (own.includes(hit.pane)) return null;
    return T.contentOf(T.findPane(l, hit.pane)) ? hit : { ...hit, box: T.rects(l, width, height, z).find((r) => r.id === hit.pane) };
  }

  // Resting on a tab shows it, to drop inside it.
  hover(cx) {
    const { width } = this.size ?? {}, z = zoom(), all = T.tabs(layout()), w = tabWidth((width ?? 0) / z, all.length) * z;
    const over = width && this.at.y >= 0 && this.at.y < T.BAR_HEIGHT * z ? all[Math.floor((this.at.x - LEFT * z) / w)]?.id : null;
    if (over === this.over) return;
    this.over = over;
    if (!over || over === this.what?.tab) return;
    cx.timer.after(450, (cx) => { if (this.over === over && !this.done) { change(T.activate(layout(), over)); cx.notify(); } });
  }

  finish() {
    this.done = true;
    const { what, at } = this, target = at ? this.target(at.x, at.y) : null, l = layout();
    setShared("windows.drag", null);
    closeOverlay(props().overlay);
    if (!what || !target) return;
    // This view is gone in a moment, and its tasks with it: the bar does the rest.
    if (target === "out") return void setShared("windows.away", { what, at: { ...at, width: this.size.width } });
    const list = what.pane ? [what.pane] : T.panes(T.tabs(l).find((t) => t.id === what.tab)).map((p) => p.id);
    if (target.index !== undefined) change(what.tab ? T.activate(T.moveTab(l, what.tab, target.index), what.tab) : T.paneToTab(l, what.pane, target.index));
    // A tab with several panes lands as they come, one after the other.
    else change(list.reduce(({ next, beside, side }, id) => ({ next: T.movePane(next, id, beside, side), beside: id, side: "right" }), { next: l, beside: target.pane, side: target.side }).next);
  }

  render() {
    const t = theme(), target = this.at ? this.target(this.at.x, this.at.y) : null;
    const mark = (x, y, w, h) => div().absolute().left(x / zoom()).top(y / zoom()).w(w / zoom()).h(h / zoom()).rounded(4).bg(t.accent);
    return div().id("drop").relative().size_full()
      .on_size_change((size, cx) => { this.size = size; cx.notify(); })
      .on_window_mouse_move((e, cx) => {
        if (e.pressed_button !== "left") { setShared("windows.drag", null); closeOverlay(props().overlay); return; }
        this.at = { x: e.position.x, y: e.position.y };
        this.hover(cx);
        cx.notify();
      })
      .on_window_mouse_up("left", (e) => { this.at = { x: e.position.x, y: e.position.y }; this.finish(); })
      .when(target?.index !== undefined, (el) => el.child(mark(LEFT * zoom() + target.index * target.w - 3, 7 * zoom(), 2, 26 * zoom())))
      .when(Boolean(target?.box), (el) => el.child(mark(target.box.x, target.box.y, target.box.w, target.box.h).opacity(0.25)))
      .when(target === "out", (el) => el.child(div().absolute().top(56).left(0).right(0).flex().justify_center()
        .child(div().px(14).py(8).rounded(8).bg(t.popover).border_1().border_color(t.input).text_size(12.5).text_color(t.foreground).child(shared("windows.blind") ? "Let go for a new window" : "Let go over another window, or anywhere else for a new one"))));
  }
}
