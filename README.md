# herdr-windows

More windows for [Herdr](https://herdr.dev), as many as you have monitors. Each one has tabs you can split, and holds your mods and the agents already running: Trello on one screen, an agent beside Gitea on another. For Windows and Linux.

![A second window with tests beside an agent](preview.png)

## Using it

- **Open one:** run *Windows: open another…* in the command palette, or press `Ctrl+Alt+J`. There you also show, rename, close and delete windows, and send the terminal in use to one.
- **Fill it:** a new tab asks what goes there: a mod, an agent or a terminal. `+` opens another tab, and the buttons on a pane split it.
- **Drag:** a tab or a pane's title moves it along the bar, beside another pane, to another window, to an empty spot of any screen (a new window), or back to the main one. Resting on a tab shows it.
- An agent stays where it runs. The window shows the same terminal, and closing the pane or the window doesn't end it. A terminal shown in two places takes the size of the one last typed in.
- The windows follow the project shown in the main one. The pin on the bar keeps a window on its own.
- Theme, settings, mods and shortcuts follow the main window. Your shortcuts for tabs and panes act on the window you're in, and the others are left out, so none can close something you don't see.
- Only the main window plays sounds and tells you about agents.

## On Linux

It needs Python 3, which most distributions already have.

On X11 everything above works. Wayland doesn't let a program know where windows are, place them or bring them forward, so there:

- Letting go of a tab outside its window always makes a new one, where the desktop puts it. To send something to a window that is already open, use **Send here** in the list of windows.
- **Show** may not bring the window to the front.

## Installing

**From the gallery:** at herdr.dev/mods, open **windows** and ask Herdr's agent to add it, e.g. *"add the mod https://github.com/Costenarojp/herdr-windows"*.

**From a clone**, copy the mod into Herdr (again after every change: Herdr reloads only files that really live in `mods/`):

```sh
npm run install-mod
```

Then copy the shortcut from [`keys.json`](keys.json) into `~/.config/herdr-app/keys.json`.

To open and close the windows together with Herdr, add this block to your layout, in a status row for example. It is also a button for the list of windows; the pin of each one there says whether it takes part.

```json
{ "type": "block", "id": "windows-status", "size": { "px": 44 }, "content": { "mod": "windows", "props": { "role": "status" } } }
```

## How it works

Herdr has one window per process, so each window is a second Herdr with a folder of its own, `~/.config/herdr-app/data/windows/<id>`. It costs about 130 MB of memory. `windows.ps1` (`windows.py` on Linux) creates, starts and closes them; the rest is files: a window reads the main one's `view.json`, layout, settings and shortcuts, and takes what others send from its `inbox` folder.

- The mods in a window are copies with their own state: SQL Server's tabs and history aren't the ones of the main window. Agents' requests (`sqlserver ask`) reach whichever window has the console open.
- No passwords are copied. A mod that keeps its credentials outside its folder, as Trello and Gitea do, finds them where they are.
- Only the mods in use are copied.
- It runs PowerShell, or Python on Linux, to manage the windows. It makes no network requests, and deleting a window deletes only that window's folder.
- This isn't a feature of Herdr's: a new version may need changes here.

## Development

`npm test` covers the tabs and splits (`tree.js`) and what a window takes from the main one (`home.js`), the requests between windows (`relay.js`), and `windows.ps1` or `windows.py`, whichever the system uses, against a temporary folder. To try it without touching your Herdr, install into another folder and start it: `HERDR_APP_HOME=/some/folder npm run install-mod`, then `HERDR_APP_HOME=/some/folder herdr-app`.
