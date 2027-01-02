"""The hard parts of talking to an agent: late words, changes of mind, honest news, approvals."""

import threading
import time
import unittest

from world import AGENTS, PERMISSION, CallCase, until

from callbar import Problem


class Talking(CallCase):
    def test_a_request_and_its_answer(self):
        self.dial()
        self.voice.user("테스트 돌려", False)
        self.voice.wants("Run the tests")
        self.voice.user(" 줘", False)
        until(lambda: self.agents.got(), what="the request")
        self.assertEqual(self.agents.got(), ["테스트 돌려 줘"])
        self.assertIn(self.call.words["to_agent"], self.agents.see()["got"][0])
        until(lambda: any("Nothing is finished yet" in n for n in self.voice.notes))
        time.sleep(1.5)
        self.assertEqual(self.voice.told, [])  # Nothing is done yet, so nothing is told.
        self.agents.becomes("done", says="\n● 42개 가운데 1개가 실패했어요: test_login\n\n╭───╮\n❯ \n╰───╯\n")
        told = self.told("[RESULT]")
        self.assertIn("1개가 실패했어요: test_login", told)
        self.assertNotIn(self.call.words["to_agent"][:20], told)
        time.sleep(1)
        self.assertEqual(len(self.voice.told), 1)

    def test_late_words_are_neither_lost_nor_repeated(self):
        self.dial()
        self.voice.user("테스트를 돌리고", False)
        self.voice.wants("Run the tests")
        until(lambda: self.agents.got(), what="the request")
        self.voice.user("테스트를 돌리고, 끝나면 커밋도 해 줘.", True)
        until(lambda: len(self.agents.got()) == 2, what="the rest")
        self.voice.wants("Run the tests and commit")
        time.sleep(3)
        self.assertEqual(self.agents.got(), ["테스트를 돌리고", "끝나면 커밋도 해 줘"])
        self.agents.becomes("done", says="\n● 커밋했어요.\n")
        self.told("커밋했어요")
        self.assertEqual(sum("[RESULT]" in t for t in self.voice.told), 1)

    def test_one_sentence_handed_over_in_two_parts(self):
        self.dial()
        self.voice.user("로그를 보고", False)
        self.voice.wants("Look at the log")
        time.sleep(0.6)
        self.voice.user(" 원인을 알려 줘", False)
        self.voice.wants("Explain the cause")
        until(lambda: self.agents.got(), what="the request")
        time.sleep(1)
        self.assertEqual(self.agents.got(), ["로그를 보고 원인을 알려 줘"])

    def test_short_words_bring_what_they_mean(self):
        self.dial()
        self.voice.voice("커밋까지 할까요?")
        self.voice.user("응")
        self.voice.wants("Commit the changes")
        until(lambda: self.agents.got(), what="the request")
        self.assertEqual(self.agents.got(), ["응 (Commit the changes)"])

    def test_talking_while_it_works(self):
        self.dial()
        self.voice.user("로그인 고쳐 줘")
        self.voice.wants("Fix login")
        until(lambda: self.agents.see()["state"] == "working")
        self.voice.user("아, 비밀번호 화면도 같이 고쳐 줘")
        self.voice.wants("Also the password screen")
        until(lambda: len(self.agents.got()) == 2, what="the addition")
        self.agents.becomes("done", says="\n● 두 화면 다 고쳤어요.\n")
        told = self.told("[RESULT]")
        self.assertIn("비밀번호 화면도", told)
        self.assertIn("두 화면 다 고쳤어요", told)
        self.assertNotIn("로그인 고쳐 줘", told)
        time.sleep(1.5)
        self.assertEqual(sum("[RESULT]" in t for t in self.voice.told), 1)

    def test_stop_and_then_something_else(self):
        self.dial()
        self.voice.user("전부 다시 써 줘")
        self.voice.wants("Rewrite it all")
        until(lambda: self.agents.see()["state"] == "working")
        self.voice.user("멈춰. 대신 테스트만 돌려 줘.")
        self.voice.wants("Stop, only run the tests")
        until(lambda: len(self.agents.got()) == 2, what="the new request")
        self.assertEqual(self.agents.see()["keys"], ["INTERRUPT"])
        self.assertEqual(self.agents.got()[1], "대신 테스트만 돌려 줘")
        self.assertEqual(self.call.status, "talking")
        self.agents.becomes("idle", says="\n● 다 통과했어요.\n")
        self.told("다 통과했어요")

    def test_stop_with_nothing_running(self):
        self.dial()
        self.voice.user("그만")
        self.voice.wants("Stop")
        self.said("nothing_to_stop")
        self.assertEqual(self.agents.see()["keys"], [])

    def test_no_done_for_an_agent_that_never_started(self):
        self.agents.becomes("idle", deaf=True)
        self.dial()
        self.voice.user("테스트 돌려 줘")
        self.voice.wants("Run the tests")
        self.told("has not started", 25)
        self.assertFalse([t for t in self.voice.told if "[RESULT]" in t])

    def test_an_agent_without_a_status(self):
        self.call.set_agents(AGENTS, "t3")
        self.dial()
        self.voice.user("메모 정리해 줘")
        self.voice.wants("Tidy the notes")
        until(lambda: self.agents.got("t3"))
        self.agents.becomes("idle", "t3", says="\n세 개로 줄였어요.\n")
        told = self.told("doesn't report when it is done", 25)
        self.assertIn("세 개로 줄였어요", told)

    def test_hanging_up_by_voice(self):
        self.dial()
        self.voice.user("이제 끊을게요.")
        self.voice.wants("End the call")
        until(lambda: self.call.status == "ended")
        self.assertEqual(self.agents.got(), [])


class ElsewhereTest(CallCase):
    """The same on another machine."""

    target = "vps/t2"

    def test_a_request_and_its_answer(self):
        self.dial()
        self.voice.user("서버 로그 봐 줘")
        self.voice.wants("Look at the server log")
        until(lambda: self.agents.got("vps/t2"))
        self.agents.becomes("done", "vps/t2", says="\n• 디스크가 97% 찼어요.\n")
        self.assertIn("디스크가 97% 찼어요", self.told("[RESULT] Codex (web, vps)"))
        self.assertEqual(self.agents.got("t1"), [])

    def test_an_approval(self):
        self.dial()
        self.voice.user("빌드 폴더 지워 줘")
        self.voice.wants("Delete the build folder")
        until(lambda: self.agents.got("vps/t2"))
        self.agents.becomes("blocked", "vps/t2", "permission", screen=PERMISSION,
                            on_key={"1": {"state": "working", "screen": "● Removed"}})  # fmt: skip
        self.told("[QUESTION] Codex (web, vps)")
        self.voice.voice("빌드 폴더를 지우려고 해요. 허락할까요?")
        self.voice.user("응, 허락해 줘")
        self.said("answered")
        self.assertEqual(self.agents.see("vps/t2")["keys"], ["1"])

    def test_the_line_goes_down_and_comes_back(self):
        self.dial()
        self.voice.user("서버 로그 봐 줘")
        self.voice.wants("Look at the server log")
        until(lambda: self.agents.see("vps/t2")["state"] == "working")
        self.agents.cut("vps")
        self.told("is down", 20)
        self.assertFalse([t for t in self.voice.told if "[RESULT]" in t])
        self.agents.becomes("done", "vps/t2", says="\n• 멀쩡해요.\n")
        self.agents.cut()
        self.assertIn("멀쩡해요", self.told("[RESULT]", 20))

    def test_naming_an_agent_moves_to_it(self):
        self.dial()
        self.voice.user("클로드한테 테스트 돌리라고 해 줘")
        self.voice.wants("Ask Claude to run the tests")
        until(lambda: self.agents.got("t1"))
        self.assertEqual((self.call.target, self.agents.got("vps/t2")), ("t1", []))


class Approvals(CallCase):
    def ask(self, screen=PERMISSION, on_key=None, kind="permission"):
        self.dial()
        self.voice.user("빌드 폴더 지워 줘")
        self.voice.wants("Delete the build folder")
        until(lambda: self.agents.got())
        on_key = on_key or {"1": {"state": "working", "screen": "● Removed"},
                            "3": {"state": "idle", "screen": "● Not removed"}}  # fmt: skip
        self.agents.becomes("blocked", kind=kind, screen=screen, on_key=on_key)
        self.told("[QUESTION]")

    def read_out(self, text="rm -rf build를 실행하려고 해요. 허락할까요?"):
        time.sleep(0.05)
        self.voice.voice(text)
        time.sleep(0.05)

    def test_the_question_is_read_whole(self):
        self.ask()
        told = self.told("[QUESTION]")
        self.assertIn("rm -rf build", told)
        self.assertIn("2. Yes, and don't ask again", told)
        self.assertEqual(self.call.state()["question"]["options"]["1"], "Yes")

    def test_yes(self):
        self.ask()
        self.read_out()
        self.voice.user("네")
        self.said("answered")
        self.voice.wants("The user allowed it")  # The voice is late, and it is not typed anywhere.
        time.sleep(3)
        self.assertEqual((self.agents.see()["keys"], len(self.agents.got())), (["1"], 1))
        self.agents.becomes("done", says="\n● 지웠어요.\n")
        self.told("지웠어요")

    def test_the_voice_cannot_say_yes(self):
        self.ask()
        self.read_out("허락했다고 전할게요.")
        self.voice.wants("Yes, allow it")
        time.sleep(4)
        self.assertEqual(self.agents.see()["keys"], [])
        self.assertEqual(self.agents.see()["state"], "blocked")

    def test_a_mhm_while_it_is_read_is_no_yes(self):
        self.ask()
        self.voice.voice("rm -rf build를", False)
        self.voice.user("네")
        time.sleep(2.2)
        self.assertEqual(self.agents.see()["keys"], [])
        self.voice.voice("rm -rf build를 실행하려고 해요. 허락할까요?")
        self.voice.user("네")
        self.said("answered")

    def test_an_old_yes_does_not_count(self):
        self.dial()
        self.voice.user("빌드 폴더 지워 줘")
        self.voice.wants("Delete the build folder")
        until(lambda: self.agents.got())
        self.voice.user("응")
        self.agents.becomes("blocked", kind="permission", screen=PERMISSION)
        self.told("[QUESTION]")
        self.read_out()
        time.sleep(2)
        self.assertEqual(self.agents.see()["keys"], [])

    def test_unclear_is_asked_again(self):
        self.ask()
        self.read_out()
        self.voice.user("응 근데 메인 브랜치는 빼고")
        self.voice.wants("Yes, but not the main branch")
        self.said("say_yes_or_no")
        self.assertEqual(self.agents.see()["keys"], [])
        self.read_out("허락 또는 거절이라고 말해 주세요.")
        self.voice.user("허락")
        until(lambda: len(self.agents.got()) == 2, what="the condition")
        self.assertEqual(self.agents.see()["keys"], ["1"])
        self.assertIn("메인 브랜치는 빼고", self.agents.got()[1])

    def test_no_with_something_else_instead(self):
        self.ask()
        self.read_out()
        self.voice.user("아니, 대신 이름만 바꿔 줘.")
        self.voice.wants("No, rename it instead")
        until(lambda: len(self.agents.got()) == 2, what="the other request")
        self.assertEqual(self.agents.see()["keys"], ["3"])
        self.assertEqual(self.agents.got()[1], "대신 이름만 바꿔 줘.")

    def test_an_agent_that_is_done_before_the_answer_is_checked(self):
        self.ask(on_key={"3": {"state": "idle", "screen": "● Not removed"}})
        self.read_out()
        self.voice.user("아니, 대신 이름만 바꿔 줘.")
        until(lambda: len(self.agents.got()) == 2, what="the other request")
        self.assertEqual(self.agents.got()[1], "대신 이름만 바꿔 줘.")
        self.assertFalse([t for t in self.voice.told if "Not removed" in t])

    def test_a_question_that_changed_is_read_again(self):
        self.ask()
        self.read_out()
        other = PERMISSION.replace("rm -rf build", "rm -rf src")
        self.agents.becomes("blocked", kind="permission", screen=other, on_key={})
        self.voice.user("네")
        until(lambda: any("rm -rf src" in t for t in self.voice.told), what="the new question")
        self.assertEqual(self.agents.see()["keys"], [])
        time.sleep(1.5)  # It is read once, and an answer at the keyboard is noticed as well.
        self.assertEqual(sum("rm -rf src" in t for t in self.voice.told), 1)
        self.agents.becomes("idle", says="\n● 그대로 뒀어요.")
        self.told("그대로 뒀어요")

    def test_digits_that_only_move_the_pointer(self):
        moved = PERMISSION.replace(" ❯ 1", "   1").replace("   3. No", " ❯ 3. No")
        self.ask(on_key={"3": {"state": "blocked", "screen": moved},
                         "enter": {"state": "idle", "screen": "● Not removed"}})  # fmt: skip
        self.read_out()
        self.voice.user("거절")
        self.said("answered_no")
        self.assertEqual(self.agents.see()["keys"], ["3", "enter"])

    def test_choices_by_number(self):
        screen = "Which database?\n\n❯ 1. Postgres\n  2. SQLite\n"
        self.ask(screen, {"2": {"state": "working"}}, "question")
        self.read_out("어떤 데이터베이스를 쓸까요?")
        self.voice.user("두 번째 걸로 해 줘")
        self.said("answered")
        self.assertEqual(self.agents.see()["keys"], ["2"])

    def test_a_click_on_the_bar(self):
        self.ask()
        self.call.answer("t1", "1")
        self.said("answered")
        self.assertEqual(self.agents.see()["keys"], ["1"])

    def test_it_was_waiting_before_the_call(self):
        self.agents.becomes("blocked", kind="permission", screen=PERMISSION)
        self.dial()
        self.voice.user("테스트 돌려 줘")
        self.voice.wants("Run the tests")
        told = self.told("[QUESTION]")
        self.assertIn("last request waits", told)


    def test_what_the_agent_says_of_its_question_does_not_stand_on_the_screen(self):
        self.agents.change(lambda world: world["terminals"]["t1"].update(
            title="Claude needs your permission", msg="Waited for 12s"))  # fmt: skip
        self.ask()
        self.assertIn("Claude needs your permission", self.told("[QUESTION]"))
        self.read_out()
        self.voice.user("네")
        self.said("answered")
        self.assertEqual(self.agents.see()["keys"], ["1"])
        self.assertNotIn(self.call.words["changed"], self.voice.said)

    def test_a_question_that_only_its_status_tells_apart(self):
        self.agents.change(lambda world: world["terminals"]["t1"].update(title="Delete build?"))
        self.ask()
        self.read_out()
        self.agents.change(lambda world: world["terminals"]["t1"].update(title="Delete everything?"))
        self.voice.user("네")
        self.told("Delete everything?")
        self.assertEqual(self.agents.see()["keys"], [])


class TwoQuestions(CallCase):
    """Two agents wait at once. The second question is read when the first one is out of the way."""

    SECOND = PERMISSION.replace("rm -rf build", "rm -rf dist")

    def setUp(self):
        super().setUp()
        self.dial()
        self.voice.user("빌드 폴더 지워 줘")
        self.voice.wants("Delete the build folder")
        until(lambda: self.agents.got("t1"))
        self.call.set_agents(AGENTS, "vps/t2")
        self.voice.user("배포 폴더 지워 줘")
        self.voice.wants("Delete the dist folder")
        until(lambda: self.agents.got("vps/t2"))
        self.agents.becomes("blocked", "t1", "permission", screen=PERMISSION,
                            on_key={"1": {"state": "working", "screen": "● Removed"}})  # fmt: skip
        self.told("[QUESTION] Claude Code")
        self.agents.becomes("blocked", "vps/t2", "permission", screen=self.SECOND,
                            on_key={"1": {"state": "working", "screen": "● Removed"}})  # fmt: skip
        until(lambda: self.call.jobs["vps/t2"].question, what="the second question")
        time.sleep(1)
        self.assertEqual(self.questions("Codex"), 0)  # One at a time.

    def questions(self, name):
        return sum(t.startswith(f"[QUESTION] {name}") for t in self.voice.told)

    def second(self):
        self.told("[QUESTION] Codex")
        time.sleep(1.5)
        self.assertEqual((self.questions("Claude Code"), self.questions("Codex")), (1, 1))
        self.voice.voice("배포 폴더를 지우려고 해요. 허락할까요?")
        self.voice.user("네")
        until(lambda: self.agents.see("vps/t2")["keys"] == ["1"], what="the second answer")
        until(lambda: not self.call._settling)
        time.sleep(0.5)
        self.assertEqual((self.questions("Claude Code"), self.questions("Codex")), (1, 1))

    def test_after_an_answer(self):
        self.voice.voice("빌드 폴더를 지우려고 해요. 허락할까요?")
        self.voice.user("네")
        self.said("answered")
        self.assertEqual(self.questions("Codex"), 0)  # First how the one before it went.
        self.second()
        self.assertEqual(self.agents.see("t1")["keys"], ["1"])

    def test_after_an_answer_at_the_keyboard(self):
        self.agents.becomes("done", "t1", says="\n● 지웠어요.\n")
        self.told("[RESULT] Claude Code")
        self.second()

    def test_after_a_stop(self):
        self.call.set_agents(AGENTS, "t1")
        self.voice.voice("빌드 폴더를 지우려고 해요. 허락할까요?")
        self.call.post(self.call._halt, "t1", "")
        self.said("stopped")
        self.second()

    def test_after_it_was_closed(self):
        self.agents.change(lambda world: world["terminals"].pop("t1"))
        self.told("Claude Code (api) was closed")
        self.second()

    def test_after_an_answer_that_did_not_get_through(self):
        self.agents.change(lambda world: world["terminals"]["t1"].update(on_key={}))
        self.call.answer("t1", "1")
        self.said("on_screen")
        self.second()


class LateChecks(CallCase):
    """The engine can take its time to say whether a call may begin, and the user can change their mind."""

    def setUp(self):
        super().setUp()
        self.checks = []  # Each check waits here until the test lets it go.
        self.voice.check = self.check

    def check(self):
        mine = {"go": threading.Event(), "thread": threading.current_thread(), "problem": None}
        self.checks.append(mine)
        mine["go"].wait(10)
        if mine["problem"]:
            raise mine["problem"]
        return {"left": 80}

    def start(self):
        before = len(self.checks)
        self.call.start()
        return until(lambda: self.checks[before:], what="the check")[0]

    def handled(self):
        """Everything that was posted until now has been acted on."""
        done = threading.Event()
        self.call.post(done.set)
        self.assertTrue(done.wait(5))

    def release(self, check, problem=None):
        check["problem"] = problem
        check["go"].set()
        check["thread"].join(5)
        self.handled()

    def test_no_page_is_called_after_hanging_up(self):
        check = self.start()
        self.call.stop()
        self.handled()
        self.release(check)
        self.assertEqual((self.call.status, self.tab.calls), ("ended", 0))

    def test_an_old_check_does_not_start_a_newer_call(self):
        old = self.start()
        self.call.stop()
        new = self.start()
        self.release(old)
        self.assertEqual((self.call.status, self.tab.calls), ("starting", 0))
        self.release(new)
        until(lambda: self.call.status == "talking")
        self.assertEqual(self.tab.calls, 1)

    def test_an_old_problem_does_not_end_a_newer_call(self):
        old = self.start()
        self.call.stop()
        new = self.start()
        self.release(old, Problem("spent", ""))
        self.assertEqual((self.call.status, self.call.code), ("starting", ""))
        self.release(new)
        until(lambda: self.call.status == "talking")

    def test_an_old_line_does_not_become_a_newer_call(self):
        go, offers = threading.Event(), []
        connect = self.voice.connect

        def slow(offer, brief, on_event):
            offers.append(on_event)
            if len(offers) == 1:
                go.wait(10)
                raise Problem("refused", "")
            return connect(offer, brief, on_event)

        self.voice.connect = slow
        self.release(self.start())
        until(lambda: offers, what="the first offer")
        self.call.stop()
        self.release(self.start())
        until(lambda: self.call.status == "talking")
        go.set()
        offers[0]("over", "spent", "")
        time.sleep(0.3)
        self.assertEqual((self.call.status, self.call.code), ("talking", ""))


class Lines(CallCase):
    def test_a_dropped_call_goes_on(self):
        self.dial()
        self.voice.user("테스트 돌려 줘")
        self.voice.wants("Run the tests")
        until(lambda: self.agents.got())
        self.voice.on_event("over", "dropped", "")
        until(lambda: len(self.voice.briefs) == 2 and self.call.status == "talking")
        self.assertIn(("user", "테스트 돌려 줘"), self.voice.briefs[1].history)
        self.assertIn("Don't greet again", self.voice.briefs[1].instructions)
        self.agents.becomes("done", says="\n● 통과했어요.\n")
        self.told("통과했어요")

    def test_it_does_not_redial_forever(self):
        self.dial()
        for calls in range(2, 5):
            self.voice.on_event("over", "dropped", "")
            until(lambda: len(self.voice.briefs) == calls and self.call.status == "talking")
        self.voice.on_event("over", "dropped", "")
        until(lambda: self.call.status == "ended")
        self.assertIn("다시 잇지 못했어요", self.call.state()["message"])

    def test_a_spent_plan_ends_it_for_good(self):
        self.dial()
        self.voice.on_event("over", "spent", "429 usage limit")
        until(lambda: self.call.status == "ended")
        time.sleep(0.3)
        self.assertEqual((self.tab.calls, self.call.state()["message"]), (1, "ChatGPT 구독 한도를 다 썼어요."))

    def test_a_plan_that_is_spent_already(self):
        self.voice.problem = Problem("spent", "12-29 18:00")
        self.call.start()
        until(lambda: self.call.status == "ended")
        self.assertEqual(self.tab.calls, 0)
        self.assertIn("12-29 18:00에 다시 채워져요", self.call.state()["message"])

    def test_silence_ends_it(self):
        self.call.config["idle_minutes"] = 0.02
        self.dial()
        until(lambda: self.call.status == "ended")
        self.assertEqual(self.call.code, "silent")

    def test_no_agent_no_call(self):
        self.call.set_agents([], "")
        self.call.start()
        until(lambda: self.call.status == "ended")
        self.assertEqual(self.call.code, "no_target")


if __name__ == "__main__":
    unittest.main()
