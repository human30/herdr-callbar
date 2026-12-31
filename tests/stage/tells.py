#!/usr/bin/env python3
"""Stands in for an agent's own program where it is asked how much of a plan is used, and answers as the
real one does, about a made-up plan. Usage: tells.py <agent> <the words it was started with>

What it was asked is noted in ~/asked.jsonl. ~/plan.json can say something else than what stands here."""

import json
import os
import sys
import time

NOW, HOUR, DAY = time.time(), 3600, 86400


HOME = os.environ.get("USERPROFILE") or os.environ["HOME"]


def note(what):
    with open(os.path.join(HOME, "asked.jsonl"), "a", encoding="utf-8") as handle:
        handle.write(json.dumps(what) + "\n")


def iso(at):
    return time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime(at))


def claude(_words):
    window = lambda share, after: {"utilization": share, "resets_at": iso(NOW + after)}  # noqa: E731
    session, week = window(32, 2 * HOUR + 600), window(61, 3 * DAY + 5 * HOUR + 60)
    scoped = {"kind": "weekly_scoped", "group": "weekly", "percent": 12, "resets_at": week["resets_at"], "scope": {"model": {"id": None, "display_name": "Opus"}}}
    usage = {"subscription_type": "max", "rate_limits_available": True, "rate_limits": {
        "five_hour": session, "seven_day": week, "seven_day_opus": None, "seven_day_sonnet": None, "limits": [
            {"kind": "session", "group": "session", "percent": 32, "resets_at": session["resets_at"], "scope": None},
            {"kind": "weekly_all", "group": "weekly", "percent": 61, "resets_at": week["resets_at"], "scope": None}, scoped]}}  # fmt: skip
    for line in sys.stdin:
        asked = json.loads(line)
        what = asked["request"]["subtype"]
        note(what)
        said = {"initialize": {"account": {"email": "nobody@example.com"}}, "get_usage": usage, "get_context_usage": {"maxTokens": 200000, "totalTokens": 3000, "percentage": 2}}[what]
        yield {"type": "control_response", "response": {"subtype": "success", "request_id": asked["request_id"], "response": said}}


def codex(_words):
    for line in sys.stdin:
        asked = json.loads(line)
        note(asked["method"])
        if asked["method"] == "initialize":
            yield {"id": asked["id"], "result": {"userAgent": "made-up"}}
        elif asked["method"] == "account/rateLimits/read":
            window = lambda share, minutes, after: {"usedPercent": share, "windowDurationMins": minutes, "resetsAt": int(NOW + after)}  # noqa: E731
            yield {"id": asked["id"], "result": {"rateLimits": {"limitId": "codex", "primary": window(84, 300, HOUR), "secondary": window(41, 10080, 4 * DAY), "planType": "plus"}}}


def antigravity(words):
    if words == ["--help"] and os.path.exists(os.path.join(HOME, "older")):
        yield "Usage of agy:\n  usage: agy [what to do]\n  print usage and more"
        return
    if words == ["--help"]:
        yield "Usage of agy:\n  --conversation   Go on with one\n\nCommands:\n  agy models    List the models\n  agy usage     Show what is left"
        return
    bucket = lambda ident, window, left, after: {"id": ident, "window": window, "remaining_fraction": left, "reset_time": iso(NOW + after)}  # noqa: E731
    yield json.dumps({"status": "SUCCESS", "command": {"name": "usage", "data": {"groups": [
        {"name": "Gemini Models", "buckets": [bucket("gemini-weekly", "weekly", 0.39, 5 * DAY), bucket("gemini-5h", "5h", 0.74, 3 * HOUR)]},
        {"name": "Claude and GPT models", "buckets": [bucket("3p-weekly", "weekly", 0.96, 6 * DAY), {"id": "3p-5h", "window": "5h"}]}]}}}, indent=2)  # fmt: skip


def muse(words):
    if words == ["--help"]:
        yield "Usage: muse [prompt]\n\nCommands:\n  usage    Show how much of the plan is used"
        return
    window = lambda share, minutes, after: {"usedPercent": share, "resetsAtMs": int((NOW + after) * 1000), "windowDurationMins": minutes}  # noqa: E731
    yield {"schemaVersion": 1, "allowance": {"asOfMs": int(NOW * 1000), "window": window(8, 300, HOUR), "weekly": window(23, 10080, 2 * DAY)}}


if __name__ == "__main__":
    agent, given = sys.argv[1], sys.argv[2:]
    if given != ["--help"]:
        note([agent, *given])
    other = os.path.join(HOME, "plan.json")
    if os.path.exists(other) and given != ["--help"]:
        with open(other, encoding="utf-8") as handle:
            sys.exit(print(handle.read().strip(), flush=True))
    for each in {"claude": claude, "codex": codex, "agy": antigravity, "muse": muse}[agent](given):
        print(each if isinstance(each, str) else json.dumps(each, separators=(",", ":")), flush=True)
