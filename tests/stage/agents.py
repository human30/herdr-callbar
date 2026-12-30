#!/usr/bin/env python3
"""The same made-up conversation as every agent would have kept it: agents.py <folder> sets it, and
agents.py <folder> more lets each go on. Each record has the shape that the agent's own program
writes, but nothing in it comes from a real conversation."""

import hashlib
import json
import os
import re
import sqlite3
import subprocess
import sys
import time
import urllib.parse

ASKED = "How many lines does notes.md have?"
THOUGHT = "Counting is enough here."
FIRST = "Let me count them."
RUN = {"command": "wc -l notes.md"}
CAME = "3 notes.md\n"
ANSWER = "It has **3 lines**.\n\n| file | lines |\n|---|---:|\n| notes.md | 3 |"
THANKS, WELCOME = "Thanks, that is all.", "You are welcome."
MODEL = "made-up-1"
PICTURE = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
SECOND = 1000
MADE = 1767225600.0  # Where nothing else says when.


def lines(path, rows, apart=(",", ":")):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "a", encoding="utf-8", newline="\n") as handle:
        handle.writelines(json.dumps(row, ensure_ascii=False, separators=apart) + "\n" for row in rows)


def text(value):
    return {"type": "text", "text": value}


def base(path, made):
    """A database, with its tables when it is new. It keeps its latest rows beside it, as a live one does."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    new = not os.path.exists(path)
    db = sqlite3.connect(path)
    db.execute("pragma journal_mode = wal")
    if new:
        db.executescript(made)
    return db


def opencode(home, work, began, more):
    db = base(f"{home}/.local/share/opencode/opencode.db", """
        create table session (id text primary key, parent_id text, directory text, title text, revert text, time_created integer, time_updated integer);
        create table message (id text primary key, session_id text, time_created integer, time_updated integer, data text);
        create table part (id text primary key, message_id text, session_id text, time_created integer, time_updated integer, data text);""")  # fmt: skip
    at, one = int(began * SECOND) + (90000 if more else 0), "ses_1"

    def message(name, after, role, parts, **data):
        when = at + after
        db.execute("insert into message values (?, ?, ?, ?, ?)", (f"msg_{name}", one, when, when, json.dumps({"role": role, "time": {"created": when, **data.pop("time", {})}, **data})))
        for n, part in enumerate(parts):
            db.execute("insert into part values (?, ?, ?, ?, ?, ?)", (f"prt_{name}{n}", f"msg_{name}", one, when, when, json.dumps(part)))

    done = {"modelID": MODEL, "providerID": "mine", "time": {"completed": at + 9000}, "finish": "stop"}
    if more:
        message("5", 0, "user", [text(THANKS)])
        message("6", 1, "assistant", [text(WELCOME)], **done)
    else:
        db.execute("insert into session values (?, null, ?, 'Lines in the notes', null, ?, ?)", (one, work, at, at))
        db.execute("insert into session values ('ses_0', null, '/elsewhere', 'Something else', null, ?, ?)", (at, at))
        message("1", 0, "user", [text(ASKED)])
        tool = {"type": "tool", "tool": "bash", "callID": "c1", "state": {"status": "completed", "input": RUN, "output": CAME, "metadata": {"exit": 0}}}
        wrote = {"type": "tool", "tool": "write", "callID": "c2", "state": {"status": "completed", "input": {"filePath": f"{work}/count.txt", "content": "3\n"}, "output": "Wrote file."}}
        message("2", 1, "assistant", [{"type": "step-start"}, {"type": "reasoning", "text": THOUGHT}, text(FIRST), tool], **{**done, "finish": "tool-calls"})
        message("3", 2, "assistant", [wrote], **{**done, "finish": "tool-calls"})
        message("4", 3, "assistant", [text(ANSWER)], **done)
    db.execute("update session set time_updated = ?", (at,))
    db.commit()


def opencode2(home, work, began, more):
    db = base(f"{home}/.local/share/opencode/opencode.db", """
        create table session_v2 (id text primary key, parent_id text, directory text, title text, revert text, time_created integer, time_updated integer);
        create table session_message (id text primary key, session_id text, type text, seq integer, time_created integer, time_updated integer, data text);
        create table session_part (message_id text, session_id text, ordinal integer, type text, call_id text, time_created integer, time_updated integer, data text, primary key (message_id, ordinal));""")  # fmt: skip
    at, one = int(began * SECOND) + (90000 if more else 0), "ses_2"

    def message(seq, kind, parts=(), **data):
        when = at + seq
        db.execute("insert into session_message values (?, ?, ?, ?, ?, ?, ?)", (f"msg_{seq}", one, kind, seq, when, when, json.dumps({"time": {"created": when}, **data})))
        for n, part in enumerate(parts):
            db.execute("insert into session_part values (?, ?, ?, ?, ?, ?, ?, ?)", (f"msg_{seq}", one, n, part["type"], part.get("id"), when, when, json.dumps(part)))

    model = {"model": {"id": MODEL, "providerID": "mine"}, "content": []}
    if more:
        message(9, "user", text=THANKS, files=[], agents=[])
        message(10, "assistant", [text(WELCOME)], **model, finish="stop")
        message(11, "idle", outcome="succeeded")
    else:
        db.execute("insert into session_v2 values (?, null, ?, 'Lines in the notes', null, ?, ?)", (one, work, at, at))
        message(1, "user", text=ASKED, files=[], agents=[])
        ran = {"type": "tool", "id": "c1", "name": "shell", "state": {"status": "completed", "input": RUN, "content": [text(CAME)], "metadata": {"exit": 0}}}
        wrote = {"type": "tool", "id": "c2", "name": "write", "state": {"status": "completed", "input": {"path": f"{work}/count.txt", "content": "3\n"}, "content": [text("Created file.")]}}
        message(2, "assistant", [{"type": "reasoning", "text": THOUGHT}, text(FIRST), ran], **model, finish="tool-calls")
        message(3, "assistant", [wrote], **model, finish="tool-calls")
        message(4, "assistant", [text(ANSWER)], **model, finish="stop")
        message(5, "idle", outcome="succeeded")
    db.execute("update session_v2 set time_updated = ?", (at,))
    db.commit()


def muse(home, _work, began, more):
    n = 100 if more else 0

    def row(event):
        nonlocal n
        n += 1
        return {"seq": n, "recorded_at": int((began + n) * 1e6), "payload_type": "runtime.session", "payload": {"kind": "run", "event": event}}

    def calls(*made):
        return row({"kind": "assistant_tool_calls_committed", "tool_calls": [{"call_id": i, "name": name, "args": json.dumps(args)} for i, name, args in made]})

    def came(i, value):
        return row({"kind": "tool_result_batch_committed", "results": [{"tool_call_id": i, "text": value}]})

    turn = [row({"kind": "started", "prompt": THANKS}), row({"kind": "assistant_message_committed", "text": WELCOME}), row({"kind": "terminal", "terminal": "completed"})] if more else [
        {"seq": 0, "payload_type": "runtime.session", "payload": {"kind": "opened"}},
        row({"kind": "started", "prompt": ASKED}), row({"kind": "model_completed", "model": MODEL}), row({"kind": "reasoning_summary_committed", "text": THOUGHT}),
        row({"kind": "assistant_message_committed", "text": FIRST}), calls(("c1", "exec_command", RUN)), came("c1", json.dumps({"output": CAME, "exit_code": 0})),
        calls(("c2", "write_file", {"path": "count.txt", "content": "3\n"})), came("c2", "ok"),
        row({"kind": "assistant_message_committed", "text": ANSWER}), row({"kind": "terminal", "terminal": "completed"})]  # fmt: skip
    lines(f"{home}/.local/share/muse/sessions/2026/01/01/s1/session.jsonl", turn)


def pi(home, work, began, more):
    named = re.sub(r"[/\\:]", "-", work.strip("/"))
    folder = f"{home}/.pi/agent/sessions/--{named}--"
    name = time.strftime("%Y-%m-%dT%H-%M-%S-000Z", time.gmtime(began)) + "_s1.jsonl"
    n, rows = (9, []) if more else (0, [{"type": "session", "version": 3, "id": "s1", "timestamp": "2026-01-01T00:00:00.000Z", "cwd": work}])

    def add(kind, after=None, **data):
        nonlocal n
        n += 1
        rows.append({"type": kind, "id": f"e{n}", "parentId": after or (f"e{n - 1}" if n > 1 else None), "timestamp": f"2026-01-01T00:00:{n:02}.000Z", **data})

    def says(role, content, **data):
        add("message", message={"role": role, "content": content, **data})

    if more:
        says("user", [text(THANKS)])
        says("assistant", [text(WELCOME)], stopReason="stop")
    else:
        add("model_change", provider="mine", modelId=MODEL)
        says("user", [text(ASKED)])
        says("assistant", [text("An answer that was taken back.")], stopReason="stop")
        add("custom", after="e2", customType="of an extension", data={})  # On from the question: another branch.
        says("assistant", [{"type": "thinking", "thinking": THOUGHT}, text(FIRST), {"type": "toolCall", "id": "c1", "name": "bash", "arguments": RUN}], stopReason="toolUse")
        says("toolResult", [text(CAME)], toolCallId="c1", toolName="bash", isError=False)
        says("assistant", [{"type": "toolCall", "id": "c2", "name": "write", "arguments": {"path": f"{work}/count.txt", "content": "3\n"}}], stopReason="toolUse")
        says("toolResult", [text("Successfully wrote")], toolCallId="c2", toolName="write", isError=False)
        says("assistant", [text(ANSWER)], stopReason="stop")
    lines(f"{folder}/{name}", rows)


def freehand(home, work, began, more):
    session = f"{home}/.freehand/sessions/s1"
    at = began + (90 if more else 0)
    rows = [{"kind": "user", "text": THANKS, "images": 0}, {"kind": "assistant", "text": WELCOME}, {"kind": "turn_end"}] if more else [
        {"kind": "user", "text": f"<context>\n<environment>\ncwd: {work}\n</environment>\n</context>\n\n{ASKED}", "images": 0},
        {"kind": "reasoning", "text": THOUGHT}, {"kind": "model_call", "model": MODEL}, {"kind": "assistant", "text": FIRST},
        {"kind": "tool_call", "tool": "bash", "args": json.dumps(RUN)}, {"kind": "tool_result", "tool": "bash", "exit_code": 0, "killed": False, "output": f"{session}/log/outputs/t1.txt"},
        {"kind": "assistant", "text": ANSWER}, {"kind": "turn_end"}]  # fmt: skip
    lines(f"{session}/log/journal.jsonl", [{"ts": at + n, "turn": 1, **row} for n, row in enumerate(rows)], (", ", ": "))
    if not more:
        os.makedirs(f"{session}/log/outputs")
        with open(f"{session}/log/outputs/t1.txt", "w") as handle:
            handle.write(f"$ {RUN['command']}\n{CAME}")
        with open(f"{session}/session.json", "w") as handle:
            json.dump({"id": "s1", "cwd": work, "created": time.strftime("%Y-%m-%dT%H:%M:%S+0000", time.gmtime(began))}, handle, indent=1)


def hermes(home, work, began, more, pid=None, folder=".hermes"):
    """Version 0, and with `pid` version 1: its gateway writes what the program in the terminal shows,
    beside the conversations that Hermes holds elsewhere."""
    db = base(f"{home}/{folder}/state.db", f"""
        create table sessions (id text primary key, source text, {"created_source text," if pid else ""} model text, cwd text, started_at real, ended_at real, end_reason text, parent_session_id text);
        create table messages (id integer primary key autoincrement, session_id text, role text, content text, tool_call_id text, tool_calls text, tool_name text,
          timestamp real, finish_reason text, reasoning text, reasoning_content text, active integer default 1, compacted integer default 0
          {", display_kind text, display_metadata text" if pid else ""});""")  # fmt: skip
    one, at = "s1" if pid else time.strftime("%Y%m%d_%H%M%S_s1", time.localtime(began)), began + (90 if more else 5)
    if pid and not more:
        began -= 86400  # It was taken up again, and summed up since.
        new = "insert into sessions (id, source, created_source, model, cwd, started_at, ended_at, end_reason, parent_session_id) values (?, ?, ?, ?, ?, ?, ?, ?, ?)"
        db.execute(new, ("s0", "local", "tui", MODEL, work, began, began + 50, "compression", None))
        db.execute(new, (one, "local", "tui", MODEL, work, began + 50, None, None, "s0"))
        db.execute(new, ("helper", "subagent", "subagent", MODEL, work, began + 60, None, None, "s0"))
        for n, kind in enumerate(("desktop", "tui")):
            db.execute(new, (f"other{n}", "local", kind, "made-up-2", work, at, None, None, None))
            db.execute("insert into messages (session_id, role, content, timestamp) values (?, 'user', ?, ?)", (f"other{n}", ASKED, at + 80))

    def message(role, content, end=None, why=None, calls=None, call=None, active=1):
        nonlocal at
        at += 1
        made = json.dumps([{"id": i, "type": "function", "function": {"name": name, "arguments": json.dumps(args)}} for i, name, args in calls]) if calls else None
        db.execute("insert into messages (session_id, role, content, tool_call_id, tool_calls, timestamp, finish_reason, reasoning, active) values (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                   (one, role, content, call, made, at, end, why, active))  # fmt: skip

    if more:
        message("user", THANKS)
        message("assistant", WELCOME, "stop")
    else:
        if not pid:
            db.execute("insert into sessions (id, source, model, cwd, started_at) values (?, 'cli', ?, ?, ?)", (one, MODEL, work, at))
        message("user", "A question that was taken back.", active=0)
        message("user", ASKED)
        message("assistant", FIRST, "tool_calls", THOUGHT, [("c1", "terminal", RUN)])
        message("tool", json.dumps({"output": CAME, "exit_code": 0, "error": None}), call="c1")
        message("assistant", "", "tool_calls", None, [("c2", "write_file", {"path": f"{work}/count.txt", "content": "3\n"})])
        message("tool", json.dumps({"bytes_written": 2}), call="c2")
        message("assistant", ANSWER, "stop")
        if pid:  # What Hermes tells the model stands there as if the user had said it.
            for kind, about in (("model_switch", {}), ("internal_notification", {"presentation": "notice"}), ("hidden", None)):
                message("user", f"[{kind}] for the model alone")
                db.execute("update messages set display_kind = ?, display_metadata = ? where id = last_insert_rowid()", (kind, json.dumps(about) if about is not None else None))
    db.commit()


def hermes_tui(home, work, began, more, pid):
    hermes(home, work, began, more, pid)
    if not more:
        with open(f"{home}/open-session.json", "w") as handle:
            json.dump({"session_id": "s0"}, handle)


def hermes_listed(home, work, began, more, pid):
    """The one without --tui, with a profile."""
    hermes(home, work, began, more, pid, ".hermes/profiles/work")
    if not more:
        base(f"{home}/.hermes/state.db", "create table sessions (id text); create table messages (id integer);").close()
        os.makedirs(f"{home}/.hermes/profiles/work/runtime")
        with open(f"{home}/.hermes/profiles/work/runtime/active_sessions.json", "w") as handle:
            json.dump([{"session_id": "other1", "pid": 1, "metadata": {"live_session_id": "other1"}}, {"session_id": "s1", "pid": pid, "metadata": {"live_session_id": "s1"}}], handle, indent=2)


def codex(home, work, began, more):
    """Codex as it is started by its name alone: a server in the background holds the records of all."""
    ident = "0{0}cccccc-cccc-7ccc-8ccc-cccccccccccc"
    path = f"{home}/.codex/sessions/2026/01/01/rollout-2026-01-01T00-00-00-{ident}.jsonl"

    def item(kind, **data):
        return {"type": "response_item", "payload": {"type": kind, **data}}

    def said(role, value):
        return item("message", role=role, content=[{"type": "output_text" if role == "assistant" else "input_text", "text": value}])

    def head(n, when, **data):
        when = time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime(when))
        return {"timestamp": when, "type": "session_meta", "payload": {"id": ident.format(n), "timestamp": when, "cwd": work, "originator": "codex-tui", "source": "vscode", "thread_source": "user", **data, "base_instructions": {"text": "x" * 9000}}}

    if more:
        lines(path.format(1), [said("user", THANKS), said("assistant", WELCOME)])
        return
    patch = "*** Begin Patch\n*** Add File: count.txt\n+3\n*** End Patch"
    lines(path.format(1), [
        head(1, began - 3600), {"type": "turn_context", "payload": {"model": MODEL}}, said("user", ASKED), item("reasoning", summary=[{"type": "summary_text", "text": THOUGHT}]), said("assistant", FIRST),
        item("function_call", name="exec_command", call_id="c1", arguments=json.dumps({"cmd": RUN["command"]})), item("function_call_output", call_id="c1", output=CAME),
        item("custom_tool_call", name="apply_patch", call_id="c2", input=patch), item("custom_tool_call_output", call_id="c2", output="Done!"), said("assistant", ANSWER)])  # fmt: skip
    lines(path.format(2), [head(2, began, cwd="/elsewhere"), said("user", "Something else altogether.")])
    lines(path.format(3), [head(3, began, thread_source="subagent"), said("user", ASKED)])
    held = [open(path.format(n)) for n in (1, 2, 3)]
    server = sleeper("app-server", "--listen", "unix://", pass_fds=[one.fileno() for one in held])
    os.makedirs(f"{home}/.codex/app-server-daemon")
    with open(f"{home}/.codex/app-server-daemon/daemon.pid", "w") as handle:
        json.dump({"pid": server, "processStartTime": "today"}, handle, separators=(",", ":"))
    SERVERS.append(server)


SERVERS = []


def sleeper(*args, extra_env=None, **more):
    """A process that stands for an agent. It is no program of the system, as macOS shows nothing of what those were started with."""
    env = {k: v for k, v in os.environ.items() if k not in ("CODEX_HOME", "HERMES_HOME", "HERMES_TUI_ACTIVE_SESSION_FILE")}
    if extra_env:
        env.update(extra_env)
    return subprocess.Popen([sys.executable, "-c", "import time; time.sleep(600)", *args], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=env, **more).pid


def cursor(home, work, _began, more):
    db = base(f"{home}/.cursor/chats/{hashlib.md5(work.encode()).hexdigest()}/s1/store.db", """
        create table blobs (id text primary key, data blob);
        create table meta (key text primary key, value text);""")  # fmt: skip

    def blob(data):
        data = data if isinstance(data, bytes) else json.dumps(data).encode()
        db.execute("insert or ignore into blobs values (?, ?)", (hashlib.sha256(data).hexdigest(), data))

    def query(value):
        return {"role": "user", "content": [text(f"<timestamp>Thursday, Jan 1, 2026, 9:00 AM (UTC)</timestamp>\n<user_query>\n{value}\n</user_query>")]}

    if more:
        blob(query(THANKS))
        blob({"role": "assistant", "content": [text(WELCOME)]})
    else:
        about = {"agentId": "s1", "latestRootBlobId": "", "name": "Lines", "lastUsedModel": MODEL}
        db.execute("insert into meta values ('0', ?)", (json.dumps(about).encode().hex(),))
        blob({"role": "system", "content": "You are an agent."})
        blob({"role": "user", "content": "<user_info>\nOS: linux\n</user_info>"})
        blob(query(ASKED))
        blob(b"\x0a\x20" + bytes(32))  # What isn't JSON says how they hang together.
        blob({"role": "assistant", "content": [{"type": "reasoning", "text": THOUGHT}, text(FIRST), {"type": "tool-call", "toolCallId": "c1", "toolName": "Shell", "args": RUN}]})
        blob({"role": "tool", "content": [{"type": "tool-result", "toolCallId": "c1", "toolName": "Shell", "result": CAME}]})
        blob({"role": "assistant", "content": [{"type": "tool-call", "toolCallId": "c2", "toolName": "Write", "args": {"path": f"{work}/count.txt", "contents": "3\n"}}]})
        blob({"role": "tool", "content": [{"type": "tool-result", "toolCallId": "c2", "toolName": "Write", "result": "Wrote 1 line"}]})
        blob({"role": "assistant", "content": [text(ANSWER)]})
    db.commit()


def copilot(home, work, began, more, pid):
    session, n = f"{home}/.copilot/session-state/s1", 100 if more else 0

    def row(kind, **data):
        nonlocal n
        n += 1
        return {"type": kind, "id": f"i{n}", "parentId": None, "timestamp": time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime(began + n)), "data": data}

    def did(i, name, args, result):
        return [row("tool.execution_start", toolCallId=i, toolName=name, arguments=args), row("tool.execution_complete", toolCallId=i, success=True, result={"content": result})]

    asks = [{"toolCallId": "c1", "name": "bash", "arguments": RUN}]
    rows = [row("user.message", content=THANKS), row("assistant.message", messageId="m9", content=WELCOME)] if more else [
        row("session.start", sessionId="s1", version=1, producer="copilot-agent", copilotVersion="1.0.0", startTime="", selectedModel=MODEL),
        row("session.binary_asset", assetId="sha256:1", type="image", mimeType="image/png", byteLength=70, data=PICTURE),
        row("user.message", content=ASKED, transformedContent="…", attachments=[{"type": "blob", "assetId": "sha256:1", "mimeType": "image/png"}]),
        row("user.message", content="Something a skill says.", source="skill-pdf"),
        row("assistant.turn_start", turnId="0"), row("assistant.message", messageId="m1", content=FIRST, reasoningText=THOUGHT, toolRequests=asks),
        *did("c1", "bash", RUN, CAME), row("assistant.turn_end", turnId="0"),
        {**row("assistant.message", messageId="x", content="Said by an agent it sent."), "agentId": "helper"},
        *did("c2", "create", {"path": f"{work}/count.txt", "file_text": "3\n"}, "Created file"),
        row("assistant.message", messageId="m2", content=ANSWER, toolRequests=[])]  # fmt: skip
    lines(f"{session}/events.jsonl", rows)
    open(f"{session}/inuse.{pid}.lock", "w").close()


def grok(home, work, began, more, pid):
    n = 100 if more else 0

    def row(update, method="session/update"):
        nonlocal n
        n += 1
        return {"timestamp": int(began + n), "method": method, "params": {"sessionId": "s1", "update": update, "_meta": {"agentTimestampMs": int((began + n) * SECOND)}}}

    def said(kind, value, **about):
        return row({"sessionUpdate": kind, "content": text(value), **({"_meta": about} if about else {})})

    def did(i, name, args, result, **out):
        return [row({"sessionUpdate": "tool_call", "toolCallId": i, "title": name, "rawInput": args, "_meta": {"x.ai/tool": {"name": name}}}),
                row({"sessionUpdate": "tool_call_update", "toolCallId": i, "title": f"Execute {name}", "rawInput": args}),
                row({"sessionUpdate": "tool_call_update", "toolCallId": i, "status": "completed", "content": [{"type": "content", "content": text(result)}], "rawOutput": out})]  # fmt: skip

    over = {"sessionUpdate": "turn_completed", "prompt_id": "p", "stop_reason": "end_turn"}
    rows = [said("user_message_chunk", THANKS, modelId=MODEL, promptIndex=1), said("agent_message_chunk", WELCOME)] if more else [
        said("user_message_chunk", ASKED, modelId=MODEL, promptIndex=0), said("agent_message_chunk", "An answer that was taken back."),
        said("user_message_chunk", "And this too.", modelId=MODEL, promptIndex=1),
        row({"sessionUpdate": "rewind_marker", "target_prompt_index": 0, "created_at": ""}, "_x.ai/session/update"),
        said("user_message_chunk", ASKED, modelId=MODEL, promptIndex=0), said("agent_thought_chunk", THOUGHT[:9]), said("agent_thought_chunk", THOUGHT[9:]),
        said("agent_message_chunk", FIRST[:5]), said("agent_message_chunk", FIRST[5:]), *did("c1", "run_terminal_command", RUN, CAME, exit_code=0),
        *did("c2", "write", {"file_path": f"{work}/count.txt", "content": "3\n"}, "Wrote file"), said("agent_message_chunk", ANSWER)]  # fmt: skip
    lines(f"{home}/.grok/sessions/{urllib.parse.quote(work, safe='')}/s1/updates.jsonl", [*rows, row(over, "_x.ai/session/update")])
    with open(f"{home}/.grok/active_sessions.json", "w") as handle:
        json.dump([{"session_id": "s0", "pid": 1, "cwd": "/elsewhere"}, {"session_id": "s1", "pid": pid, "cwd": work}], handle, indent=2)


def kimi(home, _work, began, more, pid):
    session, n = f"{home}/.kimi-code/sessions/wd_work_1/session_1", 100 if more else 0

    def row(kind, **data):
        nonlocal n
        n += 1
        return {"type": kind, "agentId": "main", **data, "time": int((began + n) * SECOND)}

    def said(value, **origin):
        return row("context.append_message", message={"role": "user", "content": [text(value)], "toolCalls": [], "origin": origin or {"kind": "user"}})

    def step(kind, **data):
        return row("context.append_loop_event", event={"type": kind, **data})

    def did(i, name, args, result):
        return [step("tool.call", toolCallId=i, name=name, args=args), step("tool.result", toolCallId=i, result={"output": result, "isError": False})]

    rows = [said(THANKS), step("content.part", part=text(WELCOME)), row("turn.ended", reason="completed")] if more else [
        said("Something from before."), row("context.clear"),
        said(ASKED), said("<system-reminder>The date</system-reminder>", kind="injection"), row("usage.record", model=f"mine/{MODEL}"),
        step("content.part", part={"type": "think", "think": THOUGHT}), step("content.part", part=text(FIRST)), *did("c1", "Bash", RUN, CAME),
        *did("c2", "Write", {"path": "count.txt", "content": "3\n"}, "Wrote 2 bytes"), step("content.part", part=text(ANSWER)), row("turn.ended", reason="completed")]  # fmt: skip
    lines(f"{session}/agents/main/wire.jsonl", rows)
    os.makedirs(f"{session}/presence", exist_ok=True)
    open(f"{session}/presence/{pid}-1.json", "w").close()


# What tells the agent, what it holds open, and its title where that says something.
AGENTS = {
    "opencode": (opencode, ["opencode"], None, "OC | Lines in the notes"),
    "opencode2": (opencode2, ["opencode2"], None, "OC | Lines in the notes"),
    "muse": (muse, ["muse"], ".local/share/muse/sessions/2026/01/01/s1/.session.lock", ""),
    "pi": (pi, ["pi"], None, ""),
    "freehand": (freehand, ["/x/bin/python3", "/x/bin/freehand"], None, ""),
    "hermes": (hermes, ["/x/bin/python", "/x/bin/hermes"], None, ""),
    "hermes_tui": (hermes_tui, ["/x/bin/python", "/x/bin/hermes", "--tui"], None, ""),
    "hermes_listed": (hermes_listed, ["/x/bin/python", "/x/bin/hermes", "-p", "work"], None, ""),
    "codex": (codex, ["codex"], None, ""),
    "cursor": (cursor, ["cursor-agent"], None, "Ready"),
    "copilot": (copilot, ["copilot"], None, ""),
    "grok": (grok, ["grok"], None, ""),
    "kimi": (kimi, ["kimi-code"], None, ""),
}
BY_PROCESS = ("copilot", "grok", "kimi", "hermes_tui", "hermes_listed")


def main(root, more):
    path = f"{root}/agents.json"
    if more:
        with open(path, encoding="utf-8") as handle:
            for one in json.load(handle):
                made, name = AGENTS[one["name"]][0], one["name"]
                made(one["home"], one["cwd"], one["began"], True, *([one["pid"]] if name in BY_PROCESS else []))
        return
    known = []
    for name, (made, argv, held, title) in AGENTS.items():
        home, work = f"{root}/agents/{name}", f"{root}/agents/{name}/work"
        os.makedirs(work)
        if held:
            os.makedirs(os.path.dirname(f"{home}/{held}"), exist_ok=True)
            open(f"{home}/{held}", "w").close()
        # A sleeping program stands for the agent, and holds open what the agent would.
        with open(f"{home}/{held}" if held else os.devnull) as handle:
            pid = sleeper(stdin=handle, extra_env={"HERMES_TUI_ACTIVE_SESSION_FILE": f"{home}/open-session.json"} if name == "hermes_tui" else None)
        began = time.time()
        made(home, work, began, False, *([pid] if name in BY_PROCESS else []))
        known.append({"name": name, "home": home, "cwd": work, "pid": pid, "began": began, "argv": argv, "title": title})
    known[0]["servers"] = SERVERS
    with open(path, "w", encoding="utf-8") as handle:
        json.dump(known, handle)


if __name__ == "__main__":
    main(os.path.abspath(sys.argv[1]), sys.argv[2:] == ["more"])
