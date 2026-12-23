// The files another window starts from. Each window is a Herdr of its own with its own folder; what
// it looks like comes from the main one.

export const LAYOUT = "window";

// Look of the main layout that means something without its blocks.
const LOOK = ["theme", "themes", "colors", "font", "font_size", "font_weight", "font_weight_bold", "ui_font", "ui_font_size", "background",
  "canvas", "window_blur", "terminal_padding", "terminal_line_height", "terminal_cell_width", "terminal_scroll_speed", "program_background",
  "minimum_contrast", "pane_scrollbars", "divider"];

export function lookOf(mainLayout) {
  const look = {};
  for (const key of LOOK) if (mainLayout?.[key] !== undefined) look[key] = mainLayout[key];
  look.toast = "windows";
  look.divider ??= { width: 1, color: "border" };
  return look;
}

// The window's layout with the main one's present look: what the main one dropped goes too.
export function withLook(layout, look) {
  const next = {};
  for (const [key, value] of Object.entries(layout)) if (!LOOK.includes(key)) next[key] = value;
  return { ...look, ...next, toast: look.toast };
}

// Everything the person set, but quiet: only the main window alerts, updates and reports.
export const settingsFor = (main) => ({ ...main, sounds: { ...main?.sounds, enabled: false }, updates: "off", telemetry: false });

// Every shortcut that acts on tabs, panes or spaces would act on the main window's, which this one
// doesn't show: closing "the tab" here could end an agent there. So only these pass, and the ones
// with a counterpart here get it.
const SAME = /^(app\.zoom_(in|out|reset)|window\.(minimize|maximize|close))$/;
const TERMINAL = /^(send:[^]*|terminal|terminal\.(copy|paste|paste_image|search|select_all|scroll))$/;
// Herdr's own groups of commands: a mod with such a name doesn't get them.
const HERDR = /^(agent|app|layout|mod|overlay|pane|space|tab|terminal|window)$/;
const OURS = {
  "tab.new": "windows.new-tab", "tab.close": "windows.close-tab", "tab.next": "windows.next-tab", "tab.prev": "windows.previous-tab",
  "pane.close": "windows.close-pane", "pane.split:right": "windows.split-right", "pane.split:down": "windows.split-down",
};

function translate(action) {
  if (typeof action === "string") {
    if (SAME.test(action)) return action;
    const tab = /^tab\.select:([1-9])$/.exec(action);
    return tab ? `windows.tab-${tab[1]}` : OURS[action] ?? null;
  }
  const { command, args = {} } = action ?? {};
  const simple = !Object.keys(args).length ? translate(String(command)) : null;
  if (simple) return simple;
  if (command === "pane.split" && !args.mod && !args.argv) return OURS[`pane.split:${args.direction}`] ?? null;
  if (command === "tab.new" && /^[\w-]+$/.test(args.mod ?? "") && !args.props) return `windows.open-${args.mod}`;
  return null;
}

export function keysFor(main, mods = []) {
  const global = {}, terminal = {};
  for (const [keys, action] of Object.entries(main?.global ?? {})) {
    const own = typeof action === "string" && /^([\w-]+)\.[\w-]+$/.exec(action)?.[1];
    const ours = translate(action) ?? (own && !HERDR.test(own) && mods.includes(own) ? action : null);
    if (ours) global[keys] = ours;
  }
  for (const [keys, action] of Object.entries(main?.terminal ?? {})) if (typeof action === "string" && TERMINAL.test(action)) terminal[keys] = action;
  const out = { global, terminal };
  for (const mod of mods) if (main?.[`mod:${mod}`]) out[`mod:${mod}`] = main[`mod:${mod}`];
  return out;
}

// What a pane may be asked to hold, from a message of another window: nothing but these.
export function cleanContent(value) {
  if (typeof value?.terminal === "string" && /^([a-z0-9][\w.-]*\/)?t[0-9a-z]+$/.test(value.terminal)) return { terminal: value.terminal };
  if (typeof value?.mod === "string" && /^[A-Za-z0-9_][\w.-]*$/.test(value.mod) && value.mod !== "windows") {
    return value.props && typeof value.props === "object" && !Array.isArray(value.props) ? { mod: value.mod, props: value.props } : { mod: value.mod };
  }
  return null;
}

export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const parse = (text) => { try { return JSON.parse(text ?? "null"); } catch { return null; } };
export const windowId = (names) => { let n = 1; while (names.includes(`w${n}`)) n++; return `w${n}`; };
