"""One spoken conversation with the agents in Herdr.

All decisions happen on one thread, in the order in which things are heard, so nothing here needs
a lock. Whatever takes time (hc, the engine) runs beside it and posts back what it found.
"""

from __future__ import annotations

import queue
import threading
import time
from dataclasses import dataclass, field
from typing import Any, Callable, Optional

from . import Problem, intent, strings
from .ears import Ears, bare
from .engines import Answer, Brief
from .herdr import Herdr, Refused
from .screen import Question, answer_to, question_on

SETTLE_S = 1.4  # Quiet after the last word before a request counts as finished.
HOLD_MAX_S = 8.0  # A request goes out after this long, even if the user talks on.
FLOOR_S = 0.8  # The voice gets news only when the user has been quiet this long.
WORDS_WAIT_S = 2.5  # A request with no words of the user yet waits for them this long.
REPEAT_S = 10.0
TAIL_S = 4.0  # Words that a final transcript adds within this time still belong to the request.
NOTE_EVERY_S = 45.0
CHECK_PLAN_S = 60.0
START_S = 90.0  # Long enough for the browser's microphone question.
REJOINS = 3
_BACKCHANNEL = {bare(w) for w in "네 넵 예 응 웅 음 어 아 그래 좋아 ok okay yes yeah mhm".split()}


@dataclass
class Job:
    """What an agent is doing for the user. It ends when the agent reports that it stopped."""

    address: str
    asked: str = ""
    typed: str = ""  # The same with the note to the agent, as it stands on the screen.
    state: str = "sending"  # sending, working, blocked
    since: float = field(default_factory=time.monotonic)
    turn: int = 0  # The agent's turn when the message went in.
    question: Optional[Question] = None
    told: float = 0.0  # When the voice was given the question; 0 before that.
    heard_out: bool = False  # The voice has finished a line since then.
    unsent: str = ""  # A request that waits until the question is answered.
    noted: float = 0.0
    watch: int = 0  # A new watcher makes the old one stop.


class Lane(threading.Thread):
    """Everything typed into one agent goes through its lane, one thing after another."""

    def __init__(self) -> None:
        super().__init__(daemon=True)
        self.jobs: queue.Queue[Optional[Callable[[], None]]] = queue.Queue()
        self.start()

    def run(self) -> None:
        while (job := self.jobs.get()) is not None:
            job()


class Call:
    def __init__(self, engine: Any, herdr: Herdr, config: dict[str, Any], page: Any):
        """``page`` is the browser side: ``call()``, ``hang_up()``, ``mute(on)``, ``frames(list)``
        and ``show(address)`` for a page that isn't Callbar's own."""
        self.engine, self.herdr, self.config, self.page = engine, herdr, config, page
        page.on_why = self._touch
        self.language = strings.pick_language(str(config.get("language") or ""))
        self.words = strings.words_for(self.language)
        self.changed = threading.Condition()
        self.version = 0
        self.status = "idle"  # idle, signing_in, starting, talking, rejoining, ended
        self.code = self.detail = ""
        self.left: Optional[int] = None
        self.muted = False
        self.agents: list[dict[str, Any]] = []
        self.target = ""
        self.moved = False  # The user named another agent, and the bar doesn't know it yet.
        self.need_click = False
        self.lines: list[dict[str, Any]] = []
        self.jobs: dict[str, Job] = {}
        self._number = 0  # Which call this is. What was begun for another one is not for this one.
        self._asking = ""  # The agent whose question the user is answering now.
        self._settling: set[str] = set()  # Agents that an answer or a stop is on its way to.
        self._ears = Ears()
        self._wanted: list[str] = []  # Requests in the voice's words, held until the user is done.
        self._held_at = 0.0
        self._sent_at, self._sent_to = -1e9, ""
        self._took_at = -1e9  # When the user's words were last acted on.
        self._news: list[tuple[float, str, str, Optional[Job]]] = []
        self._briefed: set[str] = set()
        self._voice_at = -1e9
        self._voice_began = -1e9
        self._started = self._asked_start = 0.0
        self._rejoins: list[float] = []
        self._plan_at = 0.0
        self._lanes: dict[str, Lane] = {}
        self._inbox: queue.Queue[tuple[Callable[..., None], tuple[Any, ...]]] = queue.Queue()
        threading.Thread(target=self._run, daemon=True).start()

    # -- the one thread --

    def post(self, action: Callable[..., None], *values: Any) -> None:
        self._inbox.put((action, values))

    def _run(self) -> None:
        while True:
            try:
                action, values = self._inbox.get(timeout=0.15)
            except queue.Empty:
                pass
            else:
                action(*values)
            self._tick()

    def _touch(self) -> None:
        with self.changed:
            self.version += 1
            self.changed.notify_all()

    @property
    def live(self) -> bool:
        return self.status in ("talking", "rejoining")

    def _tick(self) -> None:
        now = time.monotonic()
        if self.status in ("starting", "rejoining") and now - self._asked_start > START_S:
            nobody = "mic_unanswered" if self.page.in_app else "no_page"
            self._end(nobody if self.status == "starting" else "dropped")
        if self.status != "talking":
            return
        if self._asking:
            self._try_answer()
        if not self._asking and not self._settling:
            self._next_question()
        if self._wanted and (self._ears.quiet_for() >= SETTLE_S
                             or now - self._held_at >= HOLD_MAX_S):  # fmt: skip
            self._dispatch()
        self._tell_news(now)
        self._note(now)
        self._limits(now)

    def _limits(self, now: float) -> None:
        quiet = now - max(self._ears.last, self._voice_at, self._started)
        idle = float(self.config.get("idle_minutes") or 5) * 60
        if quiet > (idle * 4 if self.jobs else idle):
            self._end("silent")
        elif now - self._started > float(self.config.get("max_minutes") or 60) * 60:
            self._end("long")
        elif now - self._plan_at > CHECK_PLAN_S:
            self._plan_at = now
            self._check(self._plan)

    def _check(self, then: Callable[..., None]) -> None:
        """Ask the engine beside the call, which may take long, and go on with ``then``."""
        number = self._number

        def check() -> None:
            try:
                plan = self.engine.check()
            except Problem as problem:
                self.post(then, number, None, problem)
            else:
                self.post(then, number, plan, None)

        threading.Thread(target=check, daemon=True).start()

    def _plan(self, number: int, plan: Optional[dict[str, Any]], problem: Optional[Problem]) -> None:
        if number != self._number:
            return
        if plan:
            self.left = plan.get("left")
            self._touch()
        elif problem and problem.code in ("spent", "sign_in", "signed_out", "paid_sign_in") and self.live:
            self._end(problem.code, problem.detail)

    # -- starting and ending --

    def start(self) -> None:
        self.post(self._start)

    def _start(self) -> None:
        if self.status in ("signing_in", "starting", "talking", "rejoining"):
            return
        self.code = self.detail = ""
        self.lines, self.jobs, self._news, self._wanted = [], {}, [], []
        self._ears, self._briefed, self._asking, self._settling = Ears(), set(), "", set()
        self._rejoins, self.muted = [], False
        self.moved = self.need_click = False
        if not self.target:
            self._end("no_target")
            return
        self._number += 1
        self.status, self._asked_start = "starting", time.monotonic()
        self._touch()
        self._check(self._checked)

    def _checked(self, number: int, plan: Optional[dict[str, Any]], problem: Optional[Problem]) -> None:
        if number != self._number or self.status != "starting":
            return  # The user hung up in the meantime, and may have called again.
        if problem:
            self._end(problem.code, problem.detail)
            return
        self._plan(number, plan, None)
        self.page.call()

    def offer(self, sdp: str) -> Answer:
        """The page is ready to talk. Runs on the page's own thread and waits for the engine."""
        if self.status not in ("starting", "rejoining"):
            raise Problem("page_gone")
        number, again = self._number, self.status == "rejoining"
        order = strings.INSTRUCTIONS.format(language=self.words["language"])
        if self.config.get("instructions"):
            order += f"\nThe user's own wishes: {self.config['instructions']}\n"
        history = self._history() if again else []
        brief = Brief(order + (strings.REJOINED if again else ""), history)
        try:
            answer: Answer = self.engine.connect(
                sdp, brief, lambda kind, *values: self.post(self._event_of, number, kind, *values)
            )
        except Problem as problem:
            self.post(self._not_connected, number, problem)
            raise
        self.post(self._connected, number, again)
        return answer

    def _history(self) -> list[tuple[str, str]]:
        found, room = [], 6000
        for line in reversed(self.lines[-16:]):
            room -= len(line["text"])
            if room < 0:
                break
            found.append((line["role"], line["text"]))
        return [pair for pair in reversed(found) if pair[1].strip()]

    def _not_connected(self, number: int, problem: Problem) -> None:
        if number == self._number:
            self._end(problem.code, problem.detail)

    def _connected(self, number: int, again: bool) -> None:
        if number != self._number and (self.live or self.status == "starting"):
            return  # A newer call is on, and the line of an older one ends when it gets its own.
        if self.status not in ("starting", "rejoining"):
            self._quietly(self.engine.hang_up)  # It was cancelled in the meantime.
            self.page.hang_up()
            return
        now = time.monotonic()
        self.status, self._plan_at = "talking", now
        if not again:
            self._started = now
        self._ears.last = max(self._ears.last, now - SETTLE_S)
        for job in self.jobs.values():
            job.noted = 0.0
        self._point_out()
        self._touch()

    @staticmethod
    def _quietly(action: Callable[[], None]) -> None:
        threading.Thread(target=action, daemon=True).start()

    # -- signing in to the engine --

    def sign_in(self) -> None:
        self.post(self._sign_in)

    def _sign_in(self) -> None:
        if self.status not in ("idle", "ended"):
            return
        self._number += 1
        number = self._number
        self.status, self.code, self.detail = "signing_in", "", ""
        self._touch()
        try:
            address = self.engine.sign_in(
                self.words, lambda problem: self.post(self._signed_in, number, problem)
            )
        except Problem as problem:
            self._end(problem.code, problem.detail)
        else:
            self.page.show(address)

    def _signed_in(self, number: int, problem: Optional[Problem]) -> None:
        if number == self._number and self.status == "signing_in":
            # A call doesn't start by itself: the user is at the browser and not expecting to be heard.
            self._end(*((problem.code, problem.detail) if problem else ("signed_in",)))

    def stop(self) -> None:
        self.post(self._stop)

    def _stop(self) -> None:
        if self.status == "signing_in":
            self._quietly(self.engine.stop_sign_in)
        self._end("")

    def _end(self, code: str, detail: str = "") -> None:
        if self.status in ("idle", "ended") and not code:
            return
        self._number += 1
        self.status, self.code, self.detail = "ended", code, detail
        self.jobs, self._news, self._wanted, self._asking = {}, [], [], ""
        self._settling = set()
        for lane in self._lanes.values():
            lane.jobs.put(None)
        self._lanes = {}
        self.page.hang_up()
        self._quietly(self.engine.hang_up)
        self._touch()

    def mute(self) -> None:
        """Off, or on again. The bar may be a moment behind, so it doesn't say which."""

        def change() -> None:
            self.muted = not self.muted
            self.page.mute(self.muted)
            self._touch()

        self.post(change)

    def page_silent(self, on: bool) -> None:
        """The browser won't play sound until somebody clicks on its page."""

        def change() -> None:
            self.need_click = on
            self._touch()

        self.post(change)

    def page_lost(self) -> None:
        code = "app_gone" if self.page.in_app else "page_gone"
        self.post(lambda: self._end(code) if self.live else None)

    def mic_refused(self) -> None:
        code = "no_mic_app" if self.page.in_app else "no_mic"
        self.post(lambda: self._end(code) if self.status != "ended" else None)

    # -- what the engine tells us --

    def _event_of(self, number: int, kind: str, *values: Any) -> None:
        if number == self._number:
            self._event(kind, *values)

    def _event(self, kind: str, *values: Any) -> None:
        if not self.live:
            return
        if kind == "heard":
            self._heard(*values)
        elif kind == "wants":
            if not self._wanted:
                self._held_at = time.monotonic()
            self._wanted.append(values[0])
        elif kind == "over":
            self._over(*values)

    def page_broken(self) -> None:
        """The page's line to the engine broke. While one is dialled anew that is known already."""
        self.post(lambda: self._event("over", "dropped", "webrtc") if self.status == "talking" else None)

    def _heard(self, role: str, text: str, whole: bool) -> None:
        now = time.monotonic()
        if role == "user":
            late = self._ears.hear(text, whole)
            if late and not self._wanted and now - self._sent_at < TAIL_S:
                # The request went out before its last words were written.
                self._deliver(self._sent_to, self._ears.take())
        else:
            if now - self._voice_at > 1.5 or not self.lines or self.lines[-1]["whole"]:
                self._voice_began = now
            self._voice_at = now
            job = self.jobs.get(self._asking)
            if whole and job and job.told and self._voice_began >= job.told:
                job.heard_out = True
        self._write(role, text, whole)

    def _write(self, role: str, text: str, whole: bool) -> None:
        line = next((x for x in reversed(self.lines) if x["role"] == role), None)
        last = self.lines[-1] if self.lines else None
        # A final text can come after the other side began; partial text never does.
        if line is None or line["whole"] or (not whole and line is not last):
            if not text.strip():
                return
            line = {"role": role, "text": "", "whole": False}
            self.lines.append(line)
            del self.lines[:-60]
        line["text"] = text if whole and text.strip() else line["text"] + text * (not whole)
        line["whole"] = whole
        self._touch()

    def _over(self, code: str, detail: str) -> None:
        now = time.monotonic()
        self._rejoins = [at for at in self._rejoins if now - at < 180]
        if code != "dropped" or len(self._rejoins) >= REJOINS:
            self._end(code, detail)
            return
        self._rejoins.append(now)
        self.status, self._asked_start = "rejoining", now
        self._touch()
        self.page.call()

    # -- requests --

    def set_agents(self, agents: list[dict[str, Any]], target: str) -> None:
        def change() -> None:
            self.agents = agents
            if self.moved and target != self.target and any(
                a.get("address") == self.target for a in agents
            ):
                return  # Sent before the bar heard of the move.
            self.moved = False
            if target != self.target:
                self.target = target
                self._point_out()
            self._touch()

        self.post(change)

    def name(self, address: str) -> str:
        agent = next((a for a in self.agents if a.get("address") == address), None)
        if not agent:
            return address
        name = str(agent.get("pane_name") or agent.get("name") or address)
        place = [str(agent[k]) for k in ("space", "machine") if agent.get(k)]
        return f"{name} ({', '.join(place)})" if place else name

    def _point_out(self) -> None:
        if not self.target:
            return
        self._quiet_note(f"[STATUS] Requests go to {self.name(self.target)} now.")
        agent = next((a for a in self.agents if a.get("address") == self.target), {})
        if self.status == "talking" and agent.get("status") == "blocked":
            if self.target not in self.jobs:  # It waited before anybody asked it something here.
                job = self.jobs[self.target] = Job(self.target, state="blocked")
                self._follow(job)

    def _dispatch(self) -> None:
        now = time.monotonic()
        words = self._ears.waiting()
        if not bare(words) and now - self._held_at < WORDS_WAIT_S:
            return  # The voice was quicker than the transcript.
        wanted = " ".join(w for w in self._wanted if w)
        self._wanted = []
        if not bare(words) and (not bare(wanted) or now - self._took_at < REPEAT_S):
            return  # The voice handed over once more what has gone out already.
        self._ears.take()
        self._took_at = now
        if intent.wants_hang_up(words):
            self._end("")
            return
        named = intent.named_agent(words, self.agents)
        if len(named) > 1:
            self._hear("say", self.words["which_agent"].format(
                ", ".join(self.name(a) for a in named)))  # fmt: skip
            return
        if named and named[0] != self.target:
            self.target, self.moved = named[0], True
            self._point_out()
        job = self.jobs.get(self.target)
        after = intent.split_stop(words)
        if after is not None:
            self._halt(self.target, after)
            return
        text = words
        if bare(wanted) and intent.needs_meaning(words):
            text = f"{words} ({wanted})" if bare(words) else wanted
        if job and job.state == "blocked":
            if len(bare(words)) >= 8 or not job.heard_out:
                job.unsent = f"{job.unsent} {text}".strip()
            if job.heard_out:
                self._ask_again(job)
            return
        self._deliver(self.target, text)

    def _lane(self, address: str, action: Callable[[], None]) -> None:
        if address not in self._lanes:
            self._lanes[address] = Lane()
        self._lanes[address].jobs.put(action)

    def _deliver(self, address: str, text: str) -> None:
        if not bare(text) or not address:
            return
        self._sent_at, self._sent_to = time.monotonic(), address
        job = self.jobs.get(address)
        if job is None:
            job = self.jobs[address] = Job(address)
        job.asked, job.since = text, time.monotonic()
        if job.state != "blocked":
            job.state = "sending"
        job.watch += 1  # The old watcher would report the answer to the message before this one.
        self._touch()
        typed = text
        if address not in self._briefed and self.config.get("tell_agent", True):
            self._briefed.add(address)
            typed = f"{text}\n{self.words['to_agent']}"
        job.typed = typed

        def send() -> None:
            try:
                sent = self.herdr.send(address, typed)
            except Refused as no:
                if no.kind == "blocked":
                    self.post(self._was_blocked, job, text)
                else:
                    self.post(self._not_sent, job, no.message)
            except Problem as problem:
                self.post(self._end, problem.code, problem.detail)
            else:
                self.post(self._was_sent, job, sent)

        self._lane(address, send)

    def _was_sent(self, job: Job, sent: dict[str, Any]) -> None:
        if self.jobs.get(job.address) is not job:
            return
        job.state, job.turn, job.noted = "working", int(sent.get("turn") or 0), 0.0
        self._follow(job)
        self._touch()

    def _not_sent(self, job: Job, why: str) -> None:
        if self.jobs.get(job.address) is job:
            del self.jobs[job.address]
            name = self.name(job.address)
            self._hear("tell", f"[PROBLEM] The request did not reach {name}: {why[:200]}")

    def _was_blocked(self, job: Job, text: str) -> None:
        if self.jobs.get(job.address) is job:
            job.unsent = f"{job.unsent} {text}".strip()
            job.state = "blocked"
            self._follow(job)

    def _halt(self, address: str, then: str) -> None:
        """Press the agent's stop key, and only then hand over what was asked instead."""
        if address not in self.jobs and not self._is_busy(address):
            if then:
                self._deliver(address, then)
            else:
                self._hear("say", self.words["nothing_to_stop"])
            return
        job = self.jobs.pop(address, None)
        if job:
            job.watch += 1
        if self._asking == address:
            self._asking = ""
        self._settling.add(address)
        self._touch()

        def halt() -> None:
            try:
                outcome = self.herdr.interrupt(address)
            except Refused:
                outcome = "still_working"
            except Problem as problem:
                self.post(self._end, problem.code, problem.detail)
                return
            self.post(self._halted, address, outcome, then)

        self._lane(address, halt)

    def _halted(self, address: str, outcome: str, then: str) -> None:
        self._settling.discard(address)
        if then:
            self._deliver(address, then)
        else:
            self._hear("say", self.words["not_stopped" if outcome == "still_working" else "stopped"])

    def _is_busy(self, address: str) -> bool:
        return any(a.get("address") == address and a.get("status") in ("working", "blocked")
                   for a in self.agents)  # fmt: skip

    # -- following an agent --

    def _follow(self, job: Job, asked: str = "") -> None:
        """``asked`` is the mark of a question that the user knows about already."""
        job.watch += 1
        threading.Thread(target=self._watch, args=(job, job.watch, asked), daemon=True).start()

    def _watch(self, job: Job, watch: int, asked: str) -> None:
        """Runs beside the call until the agent itself says that it stopped."""
        address, turn = job.address, job.turn
        failures, waited = 0, 0
        while job.watch == watch and self.jobs.get(address) is job:
            try:
                now = self.herdr.get(address)
                status = now.get("status") or {}
                word = status.get("state")
                if now.get("state") == "finished":
                    self.post(self._gone, job, watch)
                    return
                if word is None:
                    self._watch_screen(job, watch)
                    return
                if word == "working":
                    asked = ""
                    self.herdr.wait(address, 60)
                elif word == "blocked":
                    question = self._question_of(address, status)
                    if question.mark != asked:
                        asked = question.mark
                        self.post(self._question, job, watch, question)
                    time.sleep(0.7)
                elif int(now.get("turn") or 0) > turn or job.state == "blocked":
                    time.sleep(1.2)  # A queued message starts the next turn right away.
                    again = self.herdr.get(address)
                    if (again.get("status") or {}).get("state") == word:
                        text = answer_to(self.herdr.read(address, 200), job.typed, job.asked)
                        self.post(self._finished, job, watch, str(word), text)
                        return
                else:
                    waited += 1
                    if waited == 12:
                        self.post(self._not_started, job, watch)
                    time.sleep(1.0)
                if failures >= 3:
                    self.post(self._line, job, watch, True)
                failures = 0
            except Refused as no:
                if no.kind in ("not_found", "finished"):
                    self.post(self._gone, job, watch)
                    return
                failures += 1
                if failures == 3:
                    self.post(self._line, job, watch, False)
                time.sleep(min(10, 1 + failures))
            except Problem as problem:
                self.post(self._end, problem.code, problem.detail)
                return

    def _watch_screen(self, job: Job, watch: int) -> None:
        """For a program that never reports a status. All we can say is that it went quiet."""
        before, still = "", 0
        while job.watch == watch and self.jobs.get(job.address) is job and still < 5:
            time.sleep(2)
            try:
                text = self.herdr.read(job.address, 100)
            except Refused:
                continue
            still = still + 1 if text == before else 0
            before = text
        self.post(self._finished, job, watch, "quiet", answer_to(before, job.typed, job.asked))

    def _mine(self, job: Job, watch: int) -> bool:
        return self.live and job.watch == watch and self.jobs.get(job.address) is job

    def _finished(self, job: Job, watch: int, word: str, text: str) -> None:
        if not self._mine(job, watch):
            return
        name = self.name(job.address)
        del self.jobs[job.address]
        if self._asking == job.address:
            self._asking = ""
        asked = job.asked if len(job.asked) < 80 else job.asked[:80] + "…"
        if word == "error":
            told = f"[PROBLEM] {name} stopped with an error while working on “{asked}”.\n{text[-900:]}"
        elif word == "quiet":
            told = (f"[STATUS] {name} doesn't report when it is done, but its screen has stopped "
                    f"moving. Say that, and what it shows:\n{text}")  # fmt: skip
        else:
            told = f"[RESULT] {name} answered “{asked}”:\n{text or '(nothing readable)'}"
        self._hear("tell", told)
        if job.unsent:
            self._deliver(job.address, job.unsent)
        self._touch()

    def _not_started(self, job: Job, watch: int) -> None:
        if self._mine(job, watch):
            name = self.name(job.address)
            self._hear("tell", f"[PROBLEM] {name} got the message but has not started on it. "
                               "The user should look at its screen.")  # fmt: skip

    def _gone(self, job: Job, watch: int) -> None:
        if self._mine(job, watch):
            del self.jobs[job.address]
            if self._asking == job.address:
                self._asking = ""
            self._hear("tell", f"[PROBLEM] {self.name(job.address)} was closed.")
            self._touch()

    def _line(self, job: Job, watch: int, back: bool) -> None:
        if self._mine(job, watch):
            name = self.name(job.address)
            self._hear("tell", f"[STATUS] The line to {name} is back. Say so in a few words."
                       if back else f"[PROBLEM] The line to {name} is down. Its work goes on "
                       "there, and it is not known how far it is.")  # fmt: skip

    # -- questions --

    def _question_of(self, address: str, status: dict[str, Any], kind: str = "") -> Question:
        """What an agent asks by its screen and its status together. Every look at it goes through
        here, as two looks can only be compared when both have seen the same."""
        said = f"{status.get('title') or ''} {status.get('msg') or ''}".strip()
        return question_on(self.herdr.read(address), str(status.get("kind") or kind), said)

    def _question(self, job: Job, watch: int, question: Question) -> None:
        if not self._mine(job, watch):
            return
        job.state, job.question, job.told, job.heard_out = "blocked", question, 0.0, False
        if self._asking == job.address or not (self._asking or self._settling):
            self._ask(job)
        self._touch()

    def _ask(self, job: Job) -> None:
        self._asking = job.address
        question = job.question
        assert question is not None
        lines = [f"[QUESTION] {self.name(job.address)} is waiting for the user"
                 + (f" ({question.kind})" if question.kind else "") + ":", question.text]  # fmt: skip
        lines += [f"{key}. {text}" for key, text in question.options.items()]
        if job.unsent:
            lines.append("(The user's last request waits until this is answered. Say so.)")
        self._hear("tell", "\n".join(lines), job)

    def _next_question(self) -> None:
        """Another agent may have asked something while the user was at the question before."""
        waiting = [j for j in self.jobs.values() if j.state == "blocked" and j.question and not j.told]
        if waiting:
            self._ask(waiting[0])

    def _ask_again(self, job: Job) -> None:
        question = job.question
        if question is None:
            return
        if intent.answer("yes", question)[0] == "press":
            self._hear("say", self.words["say_yes_or_no"])
        else:
            self._hear("say", self.words["say_number" if question.options else "on_screen"])

    def _try_answer(self) -> None:
        """The user's words after a question was read out, and never the voice's version of them."""
        job = self.jobs.get(self._asking)
        if not job or not job.question:
            self._asking = ""
            return
        if not job.told or self._ears.quiet_for() < SETTLE_S:
            return
        words = self._ears.waiting()
        if not words or self._ears.began < job.told:
            return
        if not job.heard_out and bare(words) in _BACKCHANNEL:
            self._ears.take()  # A "yes" while the question is being read only means "go on".
            self._wanted, self._took_at = [], time.monotonic()
            return
        what, key = intent.answer(words, job.question)
        if what == "unclear":
            return  # If it was meant for the agent, the voice hands it over and it is asked again.
        self._ears.take()
        self._wanted, self._took_at = [], time.monotonic()
        then = intent.after_no(words) if what == "no" else ""
        self._press(job, what, key, then)

    def answer(self, address: str, key: str) -> None:
        """A click on the bar. ``key`` is an option, ``y``, ``n`` or ``esc``."""

        def click() -> None:
            job = self.jobs.get(address)
            if job and job.question and (
                key in job.question.options or key in ("y", "n", "esc")
            ):
                self._press(job, "no" if key in ("n", "esc") else "press",
                            "" if key == "esc" else key, "")  # fmt: skip

        self.post(click)

    def _press(self, job: Job, what: str, key: str, then: str) -> None:
        question, address = job.question, job.address
        assert question is not None
        job.question = None
        job.watch += 1  # A quick agent could be done, and the job closed, before the answer is.
        if self._asking == address:
            self._asking = ""
        self._settling.add(address)  # The next question waits until the user heard how this one went.
        self._touch()

        def press() -> None:
            try:
                status = self.herdr.get(address).get("status") or {}
                now = self._question_of(address, status, question.kind)
                if now.mark != question.mark:
                    self.post(self._changed, job, now)
                    return
                self.herdr.keys(address, key or "esc")
                for wait in (0.8, 1.6):
                    time.sleep(wait)
                    status = self.herdr.get(address).get("status") or {}
                    here = self._question_of(address, status, question.kind)
                    if status.get("state") != "blocked" or here.mark != question.mark:
                        self.post(self._answered, job, what, then)
                        return
                    if key and here.pointed == key:
                        self.herdr.keys(address, "enter")  # The digit only moved the pointer.
                self.post(self._stuck, job, question)
            except Refused as no:
                self.post(self._hear, "tell", f"[PROBLEM] The answer did not get through: {no.message[:200]}")
                self.post(self._changed, job, question)
            except Problem as problem:
                self.post(self._end, problem.code, problem.detail)

        self._lane(address, press)

    def _answered(self, job: Job, what: str, then: str) -> None:
        self._settling.discard(job.address)
        if self.jobs.get(job.address) is not job:
            return
        job.state = "working"
        rest = f"{then} {job.unsent}".strip()
        job.unsent = ""
        if rest:
            self._deliver(job.address, rest)
        else:
            self._hear("say", self.words["answered_no" if what == "no" else "answered"])
            self._follow(job)
        self._touch()

    def _changed(self, job: Job, question: Question) -> None:
        self._settling.discard(job.address)
        if self.jobs.get(job.address) is job:
            self._hear("say", self.words["changed"])
            self._follow(job, question.mark)
            self._question(job, job.watch, question)

    def _stuck(self, job: Job, question: Question) -> None:
        self._settling.discard(job.address)
        if self.jobs.get(job.address) is job:
            job.question, job.told = question, job.told or time.monotonic()  # It isn't read out again.
            self._hear("say", self.words["on_screen"])
            self._follow(job, question.mark)
            self._touch()

    # -- telling the voice --

    def _hear(self, how: str, text: str, job: Optional[Job] = None) -> None:
        self._news.append((time.monotonic(), how, text, job))

    def _tell_news(self, now: float) -> None:
        if not self._news:
            return
        since, how, text, job = self._news[0]
        if self._ears.quiet_for() < FLOOR_S and now - since < 6:
            return
        if job is not None:
            if self._wanted:
                return
            self._ears.take()  # Small talk from before the question is no answer to it.
        self._news.pop(0)
        if job is not None:
            if self.jobs.get(job.address) is not job or not job.question:
                return
            job.told = time.monotonic()
        self.page.frames((self.engine.say if how == "say" else self.engine.tell)(text))

    def _quiet_note(self, text: str) -> None:
        if self.status == "talking":
            self.page.frames(self.engine.quiet(text))

    def _note(self, now: float) -> None:
        """Keep the voice able to answer "how is it going?" truthfully."""
        for job in self.jobs.values():
            if job.state != "working" or (job.noted and now - job.noted < NOTE_EVERY_S):
                continue
            first, job.noted = not job.noted, now
            name, minutes = self.name(job.address), int((now - job.since) // 60)
            for_long = f" for {minutes} min" if minutes else ""
            note = (f"[STATUS] {name} is working{for_long} on “{job.asked[:120]}”. "
                    "Nothing is finished yet.")  # fmt: skip
            if first:
                self._quiet_note(note)
            else:
                threading.Thread(target=self._look, args=(job, note), daemon=True).start()

    def _look(self, job: Job, note: str) -> None:
        try:
            shown = answer_to(self.herdr.read(job.address), job.typed, job.asked).splitlines()
        except (Refused, Problem):
            shown = []
        last = f" Its screen says: {shown[-1][:120]}" if shown else ""
        self.post(self._quiet_note, note + last)

    # -- what the bar may see --

    def state(self) -> dict[str, Any]:
        job = self.jobs.get(self.target)
        asking = self.jobs.get(self._asking) or next(
            (j for j in self.jobs.values() if j.question), None
        )
        message = self.words["click_page"] if self.need_click and self.live else ""
        if not message and self.page.why and self.status in ("starting", "talking") and not self.lines:
            message = self.words[self.page.why]  # Why a browser opens on a Mac.
        if self.status == "signing_in":
            message = self.words["signing_in"]
        if self.code:
            message = strings.explain(self.words, self.code, self.detail)
        question = asking.question if asking else None
        return {
            "version": self.version,
            "status": self.status,
            "message": message,
            "good": self.code == "signed_in",  # Or the message is about something that went wrong.
            "sign_in": self.code in strings.SIGN_IN,
            "engine": self.engine.name,
            "language": self.language,
            "seconds": int(time.monotonic() - self._started) if self.live else 0,
            "left": self.left,
            "muted": self.muted,
            "target": self.target,
            "moved": self.moved,
            "job": {"state": job.state, "asked": job.asked,
                    "seconds": int(time.monotonic() - job.since)} if job else None,
            "working": [j.address for j in self.jobs.values()],
            "question": {
                "address": asking.address,
                "name": self.name(asking.address),
                "kind": question.kind,
                "text": question.text,
                "options": question.options,
                "yes_no": question.yes_no,
            } if asking and question else None,
            "lines": [{"role": x["role"], "text": x["text"][-300:]} for x in self.lines[-6:]],
        }  # fmt: skip
