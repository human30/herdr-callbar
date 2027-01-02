#!/usr/bin/env python3
"""A stand-in for herdr-core's ``hc``, written from its released API schema and its source.

Terminals live in one JSON file, so a test can play the agent. ``vps/t2`` is another machine's:
it can be cut off, and nothing else about it differs, just as in the real hc.
"""

import fcntl
import json
import os
import sys
import time

PLACE = os.environ["FAKE_HC"]


def change(action):
    with open(PLACE, "r+", encoding="utf-8") as handle:
        fcntl.flock(handle, fcntl.LOCK_EX)
        world = json.load(handle)
        result = action(world)
        handle.seek(0)
        handle.truncate()
        json.dump(world, handle, ensure_ascii=False)
    return result


def fail(kind, message, code=1):
    print(json.dumps({"error": {"kind": kind, "message": message, "hint": ""}}), file=sys.stderr)
    sys.exit(code)


def terminal(world, address):
    machine = address.partition("/")[0] if "/" in address else ""
    if machine in world["down"]:
        fail("unreachable", f"cannot reach {machine}")
    found = world["terminals"].get(address)
    if found is None:
        fail("not_found", f"no terminal {address}", 3)
    return found


def set_state(found, state, kind=""):
    if found["state"] == "working" and state != "working":
        found["turn"] += 1
    found["state"], found["kind"] = state, kind


def main():
    args = [a for a in sys.argv[1:] if a not in ("--json", "--")]
    options = {}
    for name in ("--timeout", "--lines"):
        if name in args:
            at = args.index(name)
            options[name] = float(args[at + 1])
            del args[at:at + 2]
    what, address, rest = args[0], args[1], args[2:]

    def send(world):
        found = terminal(world, address)
        if found["state"] == "blocked":
            fail("blocked", f"{address} is blocked", 9)
        turn = found["turn"]
        found["got"].append(rest[0])
        found["screen"] += "\n> " + rest[0].replace("\n", "\n  ") + "\n"
        if found["reports"] and not found.get("deaf"):
            set_state(found, "working")
        return {"turn": turn, "started": found["state"] == "working" if found["reports"] else None}

    def get(world):
        found = terminal(world, address)
        status = {"state": found["state"], "kind": found["kind"], "app": found["app"],
                  "title": found.get("title"), "msg": found.get("msg")}  # fmt: skip
        return {"address": address, "state": "live", "turn": found["turn"],
                "status": status if found["reports"] else None}  # fmt: skip

    def read(world):
        return {"text": terminal(world, address)["screen"], "how": "screen", "complete": True}

    def keys(world):
        found = terminal(world, address)
        found["keys"] += rest
        then = found["on_key"].get(rest[-1])
        if then:
            found["screen"] = then.get("screen", found["screen"])
            set_state(found, then["state"], then.get("kind", ""))
        return {}

    def interrupt(world):
        found = terminal(world, address)
        found["keys"].append("INTERRUPT")
        set_state(found, "idle")
        return {"key": "esc", "outcome": "stopped"}

    if what == "wait":
        until = time.time() + options.get("--timeout", 180)
        while time.time() < until:
            now = change(get)
            if (now["status"] or {}).get("state") != "working":
                print(json.dumps({"ended": True, "reason": "status", "turn": now["turn"],
                                  "status": (now["status"] or {}).get("state")}))  # fmt: skip
                return
            time.sleep(0.05)
        print(json.dumps({"ended": False, "reason": "timeout", "turn": 0, "status": "working"}))
        return
    known = {"send": send, "get": get, "read": read, "keys": keys, "interrupt": interrupt}
    print(json.dumps(change(known[what]), ensure_ascii=False))


main()
