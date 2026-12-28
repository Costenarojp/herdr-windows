# windows.ps1 for Linux: the same requests and the same answers. Creates, starts, finds and closes the
# other windows. Each one is a Herdr process with its own folder, <main>/data/windows/<id>.
# Reads a JSON request file, deletes it, prints one JSON. Only Python's standard library.
import ctypes, filecmp, json, os, re, shutil, subprocess, sys, time

WRITTEN_BY_HERDR = {"gpui-kit.d.ts", "herdr.d.ts", "jsconfig.json"}  # in every home


def folder_of(id):
    if not re.fullmatch(r"w[0-9]{1,4}", str(id)):
        raise ValueError(f"Not a window: {id}")
    return os.path.join(ROOT, id)


# --- Processes ---------------------------------------------------------------------------------

# (parent, start time) of a running Herdr, or None. Any other program: (parent, None).
def process(pid):
    try:
        with open(f"/proc/{pid}/stat", encoding="utf-8", errors="replace") as f:
            text = f.read()
    except OSError:
        return None
    name, rest = text[text.index("(") + 1:text.rindex(")")], text[text.rindex(")") + 2:].split()
    if rest[0] in "ZX":
        return None
    return int(rest[1]), rest[19] if "herdr-app" in name else None


# The Herdr a file names, or None. A process id alone could belong to another program by now.
def herdr_in(file):
    try:
        with open(file, encoding="utf-8") as f:
            m = re.fullmatch(r"([0-9]{1,10}) ([0-9]{1,19})\s*", f.read())
    except (OSError, UnicodeDecodeError):
        return None
    p = m and process(m[1])
    return int(m[1]) if p and p[1] == m[2] else None


def running(id):
    return herdr_in(os.path.join(folder_of(id), "window.pid"))


def main_herdr():
    return herdr_in(os.path.join(ROOT, "main.pid"))


def window_ids():
    try:
        return sorted(n for n in os.listdir(ROOT) if re.fullmatch(r"w[0-9]{1,4}", n))
    except OSError:
        return []


# The Herdr that ran this script: its start tells one session from the next.
def session():
    pid = os.getppid()
    while pid > 1:
        p = process(pid)
        if not p:
            break
        if p[1]:
            return f"{pid} {p[1]}"
        pid = p[0]
    return ""


def herdr_exe():
    return shutil.which("herdr-app") or os.path.expanduser("~/.local/bin/herdr-app")


# A command in the Herdr whose folder is `home`.
def command(home, *arguments):
    r = subprocess.run([herdr_exe(), "do", *arguments], env={**os.environ, "HERDR_APP_HOME": home},
                       stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=20)
    return r.returncode == 0


def start_window(id):
    folder = folder_of(id)
    # A session of its own: it outlives this script, and Herdr doesn't wait for its output.
    p = subprocess.Popen([herdr_exe()], env={**os.environ, "HERDR_APP_HOME": folder}, start_new_session=True,
                         stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    now = process(p.pid)
    if not now or not now[1]:
        raise RuntimeError("Herdr did not start")
    with open(os.path.join(folder, "window.pid"), "w", encoding="utf-8") as f:
        f.write(f"{p.pid} {now[1]}")
    return p.pid


def close_window(id):
    if not running(id):
        return True
    command(folder_of(id), "window.close")
    for _ in range(80):
        if not running(id):
            return True
        time.sleep(0.1)
    return False


# --- Files -------------------------------------------------------------------------------------

def remove(path):
    if os.path.isdir(path) and not os.path.islink(path):
        shutil.rmtree(path)  # removes links as links
    else:
        os.unlink(path)


# Makes `to` the same as `source`. Links inside are not followed, and files that didn't change are not
# touched: Herdr would reload the mod.
def mirror(source, to):
    if not os.path.isdir(source):
        return
    if os.path.islink(to) or os.path.isfile(to):
        os.unlink(to)
    os.makedirs(to, exist_ok=True)
    wanted = {e.name: e for e in os.scandir(source) if not e.is_symlink() and e.name not in WRITTEN_BY_HERDR}
    for name in os.listdir(to):
        if name not in wanted and name not in WRITTEN_BY_HERDR:
            remove(os.path.join(to, name))
    for name, e in wanted.items():
        target = os.path.join(to, name)
        if e.is_dir():
            mirror(e.path, target)
        elif e.is_file():
            if os.path.isdir(target) or os.path.islink(target):
                remove(target)
            if os.path.exists(target) and filecmp.cmp(e.path, target, shallow=False):
                continue
            # In one step, so Herdr never reads half a file.
            half = os.path.join(to, f".{name}.{os.getpid()}")
            shutil.copy2(e.path, half)
            os.replace(half, target)


def sync_home(folder, mods):
    for name in ("themes", "fonts"):
        mirror(os.path.join(MAIN, name), os.path.join(folder, name))
    for mod in dict.fromkeys([*(mods or []), "windows"]):
        if not re.fullmatch(r"[A-Za-z0-9_][\w.-]*", mod):
            raise ValueError(f"Not a mod: {mod}")
        mirror(os.path.join(MAIN, "mods", mod), os.path.join(folder, "mods", mod))
    # A link here would have a window write in the main one's folder.
    for box in ("inbox", "outbox"):
        link = os.path.join(folder, "data", "sqlserver", box)
        if os.path.islink(link):
            os.unlink(link)


def unlink(path):
    try:
        os.unlink(path)
    except FileNotFoundError:
        pass


# --- Where windows are -------------------------------------------------------------------------

# Only X11 tells. On Wayland a program can't know where windows are, place one or bring it forward.
def on_x11():
    return bool(os.environ.get("DISPLAY")) and not os.environ.get("WAYLAND_DISPLAY")


class ClientMessage(ctypes.Structure):
    _fields_ = [("type", ctypes.c_int), ("serial", ctypes.c_ulong), ("send_event", ctypes.c_int), ("display", ctypes.c_void_p),
                ("window", ctypes.c_ulong), ("message_type", ctypes.c_ulong), ("format", ctypes.c_int), ("data", ctypes.c_long * 5)]


class Event(ctypes.Union):
    _fields_ = [("client", ClientMessage), ("pad", ctypes.c_long * 24)]


class Screen:
    def __init__(self):
        x = self.x = ctypes.CDLL("libX11.so.6")
        P, W, I, U = ctypes.c_void_p, ctypes.c_ulong, ctypes.c_int, ctypes.c_uint
        ref = ctypes.POINTER
        x.XOpenDisplay.restype, x.XOpenDisplay.argtypes = P, [ctypes.c_char_p]
        x.XDefaultRootWindow.restype, x.XDefaultRootWindow.argtypes = W, [P]
        x.XInternAtom.restype, x.XInternAtom.argtypes = W, [P, ctypes.c_char_p, I]
        x.XGetWindowProperty.argtypes = [P, W, W, ctypes.c_long, ctypes.c_long, I, W, ref(W), ref(I), ref(W), ref(W), ref(P)]
        x.XGetGeometry.argtypes = [P, W, ref(W), ref(I), ref(I), ref(U), ref(U), ref(U), ref(U)]
        x.XTranslateCoordinates.argtypes = [P, W, W, I, I, ref(I), ref(I), ref(W)]
        x.XSendEvent.argtypes = [P, W, I, ctypes.c_long, ref(Event)]
        x.XMoveWindow.argtypes = [P, W, I, I]
        x.XFree.argtypes = x.XSync.argtypes = None
        # A window can go while it is asked about: that is no reason to end the script.
        self.ignore = ctypes.CFUNCTYPE(I, P, P)(lambda _d, _e: 0)
        x.XSetErrorHandler(self.ignore)
        self.d = x.XOpenDisplay(None)
        if not self.d:
            raise RuntimeError("Could not reach the X server")
        self.root = x.XDefaultRootWindow(self.d)

    def atom(self, name):
        return self.x.XInternAtom(self.d, name.encode(), 0)

    # A property made of 32-bit numbers, as a list. Xlib hands each one over as a long.
    def numbers(self, window, name):
        kind, form, count, left, data = ctypes.c_ulong(), ctypes.c_int(), ctypes.c_ulong(), ctypes.c_ulong(), ctypes.c_void_p()
        r = self.x.XGetWindowProperty(self.d, window, self.atom(name), 0, 4096, 0, 0, kind, form, count, left, data)
        if r != 0 or not data.value:
            return []
        out = list(ctypes.cast(data, ctypes.POINTER(ctypes.c_ulong))[:count.value]) if form.value == 32 else []
        self.x.XFree(data)
        return out

    def pid(self, window):
        return next(iter(self.numbers(window, "_NET_WM_PID")), None)

    # The windows people see as such, the ones on top first.
    def windows(self):
        return (self.numbers(self.root, "_NET_CLIENT_LIST_STACKING") or self.numbers(self.root, "_NET_CLIENT_LIST"))[::-1]

    def find(self, pid):
        return next((w for w in self.windows() if self.pid(w) == pid), None)

    # x, y, width and height on the screen, or None.
    def box(self, window):
        root, x, y, w, h, border, depth, child = (ctypes.c_ulong(), ctypes.c_int(), ctypes.c_int(), ctypes.c_uint(), ctypes.c_uint(), ctypes.c_uint(), ctypes.c_uint(), ctypes.c_ulong())
        if not self.x.XGetGeometry(self.d, window, root, x, y, w, h, border, depth):
            return None
        if not self.x.XTranslateCoordinates(self.d, window, self.root, 0, 0, x, y, child):
            return None
        return x.value, y.value, w.value, h.value

    # The process whose window is at a point of the screen.
    def pid_at(self, x, y):
        desktop = self.numbers(self.root, "_NET_CURRENT_DESKTOP")
        hidden = self.atom("_NET_WM_STATE_HIDDEN")
        for window in self.windows():
            its = self.numbers(window, "_NET_WM_DESKTOP")
            if desktop and its and its[0] & 0xFFFFFFFF not in (desktop[0], 0xFFFFFFFF):
                continue
            if hidden in self.numbers(window, "_NET_WM_STATE"):
                continue
            box = self.box(window)
            if not box:
                continue
            # The shadow a window draws around itself is not the window.
            left, right, top, bottom = (self.numbers(window, "_GTK_FRAME_EXTENTS") + [0] * 4)[:4]
            if box[0] + left <= x < box[0] + box[2] - right and box[1] + top <= y < box[1] + box[3] - bottom:
                return self.pid(window)
        return None

    def show(self, window, at):
        if at:
            self.x.XMoveWindow(self.d, window, int(at["x"]), int(at["y"]))
        event = Event()
        event.client.type, event.client.window, event.client.format = 33, window, 32  # ClientMessage
        event.client.message_type = self.atom("_NET_ACTIVE_WINDOW")
        event.client.data[0] = 2  # asked by the person, not by a program that wants attention
        self.x.XSendEvent(self.d, self.root, 0, (1 << 19) | (1 << 20), event)  # SubstructureNotify, SubstructureRedirect
        self.x.XSync(ctypes.c_void_p(self.d), 0)


def show_window(pid, at=None):
    if not on_x11():
        return
    screen = Screen()
    for _ in range(40):
        window = screen.find(pid)
        if window:
            screen.show(window, at)
            return
        time.sleep(0.1)


# --- Requests ----------------------------------------------------------------------------------

def do_list(r):
    return {"open": [id for id in window_ids() if running(id)], "session": session()}


# What became of the requests a window copied (relay.js).
def do_relay(r):
    seen, taken, answers = (r.get(k) or [] for k in ("seen", "taken", "answers"))
    for id in [*seen, *taken, *answers]:
        if not re.fullmatch(r"[a-z0-9]{6,40}", id):
            raise ValueError(f"Not a request: {id}")
    source, to = os.path.join(folder_of(r["id"]), "data", "sqlserver"), os.path.join(MAIN, "data", "sqlserver")
    for id in seen:
        open(f"{to}/inbox/{id}.seen", "w").close()
    for id in taken:
        unlink(f"{to}/inbox/{id}.json")
        unlink(f"{to}/inbox/{id}.seen")
    for id in answers:
        os.makedirs(f"{to}/outbox", exist_ok=True)
        os.replace(f"{source}/outbox/{id}.json", f"{to}/outbox/{id}.json")
    return {"ok": True}


def do_open(r):
    folder, pid = folder_of(r["id"]), running(r["id"])
    if not pid:
        files = r.get("files") or {}
        for name in files:
            if not re.fullmatch(r"(layouts/)?[\w.-]+\.json", name):
                raise ValueError(f"Not a file of a window: {name}")
        for name in ("mods", "layouts", "inbox"):
            os.makedirs(os.path.join(folder, name), exist_ok=True)
        sync_home(folder, r.get("mods"))
        for name, text in files.items():
            with open(os.path.join(folder, name), "w", encoding="utf-8") as f:
                f.write(text)
        notes = os.path.join(MAIN, "update-notes.json")
        if os.path.exists(notes):
            shutil.copy2(notes, folder)
        pid = start_window(r["id"])
    if r.get("show") or r.get("at"):
        show_window(pid, r.get("at"))
    return {"ok": True, "pid": pid}


def do_sync(r):
    sync_home(folder_of(r["id"]), r.get("mods"))
    return {"ok": True}


def do_close(r):
    return {"ok": close_window(r["id"])}


def do_remove(r):
    folder = folder_of(r["id"])
    if not close_window(r["id"]):
        raise RuntimeError("The window did not close")
    if os.path.lexists(folder):
        remove(folder)
    return {"ok": True}


# Whether windows can be found and placed on this screen.
def do_places(r):
    return {"places": on_x11()}


# What is under a point of window r["id"], given in that window's own pixels. `width` is the window's in
# those same pixels: with the real one, it gives the scale.
def do_under(r):
    nowhere = {"window": None, "main": False, "x": None, "y": None}
    if not on_x11():
        return nowhere
    screen = Screen()
    window = screen.find(running(r["id"]))
    box = window and screen.box(window)
    if not box:
        return nowhere
    scale = box[2] / r["width"] if r.get("width") else 1
    x, y = round(box[0] + r["x"] * scale), round(box[1] + r["y"] * scale)
    pid = screen.pid_at(x, y)
    hit = next((id for id in window_ids() if pid and running(id) == pid), None)
    return {"window": hit, "main": bool(pid and not hit and main_herdr() == pid), "x": x, "y": y}


# A command in the main window.
def do_main(r):
    arguments = [str(r["command"])]
    for name, value in (r.get("args") or {}).items():
        arguments += [f"--{name}", str(value)]
    for a in arguments:
        if re.search(r'["\s]', a):
            raise ValueError(f"Not a plain argument: {a}")
    ok = command(MAIN, *arguments)
    pid = main_herdr() if r.get("show") else None
    if pid:
        show_window(pid)
    return {"ok": ok}


def do_alive(r):
    return {"alive": bool(main_herdr())}


REQUESTS = {"list": do_list, "relay": do_relay, "open": do_open, "sync": do_sync, "close": do_close, "remove": do_remove,
            "places": do_places, "under": do_under, "main": do_main, "alive": do_alive}

try:
    if not sys.platform.startswith("linux"):
        raise RuntimeError("Windows works on Windows and Linux only")
    with open(sys.argv[1], encoding="utf-8") as f:
        request = json.load(f)
    os.unlink(sys.argv[1])
    MAIN = os.path.abspath(request["main"])
    ROOT = os.path.join(MAIN, "data", "windows")
    if request.get("do") not in REQUESTS:
        raise ValueError(f"Unknown request: {request.get('do')}")
    answer = REQUESTS[request["do"]](request)
except Exception as e:
    answer = {"error": str(e) or type(e).__name__}
sys.stdout.write(json.dumps(answer))
