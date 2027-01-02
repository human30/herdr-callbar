"""A stand-in for ChatGPT's servers, for the real Codex client to talk to.

Taken from human30/is-chatgpt-mcp; here the live voice also listens and can be spoken through.

It answers with what a test put into ``answers`` and records every request in ``seen``. The
sign-in it hands to Codex is made up here and is worth nothing anywhere else.

It also plays OpenAI's sign-in page and the same servers for a helper that does without Codex. No
documentation says what the real ones take, so it takes what the public source of Codex sends and
turns away the rest. A test that passes shows that the requests are as meant, and not that the
real ChatGPT takes them.
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
import re
import secrets
import shutil
import struct
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlencode, urlparse

VERSION = "0.180.0"  # The Codex version these tests were written against.
ANSWER_SDP = "v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\n"


def find_codex():
    return os.environ.get("TEST_CODEX") or shutil.which("codex")


def says(words):
    content = [{"type": "output_text", "text": words}]
    return {"type": "message", "role": "assistant", "id": "m1", "content": content}


class FakeChatGPT:
    def __init__(self):
        self.answers, self.seen = [], []
        self.used, self.credits = 12, True
        self.reset_at = int(time.time()) + 600
        self.used_by = {}  # Accounts whose limit differs from ``used``.
        self.hold = threading.Event()
        self.hold.set()
        self.lines, self.heard, self.left, self.count = [], [], 0, 0  # Of the live voice.
        self.pick_up = lambda offer: ANSWER_SDP
        self.person = "a"  # Who is in front of the sign-in page. Nobody means that they say no.
        self.closed = 0  # A status with which the way without Codex answers everything.
        self.refreshed, self.revoked = 0, []
        self._codes, self._access, self._refresh = {}, {}, {}
        fake = self

        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, *args):
                pass

            def reply(self, code, body, kind="application/json", **headers):
                raw = body if isinstance(body, bytes) else json.dumps(body).encode()
                self.send_response(code)
                self.send_header("Content-Type", kind)
                self.send_header("Content-Length", str(len(raw)))
                for name, value in headers.items():
                    self.send_header(name, value)
                self.end_headers()
                try:
                    self.wfile.write(raw)
                except OSError:
                    pass  # Codex was stopped in the meantime.

            def who(self):
                return self.headers.get("chatgpt-account-id") or "a"

            def welcome(self):
                """Whether this asker may ask: Codex always, the helper with a sign-in of its own."""
                if self.headers.get("originator") != "herdr-callbar":
                    return True
                who = fake._access.get((self.headers.get("Authorization") or "").replace("Bearer ", ""))
                assert self.headers["User-Agent"].startswith("herdr-callbar/")
                if fake.closed or not who or self.who() != who:
                    self.reply(fake.closed or 401, {"detail": "Not for you."})
                    return False
                return True

            def do_GET(self):
                if self.path.startswith("/oauth/authorize?"):
                    fake.sign_in_page(self)
                elif not self.welcome():
                    pass
                elif "/live/" in self.path and self.headers.get("Upgrade"):
                    fake.talk(self)
                elif "accounts/check" in self.path:
                    account = {"id": self.who(), "workspace_backend_origin": "https://chatgpt.com",
                               "account_routing_override": "NO_CONSTRAINT"}  # fmt: skip
                    self.reply(200, {"accounts": [account]})
                elif self.path.endswith("/usage"):
                    self.reply(200, fake.usage(self.who()))
                else:
                    self.reply(404, {"error": "unknown"})

            def do_POST(self):
                raw = self.rfile.read(int(self.headers.get("Content-Length") or 0))
                if self.path.startswith("/oauth/"):
                    fake.tokens(self, raw)
                    return
                if not self.welcome():
                    return
                body = json.loads(raw)
                fake.seen.append((self.path, body, self.who()))
                if self.path.endswith("/responses"):
                    fake.hold.wait(30)
                    self.reply(*fake.respond())
                elif "/realtime/calls" in self.path:
                    where = "/v1/realtime/calls/rtc_1234"
                    answer = fake.pick_up(body["sdp"])
                    if not answer:
                        self.reply(403, {"error": {"message": "No voice on this plan."}})
                        return
                    self.reply(201, answer.encode(), "application/sdp", Location=where)
                else:
                    self.reply(404, {"error": "unknown"})

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.daemon_threads = True
        self.address = f"http://127.0.0.1:{self.server.server_address[1]}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def close(self):
        self.hold.set()
        self.server.shutdown()
        self.server.server_close()

    # -- answers --

    def respond(self):
        turn = self.answers.pop(0) if self.answers else [says("Hello from the fake.")]
        if isinstance(turn, int):
            return turn, {"error": {"message": "no", "type": "usage_limit_reached"}}
        events = [{"type": "response.created", "response": {"id": "r1"}}]
        for index, item in enumerate(turn):
            for kind in ("added", "done"):
                event = {"type": f"response.output_item.{kind}", "output_index": index}
                events.append({**event, "item": item})
        usage = {"input_tokens": 10, "input_tokens_details": {"cached_tokens": 0},
                 "output_tokens": 5, "output_tokens_details": {"reasoning_tokens": 0},
                 "total_tokens": 15}  # fmt: skip
        events.append({"type": "response.completed", "response": {"id": "r1", "usage": usage}})
        lines = "".join(f"event: {e['type']}\ndata: {json.dumps(e)}\n\n" for e in events)
        return 200, lines.encode(), "text/event-stream"

    def usage(self, who="a"):
        used = self.used_by.get(who, self.used)
        full = used >= 100
        window = {"used_percent": used, "limit_window_seconds": 18000,
                  "reset_after_seconds": 600, "reset_at": self.reset_at}  # fmt: skip
        week = {**window, "used_percent": 40, "limit_window_seconds": 604800}
        limit = {"allowed": not full, "limit_reached": full, "primary_window": window,
                 "secondary_window": week}  # fmt: skip
        money = {"has_credits": self.credits, "unlimited": False, "balance": "12.50"}
        return {"account_id": who, "plan_type": "pro", "rate_limit": limit, "credits": money}

    def talk(self, request):
        """The side line on which Codex follows a live call: a WebSocket that a test speaks on."""
        key = request.headers["Sec-WebSocket-Key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
        accept = base64.b64encode(hashlib.sha1(key.encode()).digest()).decode()
        request.wfile.write(
            b"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
            b"Sec-WebSocket-Accept: " + accept.encode() + b"\r\n\r\n"
        )
        request.wfile.flush()
        request.close_connection = True
        self.lines.append(request.wfile)
        self.say({"type": "session.started", "session": {"id": f"s{len(self.lines)}"}})
        try:
            while True:
                head = request.rfile.read(2)
                if len(head) < 2 or head[0] & 15 == 8:
                    break
                size = head[1] & 127
                if size > 125:
                    raw = request.rfile.read(2 if size == 126 else 8)
                    size = int.from_bytes(raw, "big")
                mask, data = request.rfile.read(4), request.rfile.read(size)
                if head[0] & 15 == 1:
                    plain = bytes(b ^ mask[i % 4] for i, b in enumerate(data))
                    self.heard.append(json.loads(plain))
        except OSError:
            pass
        self.left += 1

    def say(self, event):
        raw = json.dumps(event).encode()
        size = bytes([len(raw)]) if len(raw) < 126 else b"\x7e" + struct.pack(">H", len(raw))
        self.lines[-1].write(b"\x81" + size + raw)

    def user(self, words, whole=True):
        if whole:
            self.say({"type": "turn.done", "turn": {"role": "user", "transcript": words}})
        else:
            self.say({"type": "input_transcript.added", "item": {"text": words}})

    def wants(self, words):
        self.count += 1
        item = {"type": "delegation", "target": "client", "id": f"d{self.count}",
                "content": [{"type": "input_text", "text": words}]}  # fmt: skip
        self.say({"type": "delegation.created", "item": item})

    def drop(self):
        """End the side line from ChatGPT's side."""
        self.lines[-1].write(b"\x88\x02\x03\xe8")

    def told(self):
        """What the voice was given, with split messages put together again."""
        return "".join(x["content"][0]["text"] for x in self.heard if x["type"].endswith("append"))

    # -- signing in without Codex --

    def sign_in_page(self, request):
        """The page where the person decides at once."""
        asked = {name: v[0] for name, v in parse_qs(urlparse(request.path).query).items()}
        assert asked["client_id"] == "app_EMoamEEZ73f0CkXaXp7hrann" and asked["response_type"] == "code"
        assert asked["originator"] == "herdr-callbar"  # Never Codex's own name.
        assert asked["scope"] == "openid profile email offline_access"
        assert (asked["prompt"], asked["code_challenge_method"]) == ("select_account", "S256")
        assert re.fullmatch(r"http://127\.0\.0\.1:\d+/auth/callback", asked["redirect_uri"])
        back = {"state": asked["state"]}
        if self.person:
            back["code"] = code = secrets.token_hex(8)
            self._codes[code] = {**asked, "who": self.person}
        else:
            back.update(error="access_denied", error_description="The user said no.")
        request.reply(302, {}, Location=f"{asked['redirect_uri']}?{urlencode(back)}")

    def tokens(self, request, raw):
        kind = request.headers["Content-Type"]
        if request.path == "/oauth/revoke":
            assert kind == "application/json"
            self.revoked.append(json.loads(raw)["token"])
            self._refresh.pop(self.revoked[-1], None)
            request.reply(200, {})
            return
        if kind == "application/json":  # Codex renews with JSON and trades a code with a form.
            form = json.loads(raw)
            who = self._refresh.pop(form["refresh_token"], None)
            if not who or form["grant_type"] != "refresh_token":
                request.reply(401, {"error": {"code": "refresh_token_reused", "message": "Used before."}})
                return
            self.refreshed += 1
        else:
            form = {name: values[0] for name, values in parse_qs(raw.decode()).items()}
            known = self._codes.pop(form["code"], None)
            proof = hashlib.sha256(form["code_verifier"].encode()).digest()
            proof = base64.urlsafe_b64encode(proof).rstrip(b"=").decode()
            if not known or proof != known["code_challenge"] or form["redirect_uri"] != known["redirect_uri"]:
                request.reply(400, {"error": "invalid_grant", "error_description": "No such code."})
                return
            who = known["who"]
        access, refresh = _token(who), f"rt.{secrets.token_hex(16)}"
        self._access[access] = self._refresh[refresh] = who
        request.reply(200, {"id_token": _token(who), "access_token": access, "refresh_token": refresh})

    def turn_down_tokens(self):
        self._access.clear()

    def sign_out_everywhere(self):
        self._access.clear()
        self._refresh.clear()

    # -- what Codex sent --

    def asked(self):
        """The bodies of all model requests."""
        return self.sent("/responses")

    def sent(self, path):
        return [body for where, body, _ in list(self.seen) if path in where]

    def askers(self):
        """The accounts that the model requests came from, in order."""
        return [who for path, _, who in list(self.seen) if path.endswith("/responses")]

    # -- Codex's own folder --

    def settings(self, more=""):
        here = self.address
        return f"""
model_provider = "mock"
chatgpt_base_url = "{here}/backend-api/"
experimental_realtime_ws_base_url = "{here}/v1"
cli_auth_credentials_store = "file"
check_for_update_on_startup = false
{more}
[features]
enable_request_compression = false
plugins = false
[model_providers.mock]
name = "mock"
base_url = "{here}/backend-api/codex"
wire_api = "responses"
requires_openai_auth = true
supports_websockets = false
supports_standalone_web_search = true
request_max_retries = 0
stream_max_retries = 0
"""

    def codex_home(self, folder, more="", sign_in="chatgpt"):
        os.makedirs(folder, exist_ok=True)
        config = self.settings(more)
        with open(os.path.join(folder, "config.toml"), "w", encoding="utf-8") as handle:
            handle.write(config)
        if sign_in == "none":
            return folder
        auth = {"auth_mode": "apikey", "OPENAI_API_KEY": "sk-made-up"}
        if sign_in == "chatgpt":
            token = _token("a")
            tokens = {"id_token": token, "access_token": token, "refresh_token": "made-up",
                      "account_id": "a"}  # fmt: skip
            now = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
            auth = {"auth_mode": "chatgpt", "OPENAI_API_KEY": None, "tokens": tokens,
                    "last_refresh": now}  # fmt: skip
        with open(os.path.join(folder, "auth.json"), "w", encoding="utf-8") as handle:
            json.dump(auth, handle)
        return folder


def _token(who):
    """An unsigned token, shaped like the ones Codex reads its plan from."""
    about = {"chatgpt_plan_type": "pro", "chatgpt_user_id": who, "chatgpt_account_id": who}
    claims = {"email": f"{who}-person@example.com", "https://api.openai.com/auth": about,
              "exp": int(time.time()) + 86400, "jti": secrets.token_hex(8)}  # fmt: skip
    parts = ({"alg": "none", "typ": "JWT"}, claims, {"unsigned": True})
    raw = [base64.urlsafe_b64encode(json.dumps(p).encode()).rstrip(b"=").decode() for p in parts]
    return ".".join(raw)
