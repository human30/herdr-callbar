#!/usr/bin/env python3
"""Sets a made-up stage: agents, their records and what stands on their screens. Nothing in it comes
from a real conversation. Usage: set.py <folder> [busy|ask|btw] [ko|en]"""

import json
import os
import struct
import subprocess
import sys
import time
import zlib

from english import english

NOW = time.time()
IN_ENGLISH = sys.argv[3:] == ["en"]
KO_TABLE = """| 화면 | 전 | 후 | 줄어든 만큼 | 메모 |
|---|---:|---:|---:|---|
| 상품 목록 | 2.4초 | 0.9초 | 62% | 그림을 보일 때만 불러와요 |
| 장바구니 | 1.8초 | 0.7초 | 61% | `useCart`를 한 번만 불러요 |
| 결제 | 3.1초 | **1.1초** | 65% | 카드 스크립트를 뒤로 미뤘어요 |
| 주문 내역 | 1.2초 | 1.1초 | 8% | 거의 그대로예요 |"""

ANSWER = f"""결제 화면이 **3.1초에서 1.1초로** 빨라졌어요. 느렸던 이유는 카드 스크립트가 화면보다 먼저 내려오고 있어서였어요.

{KO_TABLE}

바꾼 핵심은 이거예요. 버튼에 손이 닿을 때 스크립트를 받기 시작해요.

```ts
export function useCardScript(ready: boolean) {{
  const [card, setCard] = useState<Card | null>(null);

  useEffect(() => {{
    if (!ready || card) return; // 아직 필요 없으면 받지 않아요
    loadScript("https://js.example.com/card.js", {{ async: true }})
      .then(() => setCard(window.Card))
      .catch(report);
  }}, [ready, card]);

  return card;
}}
```

![결제 화면이 뜨는 시간, 최근 7일](docs/load-time.png)

### 확인한 것

- 테스트 48개가 모두 통과했어요
- 느린 3G에서도 버튼이 먼저 눌려요
- 카드 회사가 답하지 않으면 [다시 시도하기](https://example.com)가 떠요

하나만 정해 주세요. 주문 내역은 서버 쪽을 고쳐야 더 빨라지는데, 이번에 같이 할까요?"""


ASIDE = [
    """3G에서 버튼이 처음 눌리기까지 걸린 시간이에요. 고치기 전에는 **8.4초**, 지금은 **2.6초**예요.

스크립트를 기다리지 않게 되면서 그만큼 줄었어요.""",
    """세 번씩 재서 가운데 값을 썼어요.

| 잰 순서 | 전 | 후 |
|---|---:|---:|
| 첫 번째 | 8.4초 | 2.7초 |
| 두 번째 | 8.1초 | 2.6초 |
| 세 번째 | 8.6초 | 2.4초 |""",
]


def chart(path, wide=1240, tall=520):
    """A small line chart as a PNG, made without any package."""
    rows = [bytearray([250, 249, 246] * wide) for _ in range(tall)]

    def dot(x, y, color, size=1):
        for v in range(int(y) - size, int(y) + size + 1):
            for u in range(int(x) - size, int(x) + size + 1):
                if 0 <= u < wide and 0 <= v < tall and (u - x) ** 2 + (v - y) ** 2 <= size * size + 1:
                    rows[v][u * 3 : u * 3 + 3] = bytes(color)

    for n in range(5):
        for x in range(60, wide - 40):
            dot(x, 60 + n * 100, (226, 223, 214), 0)
    for color, values in (((188, 184, 173), [3.1, 3.0, 3.2, 3.1, 3.0, 3.1, 3.1]),
                          ((47, 101, 150), [3.1, 3.0, 2.6, 1.6, 1.2, 1.1, 1.1])):  # fmt: skip
        points = [(90 + n * (wide - 190) / 6, 470 - v * 118) for n, v in enumerate(values)]
        for (a, b), (c, d) in zip(points, points[1:]):
            for step in range(700):
                dot(a + (c - a) * step / 700, b + (d - b) * step / 700, color, 3)
        for x, y in points:
            dot(x, y, color, 9)
            dot(x, y, (250, 249, 246), 4)
    raw = b"".join(b"\0" + bytes(r) for r in rows)
    part = lambda kind, body: struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))  # noqa: E731
    head = struct.pack(">IIBBBBB", wide, tall, 8, 2, 0, 0, 0)
    write(path, b"\x89PNG\r\n\x1a\n" + part(b"IHDR", head) + part(b"IDAT", zlib.compress(raw)) + part(b"IEND", b""))


def write(path, what):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path + ".new", "wb") as handle:
        handle.write(what if isinstance(what, bytes) else (english(what) if IN_ENGLISH else what).encode())
    os.replace(path + ".new", path)


def claude(home, pid, session, entries):
    write(f"{home}/.claude/sessions/{pid}.json", json.dumps({"pid": pid, "sessionId": session}))
    write(f"{home}/.claude/projects/-work/{session}.jsonl", "".join(json.dumps(e, ensure_ascii=False) + "\n" for e in entries))


def user(text, **more):
    return {"type": "user", "message": {"role": "user", "content": text}, **more}


COUNT = [0]


def said(*blocks):
    COUNT[0] += 1
    content = [{"type": "text", "text": b} if isinstance(b, str) else b for b in blocks]
    return {"type": "assistant", "message": {"id": f"m{COUNT[0]}", "role": "assistant", "model": "claude-opus-4-5-20251101", "content": content,
                                             "usage": {"input_tokens": 900, "cache_read_input_tokens": 83000, "output_tokens": 400}}}  # fmt: skip


def tool(ident, name, **given):
    return {"type": "tool_use", "id": ident, "name": name, "input": given}


def result(ident, text, error=False):
    return user([{"type": "tool_result", "tool_use_id": ident, "content": text, "is_error": error}])


def payment(shop):
    before = 'const card = loadScript("https://js.example.com/card.js");\n\nexport function Pay() {\n  return <CardForm card={card} />;\n}\n'
    after = 'export function Pay() {\n  const [near, setNear] = useState(false);\n  const card = useCardScript(near);\n  return <CardForm card={card} onNear={() => setNear(true)} />;\n}\n'
    return [
        user("결제 화면이 너무 늦게 떠. 왜 그런지 찾아서 고쳐 주고, 전후를 표로 보여 줘."),
        said({"type": "thinking", "thinking": "먼저 화면이 뜰 때 무엇을 받는지 본다. 카드 스크립트가 의심스럽다."}, "먼저 무엇이 화면을 붙잡고 있는지 볼게요.",
             tool("a1", "Read", file_path=f"{shop}/src/pages/Pay.tsx"), tool("a2", "Grep", pattern="loadScript", path="src")),
        result("a1", before), result("a2", "src/pages/Pay.tsx:1\nsrc/lib/script.ts:4"),
        said(tool("a3", "Read", file_path=f"{shop}/src/lib/script.ts"), tool("a4", "Bash", command="npm run measure -- --page pay", description="Measure")),
        result("a3", "export function loadScript(src) { … }"), result("a4", "pay  3.1 s\ncart 1.8 s\nlist 2.4 s"),
        said("찾았어요. 카드 회사의 스크립트를 다 받을 때까지 화면이 기다리고 있었어요. 필요할 때 받도록 바꿀게요.",
             tool("a5", "Edit", file_path=f"{shop}/src/pages/Pay.tsx", old_string=before, new_string=after),
             tool("a6", "Write", file_path=f"{shop}/src/lib/useCardScript.ts", content="import { useEffect, useState } from \"react\";\nimport { loadScript } from \"./script\";\n\nexport function useCardScript(ready: boolean) {\n  // …\n}\n"),
             tool("a7", "Bash", command="npm test -- --run")),
        result("a5", "ok"), result("a6", "ok"), result("a7", "✓ 48 tests passed (6.2 s)"),
        said(ANSWER),
        {"type": "system", "subtype": "turn_duration", "durationMs": 192000, "uuid": "d1"},
    ]  # fmt: skip


def busy():
    plan = [{"content": "주문 조회가 느린 곳 찾기", "status": "completed"}, {"content": "색인 더하기", "status": "completed"},
            {"content": "한 번에 20개씩만 읽게 바꾸기", "status": "in_progress"}, {"content": "테스트하고 전후 비교하기", "status": "pending"}]  # fmt: skip
    return [
        user("응, 주문 내역도 같이 해 줘. 데이터베이스는 건드리기 전에 물어봐 줘."),
        said("좋아요. 서버에서 주문을 어떻게 읽는지부터 볼게요.", tool("b1", "Read", file_path="/srv/shop/api/orders.py"), tool("b2", "Bash", command="psql shop -c 'explain analyze select …'")),
        result("b1", "def orders(user): …"), result("b2", "Seq Scan on orders  (cost=0.00..4821.00 rows=212000)"),
        said(tool("b3", "TodoWrite", todos=plan)), result("b3", "ok"),
        said("주문 21만 건을 매번 처음부터 끝까지 읽고 있었어요. 색인을 더하면 바로 찾을 수 있어요.", tool("b4", "Bash", command="python manage.py makemigrations orders")),
        result("b4", "Migrations for 'orders': 0042_orders_user_index.py"),
    ]  # fmt: skip


PERMISSION = """
 Bash command

   python manage.py migrate orders
   Add an index to the orders table

 Do you want to proceed?
 ❯ 1. Yes
   2. Yes, and don't ask again for python manage.py commands
   3. No, and tell Claude what to do differently (esc)
"""


def lines(entries):
    return "".join(json.dumps(e, ensure_ascii=False) + "\n" for e in entries)


def sleeper(*args, **more):
    """A process that stands for an agent, as the record of some is found by what theirs holds open."""
    return subprocess.Popen([sys.executable, "-c", "import time; time.sleep(1200)", *args], start_new_session=True,
                            stdin=more.get("stdin", subprocess.DEVNULL), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).pid  # fmt: skip


def codex(home, ident, entries):
    path = f"{home}/.codex/sessions/2026/12/29/rollout-2026-12-29T10-00-00-{ident}.jsonl"
    write(path, lines(entries))
    with open(path, "rb") as held:
        return sleeper(stdin=held)


def antigravity(home, ident, entries):
    write(f"{home}/.gemini/antigravity-cli/brain/{ident}/.system_generated/logs/transcript_full.jsonl", lines(entries))
    return sleeper("--conversation", ident)


def photos():
    item = lambda kind, **p: {"type": "response_item", "payload": {"type": kind, **p}}  # noqa: E731
    said = lambda text: item("message", role="assistant", content=[{"type": "output_text", "text": text}])  # noqa: E731
    patch = "*** Begin Patch\n*** Update File: scripts/photos.py\n@@\n-SIZE = 2400\n+SIZE = 1200\n+FORMAT = \"webp\"\n*** End Patch"
    return [  # fmt: skip
        {"type": "turn_context", "payload": {"model": "gpt-5-codex", "effort": "medium"}},
        {"type": "event_msg", "payload": {"type": "task_started", "turn_id": "u1"}},
        item("message", role="user", content=[{"type": "input_text", "text": "상품 사진이 너무 무거워. 보기에는 그대로 두고 줄여 줘."}]),
        item("reasoning", summary=[{"type": "summary_text", "text": "사진의 크기와 형식을 먼저 본다."}]),
        item("function_call", name="exec_command", call_id="c1", arguments=json.dumps({"cmd": "du -sh photos && file photos/* | head -3"})),
        item("function_call_output", call_id="c1", output="412M\tphotos"),
        {"timestamp": time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime(NOW - 120)), "type": "event_msg", "payload": {
            "type": "token_count", "info": {"last_token_usage": {"total_tokens": 187000}, "model_context_window": 272000}, "rate_limits": {
                "primary": {"used_percent": 82.0, "window_minutes": 300, "resets_at": int(NOW + 3700)}, "secondary": {"used_percent": 41.0, "window_minutes": 10080, "resets_at": int(NOW + 350000)}, "plan_type": "plus"}}},
        said("사진이 모두 412 MB예요. 화면에서 쓰는 것보다 두 배 크게 저장돼 있어서, 크기를 맞추고 형식을 바꿀게요."),
        item("custom_tool_call", name="apply_patch", call_id="c2", input=patch),
        item("custom_tool_call_output", call_id="c2", output="Done!"),
        item("function_call", name="exec_command", call_id="c3", arguments=json.dumps({"cmd": "python scripts/photos.py --all"})),
    ]


def slides():
    return [
        {"type": "USER_INPUT", "step_index": 0, "content": "<USER_REQUEST>\n발표 자료를 어떤 순서로 보여 주면 좋을까?\n</USER_REQUEST>"},
        {"type": "PLANNER_RESPONSE", "step_index": 1, "model": "gemini-2.5-pro", "input_tokens": 30000, "cache_read_tokens": 22000, "output_tokens": 428, "tool_calls": [{"name": "view_file", "args": {"AbsolutePath": "/work/notes/slides.md"}}]},
        {"type": "GENERIC", "step_index": 2, "content": "# 발표\n1. 소개\n2. 숫자\n3. 시연", "status": "DONE"},
        {"type": "PLANNER_RESPONSE", "step_index": 3, "content": "시연을 앞으로 옮기는 게 좋아요.\n\n1. **시연**: 무엇이 달라졌는지 먼저 보여 줘요\n2. **숫자**: 왜 중요한지 알려 줘요\n3. **다음 일**: 부탁할 것을 하나만 말해요"},
    ]


def terminal(address, program, status, title, cwd, pid, ago, **more):
    space, tab = more.pop("space"), more.pop("tab")
    return {"address": address, "argv": [program], "name": None, "parent": None, "state": "live", "cols": 100, "rows": 40, "pid": pid, "keep": True,
            "labels": {"herdr.space": space, "herdr.tab": f"{space}-{tab}"}, "title": title, "status_ms": int((NOW - ago) * 1000),
            "status": {"state": status, "app": more.pop("app", None), **more} if status else None,
            "foreground": {"pid": pid, "name": program, "argv": [program], "cwd": cwd}}  # fmt: skip


def installed(home, names):
    """Programs for the list of agents that can be started. All that some of them do is to tell of a plan."""
    os.makedirs(f"{home}/bin", exist_ok=True)
    tells = os.path.join(os.path.dirname(os.path.abspath(__file__)), "tells.py")
    for name in names:
        write(f"{home}/bin/{name}", "#!/bin/sh\n" + (f"exec '{sys.executable}' '{tells}' {name} \"$@\"\n" if name in ("claude", "codex", "agy", "muse") else ""))
        os.chmod(f"{home}/bin/{name}", 0o755)
    for name in (".profile", ".bashrc", ".zshrc"):
        write(f"{home}/{name}", f'PATH="{home}/bin:$PATH"\n')


def stage(root, scene):
    home, vps = f"{root}/home", f"{root}/machines/vps"
    shop, notes = f"{home}/work/shop", f"{home}/work/notes"
    for folder in (shop, notes, f"{vps}/srv"):
        os.makedirs(folder, exist_ok=True)
    chart(f"{shop}/docs/load-time.png")
    installed(home, ["claude", "codex", "agy", "opencode", "hermes", "muse"])
    installed(vps, ["claude", "opencode"])
    installed(f"{root}/machines/lab", ["codex", "pi"])
    claude(home, 90001, "11111111-1111-4111-8111-111111111111", payment(shop))
    working = busy()
    if scene == "busy":
        working.append(said("이제 한 번에 20개씩만 읽도록 바꾸고 테스트를 돌려 볼게요.", tool("b9", "Bash", command="pytest tests/orders -q")))
    claude(vps, 90004, "44444444-4444-4444-8444-444444444444", working)
    claude(home, 90002, "22222222-2222-4222-8222-222222222222", [user("지난주 회의록을 세 줄로 줄여 줘."), said("1. 출시는 1월 둘째 주예요.\n2. 결제 화면은 이번 주에 끝내요.\n3. 번역은 밖에 맡겨요.")])

    painter = codex(home, "33333333-3333-4333-8333-333333333333", photos())
    speaker = antigravity(home, "66666666-6666-4666-8666-666666666666", slides())

    def doc(spaces):
        def tabs(space, machine):
            mine = [t for t in agents if t["labels"]["herdr.space"] == space and t["address"].startswith("vps/") == machine]
            return [{"id": t["labels"]["herdr.tab"], "name": "", "root": {"id": f"p{t['address'][-1]}", "type": "row", "children": [
                {"id": f"pane{t['address'][-1]}", "type": "block", "content": {"terminal": t["address"].split("/")[-1]}}]}} for t in mine]

        return {"spaces": [{"id": i, "name": n, "folder": f, "tabs": tabs(i, f.startswith("/srv"))} for i, n, f in spaces]}

    vps_status = {"busy": "working"}.get(scene, "blocked")
    agents = [
        terminal("t1", "claude", "idle", "✳ 결제 화면 빠르게 하기", shop, 90001, 240, space="shop", tab="a", app="claude-code"),
        terminal("t3", "codex", "working", "상품 사진 줄이기", shop, painter, 74, space="shop", tab="b", app="codex"),
        terminal("t5", "zsh", None, "~/work/shop", shop, 90005, 0, space="shop", tab="c"),
        terminal("t2", "claude", "done", "✳ 회의록 세 줄 요약", notes, 90002, 900, space="notes", tab="a", app="claude-code"),
        terminal("t6", "agy", "idle", "발표 자료 순서 잡기", notes, speaker, 9000, space="notes", tab="b", app="antigravity"),
        terminal("vps/t4", "claude", vps_status, "✳ 주문 내역 빠르게 하기", "/srv/shop", 90004, 132, space="orders", tab="a", app="claude-code", kind="permission"),
    ]  # fmt: skip
    docs = {"": doc([("shop", "쇼핑몰", shop), ("notes", "메모", notes)]), "vps": doc([("orders", "주문 서버", "/srv/shop")])}
    if scene == "btw":  # Something was asked beside the first one. It stands in no tab.
        asked = [user("[btw aside0]\nThis is a side question.\n[/btw aside0]\n\n느린 3G에서는 얼마나 빨라졌어?"), said(ASIDE[0]), user("그건 어떻게 쟀어?"), said(ASIDE[1])]
        claude(home, 90007, "77777777-7777-4777-8777-777777777777", payment(shop) + asked)
        agents.append({**terminal("t7", "claude", "done", "", shop, 90007, 20, space="", tab="", app="claude-code"), "labels": {"quiet.beside": "t1", "quiet.mark": "aside0"}})
    world = {
        "terminals": agents,
        "screens": {"vps/t4": PERMISSION if vps_status == "blocked" else ""},
        "answers": ASIDE,  # Of one that is asked beside another.
        "machines": [{"name": "lab", "state": "connected"}, {"name": "studio", "state": "unreachable"}],
        "docs": docs,
    }  # fmt: skip
    write(f"{root}/world.json", json.dumps(world, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    stage(os.path.abspath(sys.argv[1]), sys.argv[2] if len(sys.argv) > 2 else "ask")
