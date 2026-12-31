"""An agent on a machine with Windows: its records are found and read with PowerShell. On Windows this
runs the one that comes with it. Elsewhere it takes a newer one, where that is installed, and only
stands in for what a list of the processes looks like."""

import json
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "stage"))

import agents  # noqa: E402

WINDOWS = os.name == "nt"
SHELL = shutil.which("powershell.exe" if WINDOWS else "pwsh")
UUID = "01cccccc-cccc-7ccc-8ccc-cccccccccccc"


def claude(home, work, _began, more, pid):
    said = [("user", agents.THANKS), ("assistant", [agents.text(agents.WELCOME)])] if more else [
        ("user", agents.ASKED), ("assistant", [{"type": "thinking", "thinking": agents.THOUGHT}, agents.text(agents.FIRST)]),
        ("assistant", [{"type": "tool_use", "id": "c1", "name": "Bash", "input": agents.RUN}]), ("user", [{"type": "tool_result", "tool_use_id": "c1", "content": agents.CAME}]),
        ("assistant", [{"type": "tool_use", "id": "c2", "name": "Write", "input": {"file_path": os.path.join(work, "count.txt"), "content": "3\n"}}]),
        ("user", [{"type": "tool_result", "tool_use_id": "c2", "content": "ok"}]), ("assistant", [agents.text(agents.ANSWER)])]  # fmt: skip
    agents.lines(f"{home}/.claude/projects/{re.sub('[^A-Za-z0-9]', '-', work)}/{UUID}.jsonl", [
        {"type": role, "uuid": f"u{more}{n}", "message": {"role": role, "content": content, **({"model": agents.MODEL} if role == "assistant" else {})}} for n, (role, content) in enumerate(said)])  # fmt: skip
    agents.lines(f"{home}/.claude/projects/-other/other.jsonl", [{"type": "user", "message": {"role": "user", "content": "Something else."}}])
    os.makedirs(f"{home}/.claude/sessions", exist_ok=True)
    with open(f"{home}/.claude/sessions/{pid}.json", "w", encoding="utf-8") as handle:
        json.dump({"pid": pid, "sessionId": UUID, "cwd": work}, handle)


def codex(home, work, began, more):
    def item(kind, **data):
        return {"type": "response_item", "payload": {"type": kind, **data}}

    def said(role, value):
        return item("message", role=role, content=[{"type": "output_text" if role == "assistant" else "input_text", "text": value}])

    def head(ident, where, when):
        stamp = time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime(when))
        return {"timestamp": stamp, "type": "session_meta", "payload": {"id": ident, "timestamp": stamp, "cwd": where, "source": "cli"}}

    path = f"{home}/.codex/sessions/2026/01/01/rollout-2026-01-01T00-00-00-{{}}.jsonl"
    if more:
        agents.lines(path.format(UUID), [said("user", agents.THANKS), said("assistant", agents.WELCOME)])
        return
    patch = "*** Begin Patch\n*** Add File: count.txt\n+3\n*** End Patch"
    agents.lines(path.format(UUID), [
        head(UUID, work, began), {"type": "turn_context", "payload": {"model": agents.MODEL}}, said("user", agents.ASKED), item("reasoning", summary=[{"type": "summary_text", "text": agents.THOUGHT}]),
        said("assistant", agents.FIRST), item("function_call", name="exec_command", call_id="c1", arguments=json.dumps({"cmd": agents.RUN["command"]})), item("function_call_output", call_id="c1", output=agents.CAME),
        item("custom_tool_call", name="apply_patch", call_id="c2", input=patch), item("custom_tool_call_output", call_id="c2", output="Done!"), said("assistant", agents.ANSWER)])  # fmt: skip
    agents.lines(path.format(UUID.replace("01", "02", 1)), [head("2", work, began - 9000), said("user", "Something from before.")])


def hermes(home, work, began, more):
    agents.hermes(home, work, began, more, folder="AppData/Local/hermes")


def hermes_listed(home, work, began, more, pid):
    agents.hermes(home, work, began, more, pid, "AppData/Local/hermes/profiles/work")
    os.makedirs(f"{home}/AppData/Local/hermes/profiles/work/runtime", exist_ok=True)
    with open(f"{home}/AppData/Local/hermes/profiles/work/runtime/active_sessions.json", "w", encoding="utf-8") as handle:
        json.dump([{"session_id": "other1", "pid": 1}, {"session_id": "s1", "pid": pid}], handle)


def antigravity(home, work, _began, more):
    log = f"{home}/.gemini/antigravity-cli/brain/{{}}/.system_generated/logs/transcript_full.jsonl"

    def step(kind, **data):
        return {"type": kind, "step_index": 0, **data}

    def asked(value):
        return step("USER_INPUT", content=f"<USER_REQUEST>\n{value}\n</USER_REQUEST>")

    if more:
        agents.lines(log.format(UUID), [asked(agents.THANKS), step("PLANNER_RESPONSE", content=agents.WELCOME)])
        return
    agents.lines(log.format(UUID), [asked(agents.ASKED), step("PLANNER_RESPONSE", content=agents.FIRST, model=agents.MODEL),
        step("PLANNER_RESPONSE", tool_calls=[{"name": "view_file", "args": {"AbsolutePath": os.path.join(work, "notes.md")}}]), step("VIEW_FILE", content="a\nb\nc\n"),
        step("PLANNER_RESPONSE", content=agents.ANSWER)])  # fmt: skip
    agents.lines(log.format(UUID.replace("01", "02", 1)), [asked("Something else altogether.")])


MADE = {"claude": (claude, ["C:\\Users\\me\\.local\\bin\\claude.exe"]), "codex": (codex, ["pwsh.exe", "-NoExit", "-Command", "& 'codex' '--search'"]),
        "agy": (antigravity, ["C:\\bin\\agy.EXE"]), "hermes": (hermes, ["C:\\x\\python.exe", "C:\\x\\hermes"]), "hermes_listed": (hermes_listed, ["python", "hermes", "-p", "work"]),
        **{name: (agents.AGENTS[name][0], [name]) for name in ("opencode", "opencode2", "muse", "pi", "freehand", "cursor", "copilot", "grok", "kimi")}}  # fmt: skip
BY_PROCESS = ("claude", "copilot", "grok", "kimi", "hermes_listed")


@unittest.skipUnless(SHELL and shutil.which("node"), "needs PowerShell and node")
class Windows(unittest.TestCase):
    def test_records_are_found_and_read(self):
        # A name with what each of the programs on the way might take for something else.
        root = os.path.join(os.path.realpath(tempfile.mkdtemp(prefix="quiet-windows-")), "여기 [1] it's")
        self.addCleanup(shutil.rmtree, os.path.dirname(root), True)
        known = []
        for name, (made, argv) in MADE.items():
            home, work = os.path.join(root, name), os.path.join(root, name, "work")
            os.makedirs(os.path.join(home, "AppData", "Local", "Temp"))
            os.makedirs(work)
            # What the terminal runs may only have started the agent.
            outer = subprocess.Popen([sys.executable, "-c", "import subprocess, sys; one = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(600)']); print(one.pid, flush=True); one.wait()"],
                                     stdout=subprocess.PIPE, text=True)  # fmt: skip
            pid = int(outer.stdout.readline())
            self.addCleanup(outer.stdout.close)
            self.addCleanup(outer.wait)
            for one in (outer.pid, pid):
                self.addCleanup(self.end, one)
            known.append({"name": name, "home": home, "cwd": work, "pid": outer.pid, "child": pid, "began": time.time(), "argv": argv})
            self.write(known[-1], False)
        path = os.path.join(root, "agents.json")
        with open(path, "w", encoding="utf-8") as handle:
            json.dump(known, handle)
        node = shutil.which("node")
        env = {**os.environ, "STAGE": path, "POWERSHELL": SHELL, "PYTHON": sys.executable, "MORE": __file__}
        done = subprocess.run([node, "--test", "--test-reporter=spec", os.path.join(HERE, "windows.mjs")], env=env, capture_output=True, timeout=400)
        if os.environ.get("LOUD"):
            print(done.stdout.decode("utf-8", "replace"))
        self.assertEqual(done.returncode, 0, done.stdout.decode("utf-8", "replace")[-8000:] + done.stderr.decode("utf-8", "replace")[-2000:])

    def end(self, pid):
        try:
            os.kill(pid, signal.SIGTERM)
        except OSError:
            pass

    @staticmethod
    def write(one, more):
        MADE[one["name"]][0](one["home"], one["cwd"], one["began"], more, *([one["child"]] if one["name"] in BY_PROCESS else []))


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "more":
        with open(sys.argv[2], encoding="utf-8") as listed:
            for each in json.load(listed):
                Windows.write(each, True)
    else:
        unittest.main()
