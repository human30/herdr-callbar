"""Decides what the user's own words mean for a running agent, in Korean and English.

Only plain cases are decided here. Whatever is not plain is asked again or typed to the agent as
it was said, because a wrong yes can't be taken back.
"""

from __future__ import annotations

import re
from typing import Optional

from .ears import bare
from .screen import Question

_WORD = re.compile(r"[^\s.,!?…~]+")


def _set(text: str) -> frozenset[str]:
    return frozenset(text.split())


# Every word of an answer must be known, so "yes, but not on main" is never taken for a yes.
_YES = _set(
    "네 넵 넹 예 응 웅 그래 그래요 좋아 좋아요 오케이 ok okay 허락 허락해 허락해줘 허락해요 허락할게 허락할게요 "
    "허락합니다 허용 허용해 허용해줘 허용할게 승인 승인해 승인해줘 승인할게 승인합니다 진행 진행해 진행해줘 진행해요 "
    "진행하세요 실행해 실행해줘 해 해줘 해요 하세요 해도 돼 돼요 괜찮아 괜찮아요 yes yeah yep yup sure allow approve "
    "approved proceed go ahead do it fine"
)
_NO = _set(
    "아니 아니요 아니오 아뇨 노 안돼 안돼요 안 하지 말고 마 마요 마세요 말아 말아줘 하지마 하지마요 하지마세요 거절 거절해 "
    "거절해줘 거절할게 거부 거부해 거부할게 취소 취소해 취소해줘 no nope deny reject decline don't dont never cancel"
)
_FILL = _set(
    "음 아 어 엄 줘 주세요 줄게 줄게요 드릴게요 그럼 그냥 이번 이번만 한번 한번만 한 번만 그거 이거 그건 이건 please just this that once the to um uh oh then"
)
_ALWAYS = _set("항상 계속 앞으로 앞으로도 매번 always")
_NUMBERS = {
    "1": "1 일 첫 하나 one first",
    "2": "2 이 두 둘 two second",
    "3": "3 삼 세 셋 three third",
    "4": "4 사 네 넷 four fourth",
    "5": "5 오 다섯 five fifth",
}
_NUMBER = re.compile(
    r"^(?:(?:네|응|음|그럼|yes|ok)[\s,.]+)?(?:(?:number|option|the)\s+)*"
    r"(\d|일|이|삼|사|오|첫|두|세|네|다섯|하나|둘|셋|넷|one|two|three|four|five|first|second|third|fourth|fifth)"
    r"\s?(?:번째|번|째|option|one)?(?:\s?(?:거|것|걸|꺼))?(?:으?로|를|을)?"
    r"(?:\s?(?:해|해줘|해 줘|할게|할게요|선택|선택해|선택해줘|선택해 줘|골라줘|골라 줘|please|요))?[\s.,!?…]*$",
    re.I,
)

_STOP = re.compile(
    r"^(?:(?:야|잠깐|잠깐만|아니|음|그거|이거|지금 하는 거|작업|일|now|please|hey|ok|okay)[\s,.!]+)*"
    r"(?:멈춰(?:\s?줘|요)?|멈추세요|그만(?:해|해줘|해요|하세요)?|중지(?:해|해줘|해요|하세요)?|중단(?:해|해줘|해요|하세요)?|"
    r"취소(?:해|해줘|해요|하세요)?|스톱|stop(?: it| that)?|cancel(?: it| that)?|abort)"
    r"(?:[\s.,!?…]+|$)",
    re.I,
)
_HANG_UP = re.compile(
    r"^(?:(?:이제|그럼|네|응|ok|okay)[\s,.!]+)*"
    r"(?:(?:전화|통화)(?:를|을|는)?\s?(?:끊어|끊을게|끊자|끊어줘|끝|끝내|끝내자|끝낼게|종료|종료해)(?:요|줘)?|"
    r"끊어|끊을게(?:요)?|hang up|end (?:the )?call|good ?bye)[\s.,!?…]*$",
    re.I,
)
_ALLOW = re.compile(r"^(?:yes|allow|approve|proceed|run|네|예|허용|허락|승인|실행)", re.I)
_FOREVER = re.compile(r"always|don.t ask|session|every|all future|항상|다시 묻지|앞으로|세션", re.I)
_DENY = re.compile(r"^(?:no|deny|reject|cancel|don.t|아니|거절|거부|취소)", re.I)

# How people say an agent's name. The key is the one in Herdr's program table.
_SPOKEN = {
    "claude": "클로드 클로드코드 claude claudecode",
    "codex": "코덱스 codex",
    "antigravity": "안티그래비티 안티그라비티 antigravity agy",
    "gemini": "제미나이 제미니 gemini",
    "muse": "뮤즈 뮤즈코드 muse",
    "opencode": "오픈코드 opencode",
    "cursor": "커서 cursor",
    "copilot": "코파일럿 copilot",
    "grok": "그록 grok",
    "hermes": "헤르메스 hermes",
    "pi": "파이 pi",
    "amp": "앰프 amp",
    "goose": "구스 goose",
    "kimi": "키미 kimi",
    "qoder": "코더 qoder",
}


def wants_hang_up(words: str) -> bool:
    return bool(_HANG_UP.match(words.strip()))


def split_stop(words: str) -> Optional[str]:
    """None when ``words`` don't begin with a stop, else what was asked after it, often nothing."""
    words = words.strip()
    found = _STOP.match(words)
    if not found:
        return None
    rest = words[found.end():].strip(" ,.!?…")
    if not rest:
        return ""
    # "취소 버튼을 고쳐줘" begins with the word, but doesn't stop anything.
    return rest if re.search(r"[.,!?…]\s*$", found.group(0)) else None


def _number(words: str) -> str:
    found = _NUMBER.match(words.strip())
    said = found.group(1).casefold() if found else ""
    # "네" is a yes and "이번" is "this time" as often as a number: both need their full form.
    # "이거" is "this one", not "two".
    if said == "네" and "번째" not in words or bare(words) == "이번":
        return ""
    if said in ("일", "이", "삼", "사", "오") and "번" not in words:
        return ""
    return next((digit for digit, names in _NUMBERS.items() if said in names.split()), "")


def answer(words: str, question: Question) -> tuple[str, str]:
    """("press", key), ("no", key or "") or ("unclear", ""). A no may carry more in ``words``."""
    said = [w.casefold() for w in _WORD.findall(words)]
    if not said:
        return "unclear", ""
    options = question.options
    if options:
        digit = _number(words)
        if digit in options:
            return "press", digit
        wanted = bare(words)
        same = [k for k, v in options.items() if len(wanted) > 2 and wanted == bare(v)]
        if len(same) == 1:
            return "press", same[0]
    always = any(w in _ALWAYS for w in said)
    known = [w for w in said if w not in _FILL and w not in _ALWAYS]
    if known and all(w in _YES for w in known):
        if question.yes_no:
            return ("unclear", "") if always else ("press", "y")
        yes = [k for k, v in options.items() if _ALLOW.match(v)]
        once = [k for k in yes if not _FOREVER.search(options[k])]
        lasting = [k for k in yes if _FOREVER.search(options[k])]
        chosen = lasting if always else once
        return ("press", chosen[0]) if len(chosen) == 1 else ("unclear", "")
    first = known[0] if known else ""
    if first in _NO and (len(known) == 1 or all(w in _NO or w in ("do", "it") for w in known)
                           or _has_break(words)):
        if question.yes_no:
            return "no", "n"
        no = [k for k, v in options.items() if _DENY.match(v)]
        return "no", no[0] if len(no) == 1 else ""
    return "unclear", ""


def needs_meaning(words: str) -> bool:
    """"Yes" or "do that" says nothing to an agent that didn't hear what the voice had said."""
    said = [w.casefold() for w in _WORD.findall(words)]
    return len(bare(words)) <= 3 or all(w in _YES or w in _NO or w in _FILL for w in said)


def _has_break(words: str) -> bool:
    """"아니, 대신 브랜치를 만들어" says no first and then something new."""
    return bool(re.match(r"^\s*\S+(?:\s\S+)?\s*[.,!?…]", words))


def after_no(words: str) -> str:
    """What the user wants instead, once the no itself is taken off."""
    left = re.split(r"[.,!?…]\s*", words, maxsplit=1)
    if len(left) < 2:
        return ""
    rest = left[1].strip()
    known = [w.casefold() for w in _WORD.findall(rest)]
    return "" if all(w in _NO or w in _FILL for w in known) else rest


def named_agent(words: str, agents: list[dict]) -> list[str]:
    """Addresses of the agents that ``words`` speak to by name, as in "코덱스한테 …"."""
    text = words.casefold()
    found = []
    for agent in agents:
        key = str(agent.get("key") or "")
        names = _SPOKEN.get(key, key).split() + [
            str(agent.get(k) or "").casefold() for k in ("pane_name", "space", "machine")
        ]
        for name in names:
            if len(name) < 2:
                continue
            tail = r"(?:\s?코드)?\s?(?:한테|에게|쪽에|에서 돌고 있는)|(?:야|아)?[,!]"
            to = rf"(?:^|\s){re.escape(name)}(?:{tail})|\b(?:tell|ask)\s+{re.escape(name)}\b"
            if re.search(to, text):
                found.append((agent, name))
                break
    if len(found) > 1:
        # "vps의 클로드한테": the machine or the space can settle which one is meant.
        exact = [a for a, _ in found
                 if any(len(str(a.get(k) or "")) > 1 and str(a[k]).casefold() in text
                        for k in ("space", "machine", "pane_name"))]  # fmt: skip
        if len(exact) == 1:
            return [exact[0]["address"]]
    return [a["address"] for a, _ in found]
