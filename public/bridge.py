#!/usr/bin/env python3
"""Pocket Harness bridge. Runs on your phone inside Termux and listens on 127.0.0.1 only.

  pkg install python android-tools
  python bridge.py --workspace ~/storage/shared/AIWorkspace

Phone control (tap, type, read screen) needs Android "Wireless debugging":
  adb pair 127.0.0.1:PAIR_PORT      (code shown on the pairing screen)
  adb connect 127.0.0.1:PORT
"""
import argparse, json, os, re, secrets, shutil, subprocess
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ap = argparse.ArgumentParser()
ap.add_argument("--workspace", default="~/AIWorkspace")
ap.add_argument("--port", type=int, default=8765)
ap.add_argument("--origin", default="", help="only accept requests from this app address")
args = ap.parse_args()

TOKEN_FILE = os.path.expanduser("~/.pocket_harness_token")
if os.path.exists(TOKEN_FILE):
    TOKEN = open(TOKEN_FILE).read().strip()
else:
    TOKEN = secrets.token_urlsafe(24)
    with open(os.open(TOKEN_FILE, os.O_WRONLY | os.O_CREAT, 0o600), "w") as f:
        f.write(TOKEN)

WORKSPACE = os.path.realpath(os.path.expanduser(args.workspace))
os.makedirs(WORKSPACE, exist_ok=True)

def inside(path):
    full = os.path.realpath(os.path.join(WORKSPACE, path))
    if full != WORKSPACE and not full.startswith(WORKSPACE + os.sep):
        raise ValueError("Path is outside the workspace")
    return full

def sh(cmd, timeout=60, shell=False):
    try:
        p = subprocess.run(cmd, shell=shell, cwd=WORKSPACE, capture_output=True, text=True, timeout=timeout)
        return (p.stdout + p.stderr)[-20000:], p.returncode
    except subprocess.TimeoutExpired:
        return "Timed out", 124

def adb(*a):
    if not shutil.which("adb"):
        raise ValueError("adb is not installed: pkg install android-tools")
    out, code = sh(["adb", "shell", *a], 30)
    if code:
        raise ValueError("adb failed (is wireless debugging connected?): " + out[:300])
    return out

def screen():
    adb("uiautomator", "dump", "/sdcard/ph_ui.xml")
    xml = adb("cat", "/sdcard/ph_ui.xml")
    items = []
    for node in re.findall(r"<node [^>]*>", xml):
        attr = dict(re.findall(r'([\w-]+)="([^"]*)"', node))
        label = attr.get("text") or attr.get("content-desc")
        click = attr.get("clickable") == "true"
        if not label and not click:
            continue
        x1, y1, x2, y2 = map(int, re.findall(r"\d+", attr["bounds"]))
        name = label or attr.get("resource-id", "").split("/")[-1]
        items.append(f'"{name}" at ({(x1+x2)//2},{(y1+y2)//2}){" [button]" if click else ""}')
    return "\n".join(items[:80]) or "Nothing readable on screen"

KEYS = {"home": "3", "back": "4", "enter": "66", "recents": "187"}

def phone(p):
    a, v = p.get("action"), str(p.get("value") or "")
    num = lambda k: str(int(float(p[k])))
    if a == "apps":
        return adb("pm", "list", "packages", "-3").replace("package:", "")
    if a == "screen":
        return screen()
    if a == "launch":
        if not re.fullmatch(r"[\w.]+", v):
            raise ValueError("Invalid package name")
        return adb("monkey", "-p", v, "-c", "android.intent.category.LAUNCHER", "1")[-200:]
    if a == "tap":
        adb("input", "tap", num("x"), num("y"))
    elif a == "swipe":
        adb("input", "swipe", num("x"), num("y"), num("x2"), num("y2"), "300")
    elif a == "type":
        # adb shell goes through a remote shell, so quote the text
        adb("input", "text", "'" + v.replace("'", "'\\''").replace(" ", "%s") + "'")
    elif a == "key":
        adb("input", "keyevent", KEYS[v])
    else:
        raise ValueError("Unknown action")
    return "ok"

def handle(method, p):
    global WORKSPACE
    if method == "info":
        return {"workspace": WORKSPACE, "adb": bool(shutil.which("adb"))}
    if method == "workspace":
        path = os.path.realpath(os.path.expanduser(p["path"]))
        roots = [os.path.realpath(os.path.expanduser("~")), "/sdcard", "/storage"]
        if not any(path == r or path.startswith(r + os.sep) for r in roots):
            raise ValueError("Choose a folder in your home or phone storage")
        os.makedirs(path, exist_ok=True)
        WORKSPACE = path
        return {"workspace": path}
    if method == "exec":
        out, code = sh(p["cmd"], 120, shell=True)
        return {"output": out, "code": code}
    if method == "ls":
        out = []
        for root, dirs, files in os.walk(WORKSPACE):
            dirs[:] = [d for d in dirs if not d.startswith(".") and d != "node_modules"]
            out += [os.path.relpath(os.path.join(root, f), WORKSPACE) for f in files]
            if len(out) > 500:
                break
        return {"files": out[:500]}
    if method == "read":
        with open(inside(p["path"]), errors="replace") as f:
            return {"output": f.read(200000)}
    if method == "write":
        full = inside(p["path"])
        os.makedirs(os.path.dirname(full), exist_ok=True)
        with open(full, "w") as f:
            f.write(p["content"])
        return {"output": "ok"}
    if method == "phone":
        return {"output": phone(p)}
    raise ValueError("Unknown method")

class H(BaseHTTPRequestHandler):
    def send(self, status, body=None):
        self.send_response(status)
        self.send_header("Access-Control-Allow-Origin", args.origin or self.headers.get("Origin", "*"))
        self.send_header("Access-Control-Allow-Headers", "content-type,x-bridge-token")
        self.send_header("Access-Control-Allow-Methods", "POST,OPTIONS")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Cross-Origin-Resource-Policy", "cross-origin")
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        if body is not None:
            self.wfile.write(json.dumps(body).encode())

    def do_OPTIONS(self):
        self.send(204)

    def do_POST(self):
        if not secrets.compare_digest(self.headers.get("x-bridge-token", "").encode(), TOKEN.encode()):
            return self.send(401, {"error": "Wrong token"})
        try:
            req = json.loads(self.rfile.read(int(self.headers.get("content-length", 0))))
            self.send(200, handle(req["method"], req.get("params") or {}))
        except Exception as e:
            self.send(400, {"error": str(e)})

    def log_message(self, fmt, *a):
        print("request", *a)

print(f"Workspace: {WORKSPACE}\nToken (paste into the app): {TOKEN}\nListening on http://127.0.0.1:{args.port}")
ThreadingHTTPServer(("127.0.0.1", args.port), H).serve_forever()
