# Windows

More windows for Herdr, one per monitor or as many as wanted. Each has tabs that split into panes, and a pane holds a mod or an agent or terminal that is already running. They follow the project, theme, settings and shortcuts of the main window. For Windows and Linux.

![A second window with tests beside an agent](preview.png)

## What you see

- **Bar** (40 px, `chrome`, `border` line below), instead of a title bar, which it also is for dragging the window: a 29 px tab per tab (70 to 190 px wide, radius 7, the shown one on `selected`, the others `muted`) with the program's icon, the title, a 7 px dot in the agent's status color and `✕`; `+`. On the right the window's name in `dim`, a pin, minimize, maximize, close.
- **Panes**: a 28 px head each (`chrome`): status dot, title, split right, split down, close. Dividers drag.
- **An empty pane**, "Open here": the mods, the agents and the terminals of every space, with the space's name and the status.
- **While dragging** a tab or a head: the place it would take is tinted; outside the window, "Let go over another window, or anywhere else for a new one".
- **List of windows** (a 560 px dialog in the main window): the terminal in use; per window a dot (open or not), its name (click to rename), what it holds, a pin (opens with Herdr), **Send here**, **Show** and **Close** or **Open**, **Delete**; below, **Send to a new window** and **New window**.
- **Status button** in the main layout (44 px): the icon and how many windows are open.

## How it behaves

- **Open:** `ctrl-alt-j`, the command palette or the status button. While that button is in the layout, the pinned windows open with Herdr. All close when the main one does.
- **Drag:** on the bar to reorder; over a pane's edge to split; over an empty pane to fill it; resting 450 ms on a tab shows it; outside, to the window under the pointer, the main one, or a new one there. On Wayland, which hides where windows are, outside is always a new window.
- **Terminals** are the main window's own, shown live, not copies. Closing a pane, a tab or a window never ends one. When one ends, its pane goes. A terminal takes the size of the window last typed in.
- **Following:** the shown space and tab come from the main window, unless the window is pinned. When a mod in a window goes to an agent, the main window goes there.
- **Shortcuts** are translated: the main window's keys for tabs and panes act on the window's own, keys of mods in use are kept, everything else is left out. An extra window can't close or kill something it doesn't show.
- **Notifications:** agents' news and sounds stay in the main window; what the mods in a window say shows there.
- **A monitor unplugged:** the window comes back on another one.

## Built from

- **One view mod**, `windows` (`place: "none"`, dialog overlay), whose `props.role` picks the view: the manager (none), `status`, `bar`, `head`, `launcher`, `drop`, `toast`.
- **Each window is a second `herdr-app` process** with `HERDR_APP_HOME` at `data/windows/<id>`: its own layout `window`, `settings.json`, `keys.json`, and copies of the mods it uses.
- **Pure modules:** `tree.js` (tabs, splits and moves, on the window's layout file, which is the only state), `home.js` (look, settings, shortcuts, checking messages), `relay.js`.
- **`windows.ps1`**, for what a mod can't do: start, show, close and delete windows, copy mods, and tell which window is at a point. `exec("powershell", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script, request])`, with a JSON request file it deletes. On Linux, `windows.py` takes the same requests: `exec("python3", ["-I", script, request])`. It finds and moves windows through `libX11`, only on X11, and closes them with `herdr-app do window.close`.
- **Between windows**, files: `data/windows/<id>/inbox/*.json` holds `{add: {mod, props} | {terminal}}` and nothing else is accepted.

## What to watch out for

- It runs PowerShell (Python 3 on Linux) and starts `herdr-app`. It makes no network requests, asks for no administrator rights and stores no passwords.
- Files are written only under `data/windows` of Herdr's folder, and in the inbox and outbox of the [SQL Server mod](https://github.com/Costenarojp/herdr-sqlserver) when a window has its console open. Deleting a window deletes only its folder.
- About 130 MB of memory per window.
- Several processes on one Herdr isn't an official feature: an update of Herdr may break it.
- Mods keep separate state in each window.

## Done when

- [ ] `herdr-app check ~/.config/herdr-app/mods/windows` passes.
- [ ] `ctrl-alt-j`, **New window** opens a window that asks what to open; picking a mod opens it.
- [ ] A running agent opened there is the same terminal as in the main window; closing the window leaves it running.
- [ ] Changing the space in the main window changes the window's mods to that project.
- [ ] A tab dragged out onto the desktop becomes a window; dragged onto another window, it moves there.
- [ ] With the status button in the layout, quitting Herdr closes the windows and starting it brings them back.
