"""A made-up call for the stage: no sound, no account, one picture of a call that goes on."""
import json
import os
import subprocess
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from english import english

STARTED = time.time()
STATE = {"status": "talking", "version": 1, "target": "t1", "muted": False, "lines": [
    {"role": "user", "text": "주문 내역도 빠르게 해 달라고 해 줘"},
    {"role": "assistant", "text": "네, 맡겼어요. 끝나면 알려 드릴게요."}]}
if os.environ.get("STAGE_IN") == "en":
    STATE = json.loads(english(json.dumps(STATE, ensure_ascii=False)))


class Call(BaseHTTPRequestHandler):
    def do_GET(self):
        if "after=" in self.path:
            time.sleep(2)
        self.answer()

    def do_POST(self):
        self.rfile.read(int(self.headers.get("Content-Length") or 0))
        if self.path.endswith("mute"):
            STATE["muted"] = not STATE["muted"]
        if self.path.endswith("stop"):
            STATE.update(status="idle", lines=[])
        STATE["version"] += 1
        self.answer()

    def answer(self):
        body = json.dumps({**STATE, "seconds": int(time.time() - STARTED)}).encode()
        self.send_response(200)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_):
        pass


if sys.argv[1] == "start":
    serving = subprocess.Popen([sys.executable, __file__, "serve"], stdin=subprocess.DEVNULL,
                               stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, start_new_session=True)
    print(json.dumps({"url": serving.stdout.readline().strip()}))
else:
    server = ThreadingHTTPServer(("127.0.0.1", 0), Call)
    print(f"http://127.0.0.1:{server.server_port}/", flush=True)
    server.timeout = 1
    while time.time() - STARTED < 300 and STATE["status"] != "idle":
        server.handle_request()
