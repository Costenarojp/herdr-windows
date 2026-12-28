// What both sides share: the main window (the manager) and the others (bar, launcher, drops).
import * as fs from "fs/promises";
import { appHome, exec, readTextFile, writeTextFile, theme, settings } from "herdr";
import { svg, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { LAYOUT, keysFor, lookOf, parse, settingsFor, withLook, windowId } from "./home.js";
import { emptyWindow, isWindowLayout, usedMods } from "./tree.js";

export const slash = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
const here = slash(appHome());
const inside = /^(.*)\/data\/windows\/(w\d+)$/.exec(here);
export const LINUX = here.startsWith("/"); // a Windows path starts with its drive
export const MAIN = inside ? inside[1] : here;
export const SELF = inside ? inside[2] : null; // this window's id; null in the main one
export const folderOf = (id) => `${MAIN}/data/windows/${id}`;

export const zoom = () => settings().zoom ?? 1;
export const icon = (name, size = 14) => svg(`mods/windows/${name}.svg`).size(size).flex_none();

let count = 0;
export async function host(request) {
  await fs.mkdir(`${here}/data/windows`, { recursive: true });
  const file = `${here}/data/windows/request-${Date.now()}-${count++}.json`;
  await fs.writeFile(file, JSON.stringify({ main: MAIN, ...request }));
  const [program, args] = LINUX ? ["python3", ["-I", `${here}/mods/windows/windows.py`]] : ["powershell", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", `${here}/mods/windows/windows.ps1`]];
  const r = await exec(program, [...args, file], { timeout: 60000 });
  const answer = parse(r.stdout);
  if (!answer) throw new Error((r.stderr || r.stdout || `${program} gave no answer`).trim().split("\n")[0]);
  if (answer.error) throw new Error(answer.error);
  return answer;
}

export const readJson = async (path) => { try { return parse(await readTextFile(path)); } catch { return null; } };

// How the main window looks and behaves now, as the files of a window that uses `mods`.
export async function mainFiles(layout, mods) {
  const shared = await readJson(`${MAIN}/shared.json`);
  const name = /^[\w .-]+$/.test(shared?.layout ?? "") ? shared.layout : "main";
  const [mainLayout, settings, keys] = await Promise.all([readJson(`${MAIN}/layouts/${name}.json`), readJson(`${MAIN}/settings.json`), readJson(`${MAIN}/keys.json`)]);
  const look = lookOf(mainLayout);
  const themed = settings?.layouts?.[name];
  const own = settingsFor(settings);
  if (themed) own.layouts = { ...own.layouts, [LAYOUT]: themed };
  return {
    layout: withLook(isWindowLayout(layout) ? layout : emptyWindow(look), look), settings: own, keys: keysFor(keys, mods),
    shared: { layout: LAYOUT, "frame.welcomed": "finished", ...(shared?.["mod-icons"] !== undefined ? { "mod-icons": shared["mod-icons"] } : {}) },
  };
}

export const meta = async (id) => ({ name: `Window ${id.slice(1)}`, auto: true, ...(await readJson(`${folderOf(id)}/window.meta.json`)) });

export async function listIds() {
  const text = await readJson(`${MAIN}/data/windows/windows.json`);
  return Array.isArray(text) ? text.filter((id) => /^w\d{1,4}$/.test(id)) : [];
}

// Anything outside this window's own folder has to go through writeTextFile, which wants what was there.
export async function writeShared(path, text) {
  for (let i = 0; i < 4; i++) {
    try { await writeTextFile(path, text, await readTextFile(path)); return; } catch (e) { if (i === 3) throw e; }
  }
}

// `at`: where a new window's corner goes, in screen pixels.
export async function openWindow({ id = null, content = null, at = null, show = true } = {}) {
  let ids = await listIds();
  if (!id) {
    id = windowId(ids);
    await writeShared(`${MAIN}/data/windows/windows.json`, JSON.stringify([...ids, id]));
  }
  const saved = await readJson(`${folderOf(id)}/layouts/${LAYOUT}.json`);
  const mods = [...(isWindowLayout(saved) ? usedMods(saved) : []), ...(content?.mod ? [content.mod] : [])].filter((m) => m !== "windows");
  const f = await mainFiles(saved, mods);
  const old = await readJson(`${folderOf(id)}/shared.json`);
  const files = {
    [`layouts/${LAYOUT}.json`]: JSON.stringify(f.layout, null, 2), "settings.json": JSON.stringify(f.settings, null, 2), "keys.json": JSON.stringify(f.keys, null, 2),
    "shared.json": JSON.stringify({ ...old, ...f.shared }),
  };
  await host({ do: "open", id, mods: [...new Set(mods)], files, show, at });
  if (content) await tell(id, { add: content });
  return id;
}

let told = 0;
export const tell = (id, message) => writeTextFile(`${folderOf(id)}/inbox/${Date.now()}-${SELF ?? "main"}-${told++}.json`, JSON.stringify(message), null);

// The mods a pane can hold: the ones that offer themselves as a tab, then the ones with a view of their own.
export async function openableMods() {
  const shipped = Object.keys((await readJson(`${MAIN}/installed.json`)) ?? {});
  const out = [];
  let names = [];
  try { names = await fs.readdir(`${MAIN}/mods`); } catch {}
  for (const name of names.map((n) => slash(n).split("/").pop())) {
    if (name === "windows" || name.startsWith(".")) continue;
    const m = await readJson(`${MAIN}/mods/${name}/mod.json`);
    if (!m) continue;
    const tab = (m.palette ?? []).some((p) => p?.command === "tab.new" && p.args?.mod === name);
    if (tab || (!shipped.includes(name) && (m.overlay || (m.place && m.place !== "none")))) out.push({ name, title: m.title ?? name, tab });
  }
  return out.sort((a, b) => b.tab - a.tab || a.title.localeCompare(b.title));
}

export const modTitle = (name) => (name === "sqlserver" ? "SQL Server" : name.replace(/(^|-)(\w)/g, (_m, dash, c) => (dash ? " " : "") + c.toUpperCase()));

export function button(id, label, action, { primary = false, danger = false, small = false } = {}) {
  const t = theme();
  return h_flex().id(id).h(small ? 24 : 28).px(small ? 8 : 11).gap(6).items_center().rounded(6).flex_none().border_1().border_color(primary ? t.solid : t.input)
    .bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : danger ? t.blocked : t.foreground).text_size(12).cursor_pointer()
    .hover((s) => s.opacity(0.85)).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => { cx.stop_propagation(); action(cx); cx.notify(); }).child(label);
}

export function iconButton(id, name, tip, action, { on = false, size = 24, glyph = 13 } = {}) {
  const t = theme();
  return div().id(id).size(size).flex_none().flex().items_center().justify_center().rounded(6).text_color(on ? t.accent : t.muted).cursor_pointer()
    .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(tip).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => { cx.stop_propagation(); action(cx); cx.notify(); }).child(icon(name, glyph));
}
