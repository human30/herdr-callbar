// What a right click on a conversation offers. The menu itself takes the new name, and asks before it
// closes something that runs.
import { div } from "gpui-kit";
import { h_flex, v_flex, Input, InputState } from "gpui-base";
import { closeOverlay, openOverlay, panes, props, run, spaces } from "herdr";
import { agentOf } from "./agents/index.js";
import { Chat } from "./chat.js";
import { choice, colors, everyone, icon, isPinned, moved, showing, spinner, terminalOf, titleOf } from "./look.js";
import { startable, openStart } from "./start.js";
import { say } from "./words.js";

/** @param {{ terminal: string | null, tab: string }} about */
export const openMenu = (about) => openOverlay({ mod: "quiet", kind: "popup", width: 236, props: { part: "menu", ...about } });

/** A conversation to paste elsewhere: what was said, without the work in between. */
export function written(log, title, name, cut = false) {
  const out = [`# ${title}`, ...(cut ? [say("cutOff")] : [])];
  let last = "";
  const says = (who, text) => { if (who !== last) out.push(`## ${who}`); last = who; out.push(text.trim()); };
  for (const { kind, text, answer } of log.entries) {
    if (kind === "user" && text?.trim()) says(say("me"), text);
    if ((kind === "assistant" || kind === "question") && text?.trim()) says(name, text);
    if (kind === "question" && answer) says(say("me"), answer);
  }
  return `${out.join("\n\n")}\n`;
}

export class Menu {
  constructor(cx) {
    this.at = -1; // The line that the keyboard stands on.
    this.step = "list"; // list, name, close, busy, told
    this.words = "";
    this.input = InputState.new({ placeholder: say("name") });
    this.input.on("submit", () => this.name(this.input.value()));
    this.input.on("change", (_e, cx) => cx.notify());
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  /** What the menu is about, as it is now. */
  about() {
    const { terminal: address, tab: id } = props() ?? {};
    const space = spaces().find((one) => one.tabs.some((tab) => tab.id === id));
    const beside = panes().filter((one) => one.tab === id), pane = beside.find((one) => one.terminal === address) ?? beside[0];
    const terminal = terminalOf(address), agent = everyone().find((one) => one.address === address);
    return { address, agent, terminal, pane, space, alone: beside.length < 2, tab: space?.tabs.find((tab) => tab.id === id), cwd: terminal?.foreground?.cwd ?? pane?.cwd ?? "" };
  }

  shut() { closeOverlay(props()?.overlay); }
  /** Does one thing and is gone. */
  then(command, args) { return () => { this.shut(); run(command, args); }; }
  turn(step, cx) { this.step = step; this.at = -1; this.handle.focus(); cx.notify(); }

  /** The lines, in groups that belong together. */
  groups() {
    const { address, agent, terminal, pane, space, tab, cwd } = this.about();
    if (!space || !pane) return [];
    const pinned = isPinned(address), page = showing() === "page", known = agentOf(terminal);
    const line = (id, mark, text, act, hint = "") => ({ id, mark, text, act, hint });
    const show = (child) => () => {
      this.shut();
      run(agent && !agent.untold ? "agent.focus" : "pane.focus", { terminal: address });
      run("layout.select", { stack: "view", child });
    };
    return [
      [
        line("rename", "edit", say("rename"), (cx) => this.ask(agent ? titleOf(agent) : tab.named ? tab.name : "", cx)),
        address && line("pin", "pin", say(pinned ? "unpin" : "pin"), this.then("terminal.pin", { terminal: address, pinned: !pinned })),
      ],
      [
        line("again", "plus", say(agent ? "again" : "againShell"), (cx) => this.again(cx)),
        address && page && line("view", "terminal", say("openTerminal"), show("terminals")),
        agent && !page && line("view", "chat", say("openChat"), show("page")),
        agent?.status === "working" && line("stop", "stop", say("stopIt"), (cx) => this.stop(cx)),
      ],
      [
        agent && known && line("copy-chat", "copy", say("copyChat"), (cx) => this.copy(cx)),
        cwd && line("copy-folder", "folder", say("copyFolder"), (cx) => { cx.write_to_clipboard(cwd); this.tell(say("copied"), cx); }),
      ],
      [line("close", "x", say("close"), (cx) => (this.ends().length ? this.turn("close", cx) : this.close()), known ? say("logStays") : "")],
    ].map((group) => group.filter(Boolean)).filter((group) => group.length);
  }

  // -- what the lines do --

  ask(name, cx) {
    this.before = name;
    this.input.set_value(name);
    this.input.set_selected_range({ start: 0, end: name.length });
    this.step = "name";
    this.input.focus();
    cx.notify();
  }

  /** Herdr's own lists show the tab's name: that is the one it gets, unless the tab holds more. */
  name(text) {
    const { pane, tab, alone } = this.about(), name = text.trim();
    this.shut();
    if (!tab || name === this.before) return;
    if (!alone) { run("pane.rename", { pane: pane.pane, name }); return; }
    run("tab.rename", { id: tab.id, name });
    if (pane.name) run("pane.rename", { pane: pane.pane, name: "" });
  }

  /** The same agent once more, on the same machine and in the same folder. */
  again(cx) {
    const { agent, space, cwd } = this.about(), place = { space: space.id, ...(cwd ? { folder: cwd } : {}) };
    if (!agent) {
      this.then("tab.new", place)();
      run("layout.select", { stack: "view", child: "terminals" });
      return;
    }
    this.wait(say("opening"), cx, async () => {
      const found = (await startable(space.machine).catch(() => [])).find((one) => one.key === agent.program.key);
      this.shut();
      if (found) run("tab.new", { ...place, argv: found.run });
      else openStart(place);
    });
  }

  stop(cx) {
    this.wait(say("stopping"), cx, async (cx) => {
      const chat = new Chat(this.about().address);
      await chat.stop();
      if (chat.trouble) this.tell(chat.trouble, cx, 4000); else this.shut();
    });
  }

  copy(cx) {
    this.wait(say("loading"), cx, async (cx) => {
      const { address, agent } = this.about(), chat = new Chat(address);
      await chat.look();
      if (chat.state !== "ready") { this.tell(chat.trouble || say("noLog"), cx, 4000); return; }
      cx.write_to_clipboard(written(chat.log, titleOf(agent), agent.program.name, chat.record.cut));
      this.tell(say("copied"), cx);
    });
  }

  /** What would end if this closed now, a sentence each. Nothing to say is nothing to ask. */
  ends() {
    const { agent, terminal, pane, space } = this.about(), program = pane?.program;
    const busy = agent ? agent.status === "working" || agent.status === "blocked" : Boolean(terminal && program && !program.shell);
    return [
      busy && (agent ? say("endsWork") : say("endsProgram", program.name)),
      space?.tabs.length === 1 && this.about().alone && say("endsSpace", space.name),
    ].filter(Boolean);
  }

  /** Closes it. It has been asked for here, so Herdr need not ask again. */
  close() {
    const { pane, tab, alone } = this.about();
    if (alone) this.then("tab.close", { id: tab.id, confirmed: true })();
    else this.then("pane.close", { pane: pane.pane })();
  }

  wait(words, cx, work) {
    this.words = words;
    this.turn("busy", cx);
    cx.spawn(work);
  }

  /** Says how it went, and is gone a moment later. */
  tell(words, cx, stays = 900) {
    this.words = words;
    this.fine = stays < 1000;
    this.turn("told", cx);
    cx.spawn(async (cx) => { await cx.sleep(stays); this.shut(); });
  }

  key(event, cx) {
    if (this.step === "close" && event.key === "enter") this.close();
    if (this.step !== "list") return;
    const lines = this.groups().flat(), to = moved(event.key, this.at, lines.length);
    if (to >= 0) { this.at = to; cx.notify(); } else if (event.key === "enter") lines[this.at]?.act(cx);
  }

  // -- drawing --

  render(cx) {
    const t = colors(), groups = this.groups();
    if (!groups.length && this.step !== "told") cx.spawn(async (cx) => { await cx.sleep(1); this.shut(); }); // It has ended meanwhile.
    return v_flex().id("menu").track_focus(this.handle).w_full().min_h(0).p(5).rounded(9).bg(t.popover).on_key_down((event, cx) => this.key(event, cx))
      .child(this.step === "name" ? this.naming(t) : this.step === "close" ? this.closing(t) : this.step === "list" ? this.list(t, groups) : this.told(t));
  }

  list(t, groups) {
    let n = 0;
    return v_flex().w_full().children(groups.flatMap((group, g) => [
      ...(g ? [div().mx(8).my(4).h(1).flex_none().bg(t.border)] : []),
      ...group.map(({ id, mark, text, act, hint }) => choice(t, id, mark, text, act, { at: this.at === n++, hint, color: id === "close" ? t.ansi1 : t.foreground })),
    ]));
  }

  told(t) {
    return h_flex().w_full().px(9).py(8).gap(10).items_start()
      .child(this.step === "busy" ? spinner(15, t.muted) : icon(this.fine ? "check" : "x", 15, this.fine ? t.done : t.ansi1))
      .child(div().flex_1().min_w(0).text_size(13.3).line_height("19px").text_color(t.foreground).child(this.words));
  }

  naming(t) {
    return v_flex().w_full().p(7).gap(8)
      .child(Input.new(this.input).h(34).px(9).rounded(8).border_1().border_color(t.accent).bg(t.background).text_size(13.3).text_color(t.foreground))
      .child(div().text_size(11.8).line_height("17px").text_color(t.dim).child(say("nameHint")))
      .child(this.buttons(t, "save", t.accent, t.accent_foreground, () => this.name(this.input.value())));
  }

  closing(t) {
    const { terminal, space } = this.about();
    return v_flex().w_full().p(7).gap(9)
      .child(div().text_size(14).font_medium().text_color(t.foreground).child(say("closeAsk")))
      .children([...this.ends(), ...(agentOf(terminal) ? [say("logStaysOn", space?.machine ?? say("thisMac"))] : [])]
        .map((line) => div().text_size(12.8).line_height("19px").text_color(t.muted).child(line)))
      .child(this.buttons(t, "close", t.ansi1, t.background, () => this.close()));
  }

  buttons(t, yes, color, ink, action) {
    const button = (id, back, front, press) => h_flex().id(id).h(30).px(13).items_center().rounded(8).cursor_pointer().bg(back).hover((s) => s.opacity(0.86))
      .on_click(press).child(div().text_size(12.8).font_medium().text_color(front).child(say(id)));
    return h_flex().w_full().pt(2).gap(7).justify_end().child(button("cancel", t.raised, t.foreground, () => this.shut())).child(button(yes, color, ink, action));
  }
}
