"""``callbar.py start`` prints where the helper listens and starts it when needed; ``stop`` ends it.
``sign-in`` and ``sign-out`` are for calls without the Codex program."""

from __future__ import annotations

import json
import os
import secrets
import subprocess
import sys
import threading
import time
from typing import Any
from urllib.request import ProxyHandler, build_opener

from . import Problem, __version__, engines, mac, strings
from .call import Call
from .codex import find_program
from .herdr import Herdr
from .server import Door, Page, browse

PORT = 47615  # Fixed, because the browser remembers the microphone's yes for this address.
IDLE_S = 900.0


def folder() -> str:
    place = os.environ.get("CALLBAR_HOME") or os.path.expanduser("~/.config/herdr-callbar")
    os.makedirs(place, mode=0o700, exist_ok=True)
    return place


def settings() -> dict[str, Any]:
    try:
        with open(os.path.join(folder(), "config.json"), encoding="utf-8") as handle:
            found = json.load(handle)
    except FileNotFoundError:
        return {}
    except (OSError, ValueError) as exc:
        raise SystemExit(f"config.json can't be read: {exc}") from None
    return found if isinstance(found, dict) else {}


def token() -> str:
    place = os.path.join(folder(), "token")
    try:
        with open(place, encoding="utf-8") as handle:
            known = handle.read().strip()
        if len(known) >= 24:
            return known
    except FileNotFoundError:
        pass
    fresh = secrets.token_urlsafe(24)
    handle_no = os.open(place, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(handle_no, "w", encoding="utf-8") as handle:
        handle.write(fresh)
    return fresh


def ask(url: str, body: Any = None) -> Any:
    data = None if body is None else json.dumps(body).encode()
    with build_opener(ProxyHandler({})).open(url, data, timeout=3) as answer:
        return json.load(answer)


def address() -> str:
    return f"http://127.0.0.1:{int(settings().get('port') or PORT)}/{token()}/"


def stop() -> int:
    url = address()
    try:
        ask(url + "quit", {})
        for _ in range(50):
            time.sleep(0.1)
            ask(url + "hello")
    except OSError:  # Nobody answers any more.
        return 0
    print("The helper is still running.", file=sys.stderr)
    return 1


def start() -> int:
    url = address()
    try:
        if ask(url + "hello").get("version") == __version__:
            print(json.dumps({"url": url}))
            return 0
        stop()  # An older helper from before an update.
    except OSError:
        pass
    log = open(os.path.join(folder(), "helper.log"), "wb")
    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    subprocess.Popen(
        [sys.executable, "-B", os.path.join(here, "callbar.py"), "serve"],
        stdin=subprocess.DEVNULL, stdout=log, stderr=log, start_new_session=True, cwd=folder(),
    )  # fmt: skip
    for _ in range(60):
        time.sleep(0.1)
        try:
            ask(url + "hello")
        except OSError:
            continue
        print(json.dumps({"url": url}))
        return 0
    with open(log.name, encoding="utf-8", errors="replace") as handle:
        print(json.dumps({"error": handle.read()[-400:] or "The helper did not start."}))
    return 1


def spoken() -> dict[str, str]:
    return strings.words_for(strings.pick_language(str(settings().get("language") or "")))


def sign_in() -> int:
    """The same as the button on the bar, for a terminal."""
    config, words = settings(), spoken()
    over, ended = threading.Event(), []
    try:
        engine = engines.build(str(config.get("engine") or "chatgpt"), config, folder())
        page = engine.sign_in(words, lambda problem: (ended.append(problem), over.set()))
    except Problem as problem:
        print(strings.explain(words, problem.code, problem.detail))
        return 1
    print(words["sign_in_here"].format(page), flush=True)
    browse(page)
    try:
        over.wait()
        time.sleep(0.5)  # The browser gets its last page in this time.
    except KeyboardInterrupt:
        return 1
    finally:
        engine.close()
    problem = ended[0]
    print(strings.explain(words, problem.code, problem.detail) if problem else words["signed_in"])
    return 1 if problem else 0


def sign_out() -> int:
    config, words = settings(), spoken()
    try:
        ended = engines.build(str(config.get("engine") or "chatgpt"), config, folder()).sign_out()
    except Problem as problem:
        print(strings.explain(words, problem.code, problem.detail))
        return 1
    if ended is not None:
        print(words["signed_out_now" if ended else "signed_out_here"])
    return 0


def check() -> int:
    """Say what is still missing for a call, and make the Mac's app. Nothing is spent."""
    config, words = settings(), spoken()
    missing = []
    try:
        find_program("hc", str(config.get("hc") or ""))
    except Problem as problem:
        missing.append(problem)
    left = None
    try:
        engine = engines.build(str(config.get("engine") or "chatgpt"), config, folder())
        left = engine.check().get("left")
        engine.close()
    except Problem as problem:
        missing.append(problem)
    for problem in missing:
        print(strings.explain(words, problem.code, problem.detail))
        if problem.code in strings.SIGN_IN:
            print(words["how_to_sign_in"])
    if not missing:
        print(words["all_there"].format(left))
    if sys.platform == "darwin" and not config.get("browser"):
        try:
            mac.build()
        except Problem as problem:  # A browser does as well.
            print(strings.explain(words, problem.code, problem.detail))
    return 1 if missing else 0


def serve() -> int:
    config = settings()
    door = Door(int(config.get("port") or PORT), token())
    browser = str(config.get("browser") or "")
    launch, why = None, ""
    if sys.platform == "darwin" and not browser:
        launch, why = (mac.launch, "") if mac.is_current() else (None, "no_app")
    page = Page(door.url, folder(), browser, launch, why)
    try:
        engine = engines.build(str(config.get("engine") or "chatgpt"), config, folder())
    except Problem as problem:
        print(problem, file=sys.stderr)
        return 1
    call = Call(engine, Herdr(str(config.get("hc") or "")), config, page)
    door.serve(call, page)
    try:
        while not door.over.wait(1):
            if not call.live and time.monotonic() - door.seen > IDLE_S:
                break
    except KeyboardInterrupt:
        pass
    call.stop()
    time.sleep(0.5)  # The page hangs up in this time.
    page.end()
    door.leave()
    engine.close()
    return 0


def main() -> int:
    what = sys.argv[1] if len(sys.argv) > 1 else "start"
    if what == "serve":
        return serve()
    if what == "start":
        return start()
    if what == "stop":
        return stop()
    if what == "check":
        return check()
    if what == "sign-in":
        return sign_in()
    if what == "sign-out":
        return sign_out()
    if what == "language":  # The installer asks, so that the bar and the voice agree.
        print(strings.pick_language(str(settings().get("language") or "")))
        return 0
    print("usage: callbar.py start|stop|check|sign-in|sign-out|serve|language", file=sys.stderr)
    return 2
