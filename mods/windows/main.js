// More windows for Herdr. In the main window: the manager (`mod.open:windows`) and, in the layout, a
// small button ({"role": "status"}). In the others, the whole layout is made of this mod's parts.
import { View, div } from "gpui-kit";
import { props } from "herdr";
import { Bar, Head } from "./bar.js";
import { Launcher } from "./launcher.js";
import { Drop } from "./drop.js";
import { Manager, Status } from "./manager.js";
import { Toast } from "./toast.js";

const PARTS = { bar: Bar, head: Head, launcher: Launcher, drop: Drop, status: Status };

export default class Windows extends View {
  init(_props, cx) {
    const p = props() ?? {};
    const Part = PARTS[p.role] ?? (p.title !== undefined ? Toast : Manager);
    this.part = new Part(cx, p);
  }
  render(cx) { return this.part?.render(cx) ?? div(); }
}
