// Callbar: talk to whichever agent you are looking at. The sound and the thinking live in the
// helper (~/.local/share/herdr-callbar); this bar shows the call and passes clicks on.
import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import {
  agents, spaces, theme, run, exec, home, checking, props, shared, setShared, nextCommand,
  openOverlay, closeOverlay, placement,
} from "herdr";
import { say } from "./words.js";

const PICK = "callbar.pick"; // The agent that was chosen, or null: whichever has the focus.
const HELPER = "callbar.helper"; // Where the helper listens, so that a reloaded bar finds its call.
const icon = (name) => svg(`mods/callbar/${name}.svg`);
/** @returns {Record<string, `#${string}`>} */
const colors = () => /** @type {any} */ (theme());
const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

function known() {
  const place = new Map(spaces().map((s) => [s.id, s]));
  return agents().map((a) => ({
    address: a.address, key: a.program.key, name: a.program.name, pane_name: a.pane_name,
    space: a.space_name, machine: place.get(a.space)?.machine ?? null, status: a.status,
    focused: a.focused, program: a.program,
  }));
}

function statusColor(t, status) {
  return { working: t.working, sending: t.working, blocked: t.blocked, done: t.done }[status] ?? t.idle;
}

const programIcon = (t, program, size) =>
  !program?.icon ? div().size(size)
    : program.tint ? svg(program.icon).size(size).text_color(t.foreground) : image(program.icon).size(size);

export default class Callbar extends View {
  init(_props, cx) {
    this.state = { status: "idle", seconds: 0, lines: [] };
    this.url = "";
    this.last = "";
    this.sent = "";
    this.at = 0;
    if (checking() || props()?.list) return;
    cx.spawn(async (cx) => {
      this.url = shared(HELPER) ?? "";
      if (this.url) await this.follow(cx);
    });
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "toggle") this.toggle(cx);
        if (command === "mute") this.post(cx, "mute");
      }
    });
    cx.timer.every(500, (cx) => {
      if (this.live()) this.push(cx);
    });
    cx.timer.every(1000, (cx) => {
      if (this.state.status === "talking") cx.notify();
    });
  }

  get state() { return this.now; }

  /** Over the `quiet` layout's page the bar says when it is there, so that the page can make room. */
  set state(state) {
    this.now = state;
    const over = this.live() || Boolean(state.message);
    if (placement() && over !== Boolean(shared("callbar.over"))) setShared("callbar.over", over);
  }

  /** On a call, or on the way to one: the phone ends it, and the helper is asked how it goes. */
  live() {
    return ["signing_in", "starting", "talking", "rejoining"].includes(this.state.status);
  }

  target() {
    const all = known();
    const chosen = all.find((a) => a.address === shared(PICK)) ?? all.find((a) => a.focused);
    if (chosen) this.last = chosen.address;
    return chosen ?? all.find((a) => a.address === this.last) ?? null;
  }

  /** @returns {Promise<any>} */
  async ask(path, body = undefined) {
    const options = body === undefined ? undefined : { method: "POST", body: JSON.stringify(body) };
    return (await fetch(this.url + path, options)).json();
  }

  show(cx, state) {
    // The user called another agent by name: stay with it, as if it had been picked here.
    if (state.moved && state.target) setShared(PICK, state.target);
    if (state.status !== this.state.status || state.seconds < this.state.seconds) this.at = 0;
    this.state = state;
    this.at = Date.now() - (state.seconds ?? 0) * 1000;
    cx.notify();
  }

  post(cx, path, body = {}) {
    if (!this.url) return;
    cx.spawn(async (cx) => {
      try { this.show(cx, await this.ask(path, body)); } catch { /* follow() notices it. */ }
    });
  }

  /** Tell the helper which agents there are and who is spoken to, when that changed. */
  push(cx) {
    const target = this.target()?.address ?? "";
    const list = known().map(({ program: _p, focused: _f, ...rest }) => rest);
    const now = JSON.stringify([target, list]);
    if (now === this.sent) return;
    this.sent = now;
    this.post(cx, "agents", { agents: list, target });
  }

  /** Look at the call until it is over. The helper answers as soon as something changes. */
  async follow(cx) {
    if (this.following) return;
    this.following = true;
    let misses = 0;
    try {
      for (;;) {
        try {
          const seen = this.state.version;
          this.show(cx, await this.ask(seen === undefined ? "state" : `state?after=${seen}`));
          misses = 0;
        } catch {
          if (++misses > 3) break;
          await cx.sleep(400);
        }
        if (!misses && !this.live()) return;
      }
      this.url = "";
      this.state = { status: "idle", seconds: 0, lines: [] };
      cx.notify();
    } finally { this.following = false; }
  }

  toggle(cx) {
    if (this.live()) { this.post(cx, "stop"); return; }
    if (!this.target()) { this.fail(cx, say("nobody")); return; }
    this.begin(cx, "start", "starting");
  }

  /** Start the helper if it isn't there, have it do `what`, and follow it until that is over. */
  begin(cx, what, status) {
    this.state = { status, seconds: 0, lines: [] };
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const helper = `${home()}/.local/share/herdr-callbar/callbar.py`;
        const done = await exec("python3", ["-B", helper, "start"]);
        const found = JSON.parse(done.stdout || "{}");
        if (!found.url) throw new Error(found.error ?? done.stderr.slice(-200));
        this.url = found.url;
        setShared(HELPER, found.url);
        this.sent = "";
        const list = known().map(({ program: _p, focused: _f, ...rest }) => rest);
        await this.ask("agents", { agents: list, target: this.target()?.address ?? "" });
        this.show(cx, { ...(await this.ask(what, {})), status, version: -1 });
      } catch (error) {
        this.fail(cx, say("noHelper", error instanceof Error ? error.message : ""));
        return;
      }
      await cx.sleep(150);
      await this.follow(cx);
    });
  }

  fail(cx, message) {
    this.state = { status: "ended", seconds: 0, lines: [], message };
    cx.notify();
  }

  // -- drawing --

  button(id, t, name, look, action) {
    return h_flex().id(id).size(32).flex_none().items_center().justify_center().rounded(16)
      .bg(look.bg).hover((s) => s.opacity(0.85))
      .on_click((_e, cx) => action(cx)).child(icon(name).size(17).text_color(look.ink));
  }

  chip(t) {
    const agent = this.target();
    const status = this.state.job?.state ?? agent?.status ?? "idle";
    const place = [agent?.space, agent?.machine].filter(Boolean).join(" · ");
    return h_flex().id("target").flex_none().h(36).max_w(250).px(10).gap(8).items_center().rounded(9)
      .border(1).border_color(t.border).hover((s) => s.bg(t.hover))
      .on_click(() => openOverlay({ mod: "callbar", kind: "popup", props: { list: true }, width: 290, height: 60 + Math.min(8, known().length) * 40 }))
      .child(programIcon(t, agent?.program, 16))
      .child(v_flex().min_w(0)
        .child(div().text_size(12.5).text_color(t.foreground).truncate().child(agent ? (agent.pane_name ?? agent.name) : say("nobody")))
        .when(Boolean(place), (el) => el.child(div().text_size(10.5).text_color(t.muted).truncate().child(place))))
      .child(div().size(7).flex_none().rounded(4).bg(statusColor(t, status)))
      .child(icon("down").size(12).flex_none().text_color(t.muted));
  }

  line(t, label, text, color, big = true) {
    return h_flex().gap(7).items_center().min_w(0)
      .when(Boolean(label), (el) => el.child(div().flex_none().text_size(11).text_color(t.muted).child(label)))
      .child(div().min_w(0).truncate().text_size(big ? 13 : 11.5).text_color(color).child(text));
  }

  middle(t, name = "") {
    const { status, message, good, question, job, lines = [], muted } = this.state;
    const box = v_flex().flex_1().min_w(0).gap(2).justify_center();
    if (question) {
      const asked = question.text.split("\n").filter(Boolean);
      return box.id("question").on_click(() => run("agent.focus", { terminal: question.address }))
        .child(this.line(t, "", `${question.name} · ${say("blocked")}`, t.blocked, false))
        .child(this.line(t, "", asked.slice(-4).join("  ·  "), t.foreground));
    }
    if (!this.live()) {
      return message ? box.child(this.line(t, "", message, good ? t.done : t.ansi1))
        : box.child(this.line(t, "", say("call"), t.foreground)).child(this.line(t, "", say("hint"), t.muted, false));
    }
    if (status !== "talking") return box.child(this.line(t, "", message || say(status), t.muted));
    if (message) return box.child(this.line(t, "", message, t.ansi1));
    const mine = lines.findLast((l) => l.role === "user");
    const voice = lines.findLast((l) => l.role === "assistant");
    const minutes = job ? Math.floor(job.seconds / 60) : 0;
    const doing = job ? [name, say(job.state), minutes ? say("min", minutes) : "", job.asked].filter(Boolean).join(" · ") : "";
    const below = doing || voice?.text || "";
    return box
      .child(mine ? this.line(t, say("me"), mine.text, t.foreground) : this.line(t, "", say(muted ? "muted" : "listening"), muted ? t.ansi1 : t.accent))
      .when(Boolean(below), (el) => el.child(this.line(t, "", below, job ? statusColor(t, job.state) : t.muted, false)));
  }

  /** Opens OpenAI's page, where a call needs the user to sign in. */
  signIn(t) {
    return div().id("sign-in").flex_none().px(11).py(5).rounded(8).text_size(12).cursor_pointer()
      .bg(t.solid).text_color(t.solid_foreground).hover((s) => s.opacity(0.85))
      .on_click((_e, cx) => this.begin(cx, "sign-in", "signing_in")).child(say("signIn"));
  }

  choices(t) {
    const question = this.state.question;
    if (!question) return [];
    const numbered = Object.entries(question.options).map(([key, text]) => ({ key, text: `${key}. ${text}` }));
    const list = numbered.length ? numbered
      : question.yes_no ? [{ key: "y", text: say("yes") }, { key: "n", text: say("no") }] : [];
    return list.slice(0, 5).map(({ key, text }, at) =>
      div().id(`choice-${key}`).flex_none().max_w(170).px(11).py(6).rounded(8).text_size(12).truncate()
        .bg(at ? t.raised : t.solid).text_color(at ? t.foreground : t.solid_foreground).hover((s) => s.opacity(0.85))
        .on_click((_e, cx) => this.post(cx, "answer", { address: question.address, key })).child(text));
  }

  render(_cx) {
    const t = colors();
    if (props()?.list) return this.picker(t);
    const live = this.live();
    const talking = this.state.status === "talking";
    const { muted, left } = this.state;
    if (placement()) return this.floating(t);
    const plain = { bg: t.raised, ink: muted ? t.ansi1 : t.foreground };
    return h_flex().id("callbar").size_full().px(12).gap(12).items_center().bg(t.chrome)
      .border_t(1).border_color(t.border)
      .child(this.button("call", t, live ? "hang-up" : "phone",
        live ? { bg: t.ansi1, ink: t.chrome } : { bg: t.accent, ink: t.accent_foreground }, (cx) => this.toggle(cx)))
      .child(this.chip(t))
      .child(this.middle(t))
      .when(!live && this.state.sign_in, (el) => el.child(this.signIn(t)))
      .children(this.choices(t))
      .when(talking, (el) => el
        .child(v_flex().flex_none().items_end()
          .child(div().text_size(12).text_color(t.foreground).child(clock(Math.max(0, Math.floor((Date.now() - this.at) / 1000)))))
          .when(typeof left === "number", (el) => el.child(div().text_size(10.5).text_color(left <= 10 ? t.ansi1 : t.muted).child(say("left", left)))))
        .child(this.button("mic", t, muted ? "mic-off" : "mic", plain, (cx) => this.post(cx, "mute"))));
  }

  /** Over the `quiet` layout's page: nothing until there is a call, then only the call. The page
   * itself has the button that starts it, and shows a question with its choices. */
  floating(t) {
    const { status, message, muted } = this.state;
    if (!this.live() && !message) return div();
    const name = this.target()?.name ?? "";
    return h_flex().id("callbar").w(shared("quiet.narrow") ? 340 : 500).h(50).px(9).gap(11).items_center()
      .child(this.live() ? this.button("call", t, "hang-up", { bg: t.ansi1, ink: t.chrome }, (cx) => this.toggle(cx))
        : this.button("call", t, "phone", { bg: t.accent, ink: t.accent_foreground }, (cx) => this.toggle(cx)))
      .child(this.middle(t, name))
      .when(status === "talking", (el) => el
        .child(div().flex_none().text_size(12).text_color(t.muted).child(clock(Math.max(0, Math.floor((Date.now() - this.at) / 1000)))))
        .child(this.button("mic", t, muted ? "mic-off" : "mic", { bg: t.raised, ink: muted ? t.ansi1 : t.foreground }, (cx) => this.post(cx, "mute"))))
      .when(!this.live() && this.state.sign_in, (el) => el.child(this.signIn(t)))
      .when(!this.live(), (el) => el.child(div().id("dismiss").flex_none().px(8).py(4).rounded(7).text_size(12).text_color(t.muted).cursor_pointer()
        .hover((s) => s.bg(t.hover)).on_click((_e, cx) => { this.state = { status: "idle", seconds: 0, lines: [] }; cx.notify(); }).child(say("dismiss"))));
  }

  picker(t) {
    const all = known();
    const pick = all.some((a) => a.address === shared(PICK)) ? shared(PICK) : null;
    const row = (id, on, left, name, below, address) =>
      h_flex().id(id).h(38).px(9).gap(10).rounded(7).items_center().flex_none()
        .when(on, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover))
        .on_click(() => { setShared(PICK, address); closeOverlay(props().overlay); })
        .child(left)
        .child(v_flex().flex_1().min_w(0)
          .child(div().truncate().text_size(12.8).text_color(t.foreground).child(name))
          .when(Boolean(below), (el) => el.child(div().truncate().text_size(10.8).text_color(t.muted).child(below))));
    return v_flex().size_full().min_h(0).p(5).bg(t.popover)
      .child(row("follow", pick === null, icon("mic").size(15).text_color(t.accent), say("follow"), "", null))
      .child(div().h(1).mx(4).my(4).flex_none().bg(t.border))
      .child(v_flex().flex_1().min_h(0).overflow_y_scrollbar()
        .children(all.map((a) => row(a.address, pick === a.address, programIcon(t, a.program, 16), a.pane_name ?? a.name,
          [a.space, a.machine, say(a.status)].filter(Boolean).join(" · "), a.address)
          .child(div().size(7).flex_none().rounded(4).bg(statusColor(t, a.status)))))
        .when(!all.length, (el) => el.child(div().p(9).text_size(12).text_color(t.muted).child(say("none")))));
  }
}
