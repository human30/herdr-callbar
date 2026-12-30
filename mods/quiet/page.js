// The page: a conversation to read, the question it waits on, and the box to write in.
import { div } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle, Textarea, TextareaState } from "gpui-base";
import { appHome, checking, exec, nextCommand, panes, pickFiles, run, setShared, settings, shared, window } from "herdr";
import { Blocks } from "./blocks.js";
import { planOf } from "./changes.js";
import { Chat } from "./chat.js";
import { colors, icon, mono, pressable, programIcon, showing, spinner, target, terminalOf, veil } from "./look.js";
import { columns } from "./text.js";
import { say, spent, subject } from "./words.js";

const MARGIN = 24; // Beside the page, which takes all the room there is.

export class Page {
  constructor(cx) {
    this.chats = new Map();
    this.width = 760; // Until the first drawing tells.
    this.room = { width: 900, height: 600 }; // How large a picture may open.
    this.scroll = ScrollHandle.new();
    this.follow = true; // Stay at the end while it grows.
    this.input = TextareaState.new({ placeholder: say("write") });
    this.input.on("submit", (event, cx) => { if (!event?.shift) this.send(cx); });
    this.input.on("change", (_e, cx) => cx.notify());
    this.input.on("focus", (_e, cx) => { this.writing = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.writing = false; cx.notify(); });
    this.input.on("paste_other", (_e, cx) => this.paste(cx));
    if (checking()) return;
    cx.timer.every(400, (cx) => this.tick(cx));
    cx.timer.every(1000, (cx) => { if (this.seen() && this.chat?.status === "working") cx.notify(); }); // The clock.
    cx.spawn(async (cx) => {
      for (;;) if ((await nextCommand()) === "focus") { this.input.focus(); cx.notify(); }
    });
    this.tick(cx);
  }

  seen() { return window()?.visible !== false && showing() === "page"; }

  tick(cx) {
    if (!this.seen()) { this.away = true; return; }
    if (this.away) { this.away = false; this.input.focus(); } // Back from the terminal: write here again.
    if (this.pick(target())) cx.notify();
    const { chat } = this;
    if (!chat) return;
    // Pictures and text find their height only when they are drawn: stay at the end while they do.
    const tall = this.scroll.content_size().height;
    if (this.follow && tall !== this.tall) { this.tall = tall; this.placed = ""; cx.notify(); }
    if (Date.now() - chat.readAt >= chat.pace()) cx.spawn((cx) => chat.refresh(cx));
  }

  /** Turns to another conversation. What was half written stays with the one it was meant for. */
  pick(address) {
    if (address === (this.chat?.address ?? null)) return false;
    if (this.chat) this.chat.draft = this.input.value();
    if (address && !this.chats.has(address)) this.chats.set(address, new Chat(address));
    this.chat = address ? this.chats.get(address) : null;
    this.input.set_value(this.chat?.draft ?? "");
    this.follow = true;
    this.placed = "";
    for (const gone of [...this.chats.keys()].filter((a) => a !== address).slice(0, Math.max(0, this.chats.size - 8))) this.chats.delete(gone);
    if (this.chat?.agent) this.input.focus();
    return true;
  }

  send(cx) {
    const { chat } = this, text = this.input.value().trim();
    if (!chat || (!text && !chat.files.length)) return;
    if (chat.status === "blocked") { chat.trouble = say("answerFirst"); cx.notify(); return; }
    const { files } = chat;
    chat.files = [];
    this.input.set_value("");
    this.follow = true;
    cx.notify();
    cx.spawn(async (cx) => {
      const sent = await chat.send(text, files);
      if (!sent) { chat.files = files; if (this.chat === chat && !this.input.value()) this.input.set_value(text); else chat.draft ||= text; }
      cx.notify();
    });
  }

  attach(paths, cx) {
    const { chat } = this;
    if (chat) cx.spawn(async (cx) => { for (const path of paths) { await chat.attach(path); cx.notify(); } });
  }

  /** A picture on the clipboard, such as a screenshot. */
  paste(cx) {
    cx.spawn(async (cx) => {
      const path = `${appHome()}/data/quiet/paste-${Date.now()}.png`;
      const script = window()?.platform === "macos"
        ? `mkdir -p "$(dirname "$1")"; osascript -e 'on run a' -e 'set f to open for access (POSIX file (item 1 of a)) with write permission' -e 'write (the clipboard as «class PNGf») to f' -e 'close access f' -e 'end run' "$1"`
        : `mkdir -p "$(dirname "$1")"; { wl-paste -t image/png > "$1" || xclip -selection clipboard -t image/png -o > "$1"; } 2>/dev/null`;
      if ((await exec("sh", ["-c", `${script} && [ -s "$1" ]`, "sh", path])).code === 0) this.attach([path], cx);
    });
  }

  // -- drawing --

  render(cx) {
    const t = colors(), { chat } = this;
    // Herdr draws this anew when another agent is picked: turn to it at once, not at the next look.
    if (this.seen() && target() !== (chat?.address ?? null)) cx.spawn(async (cx) => { await cx.sleep(1); this.tick(cx); });
    return v_flex().id("page").size_full().min_h(0).bg(t.background)
      .on_size_change((size, cx) => {
        const width = Math.max(240, Math.floor(size.width / zoom()) - 2 * MARGIN);
        this.room = { width: Math.floor(size.width / zoom()), height: Math.floor(size.height / zoom()) };
        if (width !== this.width) { this.width = width; cx.notify(); }
        const narrow = width < 540; // The call floats over the page and can't measure it.
        if (narrow !== Boolean(shared("quiet.narrow"))) setShared("quiet.narrow", narrow);
      })
      .on_drop((event, cx) => this.attach(event.paths, cx))
      .child(!chat ? this.nothing(t, say("hello"), say("helloHint"))
        : chat.state === "ready" ? this.conversation(t, cx)
          : chat.state === "loading" ? this.nothing(t, "", say("loading"), true)
            : chat.state === "shell" ? this.nothing(t, say("shell"), "", false, true)
              : this.nothing(t, say(chat.state === "none" ? "noLog" : "unknown"), chat.state === "none" ? say("noLogHint") : "", false, true))
      .when(Boolean(chat?.agent), (el) => el.child(this.bottom(t)));
  }

  nothing(t, title, hint, busy = false, terminal = false) {
    return v_flex().flex_1().min_h(0).items_center().justify_center().gap(10)
      .when(busy, (el) => el.child(spinner(20, t.dim)))
      .when(Boolean(title), (el) => el.child(div().text_size(20).font_medium().text_color(t.foreground).child(title)))
      .when(Boolean(hint), (el) => el.child(div().text_size(13.5).text_color(t.muted).child(hint)))
      .when(terminal, (el) => el.child(this.button(t, "show-terminal", say("openTerminal"), false, () => run("layout.select", { stack: "view", child: "terminals" }))));
  }

  button(t, id, text, strong, action) {
    return h_flex().id(id).h(34).px(14).items_center().rounded(10).cursor_pointer().hover((s) => s.opacity(0.85))
      .bg(strong ? t.accent : t.raised).on_click(action)
      .child(div().text_size(13).font_medium().text_color(strong ? t.accent_foreground : t.foreground).child(text));
  }

  conversation(t, cx) {
    const { chat } = this;
    const all = chat.blocks(), first = Math.max(0, all.length - chat.count), shown = all.slice(first);
    const cwd = terminalOf(chat.address)?.foreground?.cwd ?? panes().find((p) => p.terminal === chat.address)?.cwd ?? "";
    const draw = new Blocks({ chat, t, width: this.width, room: this.room, cwd });
    const row = (el, gap) => h_flex().w_full().flex_none().justify_center().pt(gap).child(div().w(this.width).child(el));
    const rows = [];
    if (first > 0 || chat.record?.cut) {
      rows.push(row(h_flex().w_full().justify_center().child(first > 0
        ? this.button(t, "earlier", say("earlier"), false, (_e, cx) => { chat.count += 40; this.follow = false; cx.notify(); })
        : div().text_size(12).text_color(t.dim).child(say("cutOff"))), 18));
    }
    if (!all.length && !chat.waiting.length) rows.push(row(v_flex().pt(120).items_center().gap(12)
      .child(programIcon(t, chat.agent?.program, 34))
      .child(div().text_size(20).font_medium().text_color(t.foreground).child(say("hello"))), 0));
    shown.forEach((block, n) => {
      const before = shown[n - 1]?.kind;
      const gap = n === 0 ? 24 : block.kind === "user" ? 34 : before === "user" ? 22 : block.kind === "notice" ? 14 : 16;
      rows.push(row(draw.draw(block, cx), gap));
    });
    chat.waiting.forEach((one, n) => rows.push(row(draw.sent(one, n), 30)));
    if (chat.status === "working") rows.push(row(this.working(t, draw, all), 18));
    rows.push(div().h(26).flex_none());
    this.keepEnd(rows.length, `${rows.length}:${chat.madeAt}:${all.at(-1)?.text?.length ?? 0}:${chat.waiting.length}:${chat.address}`);
    return div().relative().flex_1().min_h(0)
      .child(v_flex().id(`talk-${chat.address}`).size_full().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll)
        .on_scroll_wheel((event, cx) => this.wheeled(event, cx)).children(rows))
      .when(!this.follow, (el) => el.child(h_flex().absolute().bottom(8).left(0).w_full().justify_center()
        .child(h_flex().id("to-end").h(32).px(13).gap(6).items_center().rounded_full().cursor_pointer().bg(t.popover).border(1).border_color(t.border).shadow_md()
          .on_click((_e, cx) => { this.follow = true; this.placed = ""; cx.notify(); })
          .child(icon("down", 13, t.muted)).child(div().text_size(12.5).text_color(t.foreground).child(say("bottom"))))));
  }

  keepEnd(rows, now) {
    if (!this.follow || this.placed === now) return;
    this.placed = now;
    this.scroll.scroll_to_item(rows - 1);
  }

  wheeled(_event, cx) {
    cx.spawn(async (cx) => {
      await cx.sleep(60);
      const end = this.scroll.offset().y + this.scroll.viewport_size().height >= this.scroll.content_size().height - 40;
      if (end !== this.follow) { this.follow = end; cx.notify(); }
    });
  }

  working(t, draw, all) {
    const { chat } = this;
    const items = all.filter((b) => b.kind === "work").at(-1)?.items ?? [];
    const now = draw.now(items), since = chat.agent?.since;
    return h_flex().w_full().gap(10).items_center()
      .child(div().size(9).flex_none().rounded_full().bg(t.working).loop("opacity", { from: 0.35, to: 1, period: 1500 }))
      .child(div().min_w(0).truncate().text_size(13.5).text_color(t.muted).child(now ? say("running", say("working"), now) : say("working")))
      .when(Boolean(since), (el) => el.child(div().flex_none().text_size(12.5).text_color(t.dim).child(spent(Math.max(0, Math.floor((Date.now() - since) / 1000))))));
  }

  bottom(t) {
    const { chat } = this;
    const plan = chat.status === "working" || chat.status === "blocked" ? planOf((chat.log?.entries ?? []).slice(-60).flatMap((e) => e.items ?? [])) : null;
    return h_flex().w_full().flex_none().justify_center().pb(18)
      .child(v_flex().w(this.width).gap(10)
        .when(Boolean(plan), (el) => el.child(this.plan(t, plan)))
        .when(Boolean(chat.question), (el) => el.child(this.question(t, chat.question)))
        .when(Boolean(chat.trouble), (el) => el.child(h_flex().px(14).py(9).gap(9).items_center().rounded(11).bg(veil(t.ansi1, 0.13))
          .child(div().flex_1().min_w(0).text_size(13).line_height("20px").text_color(t.foreground).child(chat.trouble))
          .child(pressable(t, "ok", "x", say("done"), (cx) => { chat.trouble = ""; cx.notify(); }, { size: 24, mark: 12 }))))
        .child(this.box(t)));
  }

  plan(t, plan) {
    const { chat } = this, on = chat.open.has("plan"), done = plan.filter((p) => p.state === "completed").length;
    const now = plan.find((p) => p.state === "in_progress") ?? plan.find((p) => p.state !== "completed");
    return v_flex().w_full().rounded(13).bg(t.surface).border(1).border_color(t.border).overflow_hidden()
      .child(h_flex().id("plan").h(36).px(13).gap(9).items_center().cursor_pointer().hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => { if (!chat.open.delete("plan")) chat.open.add("plan"); cx.notify(); })
        .child(icon("list", 15, t.muted))
        .child(div().flex_none().text_size(12.8).font_medium().text_color(t.foreground).child(`${say("plan")} ${done}/${plan.length}`))
        .child(div().flex_1().min_w(0).truncate().text_size(12.8).text_color(t.muted).child(on ? "" : now?.text ?? ""))
        .child(icon(on ? "down" : "right", 12, t.dim)))
      .when(on, (el) => el.child(v_flex().px(13).pb(10).gap(3).children(plan.map((p) => h_flex().gap(9).items_start()
        .child(div().mt(3).child(p.state === "completed" ? icon("check", 14, t.done) : p.state === "in_progress" ? spinner(14, t.working) : icon("empty", 14, t.dim)))
        .child(div().flex_1().min_w(0).text_size(13).line_height("21px").text_color(p.state === "completed" ? t.dim : t.foreground).child(p.text))))));
  }

  question(t, question) {
    const { chat } = this, name = chat.agent?.program.name ?? "";
    const choices = question.options.length ? question.options : question.yesNo ? [{ key: "y", text: say("yes") }, { key: "n", text: say("no") }] : [];
    const lines = question.text ? question.text.split("\n") : [], asks = /[?？]$/.test(lines.at(-1) ?? "") ? lines.pop() : "", title = say(question.kind === "question" ? "question" : "permission", subject(name));
    const press = (key) => (_e, cx) => { cx.spawn(async (cx) => { await chat.answer(key, cx); cx.notify(); }); };
    return v_flex().w_full().p(16).gap(12).rounded(16).bg(t.surface).border(1).border_color(veil(t.blocked, 0.55)).shadow_md()
      .child(h_flex().gap(9).items_center().child(div().size(8).flex_none().rounded_full().bg(t.blocked))
        .child(div().text_size(13.5).font_medium().text_color(t.foreground).child(title)))
      .when(lines.length > 0, (el) => el.child(div().px(12).py(9).rounded(10).bg(t.background).border(1).border_color(t.border)
        .text_size(12.5).line_height("20px").font_family(mono()).text_color(t.foreground).child(lines.slice(-7).join("\n"))))
      .when(Boolean(asks), (el) => el.child(div().text_size(13.5).line_height("20px").text_color(t.foreground).child(asks)))
      .child(v_flex().w_full().gap(6).children(choices.map(({ key, text }, n) => ({ key, text, picked: question.pointed ? key === question.pointed : !n })).map(({ key, text, picked }) => h_flex().id(`choice-${key}`).w_full().min_h(38).px(12).py(7).gap(11).items_center().rounded(10).cursor_pointer()
        .bg(t.raised).hover((s) => s.bg(t.selected)).on_click(press(key))
        .child(h_flex().size(21).flex_none().items_center().justify_center().rounded(6).bg(picked ? t.accent : t.surface)
          .child(div().text_size(11.5).font_medium().text_color(picked ? t.accent_foreground : t.muted).child(question.options.length ? key : key.toUpperCase())))
        .child(div().flex_1().min_w(0).text_size(13.5).line_height("20px").text_color(t.foreground).child(text)))))
      .child(h_flex().id("elsewhere").cursor_pointer().on_click(() => run("layout.select", { stack: "view", child: "terminals" }))
        .child(div().text_size(12.3).text_color(t.dim).hover((s) => s.text_color(t.foreground)).child(say("other_answer"))));
  }

  box(t) {
    const { chat } = this, { agent } = chat;
    const text = this.input.value(), ready = Boolean(text.trim() || chat.files.length), working = chat.status === "working";
    const stops = working && !ready;
    const rows = Math.min(9, text.split("\n").reduce((n, line) => n + Math.max(1, Math.ceil(columns(line) * 7.9 / (this.width - 40))), 0));
    return v_flex().id("write").w_full().rounded(22).bg(t.surface).border(1).border_color(this.writing ? t.input : t.border).shadow_md()
      .on_click(() => this.input.focus())
      .when(chat.files.length > 0, (el) => el.child(h_flex().px(14).pt(12).gap(7).flex_wrap().children(chat.files.map((file, n) =>
        h_flex().h(30).pl(10).pr(4).gap(7).items_center().rounded(9).bg(t.raised)
          .child(icon("file", 14, t.muted)).child(div().max_w(200).truncate().text_size(12.5).text_color(t.foreground).child(file.name))
          .child(pressable(t, `drop-${n}`, "x", "", (cx) => { chat.files = chat.files.filter((f) => f !== file); cx.notify(); }, { size: 22, mark: 11 }))))))
      .child(div().w_full().flex_none().h(20 + 23 * rows)
        .child(Textarea.new(this.input).size_full().px(18).pt(15).pb(4).border_0().bg(veil(t.surface, 0)).text_size(15).line_height("23px").text_color(t.foreground)))
      .child(h_flex().h(46).pl(10).pr(9).pb(4).gap(6).items_center()
        .child(pressable(t, "attach", "plus", say("attach"), (cx) => cx.spawn(async (cx) => {
          const found = await pickFiles({ multiple: true });
          if (found?.length) this.attach(found, cx);
        }), { size: 32, mark: 18, round: 16 }))
        .child(h_flex().h(28).px(9).gap(7).items_center().rounded(9)
          .child(programIcon(t, agent.program, 14))
          .child(div().max_w(260).truncate().text_size(12.3).text_color(t.muted).child([modelName(chat.log?.model) || agent.program.name, chat.on].filter(Boolean).join(" · "))))
        .child(div().flex_1())
        .child(pressable(t, "call", "phone", say("call"), () => run("callbar.toggle"), { size: 34, mark: 17, round: 17 }))
        .child(pressable(t, "send", stops ? "stop" : "send", say(stops ? "stop" : "send"), (cx) => {
          if (!stops) this.send(cx);
          else cx.spawn(async (cx) => { await chat.stop(); cx.notify(); });
        }, { size: 34, mark: stops ? 18 : 17, round: 17, bg: ready || stops ? t.accent : t.raised, color: ready || stops ? t.accent_foreground : t.dim })));
  }
}

const zoom = () => Number(settings().zoom) || 1;

/** `claude-opus-4-5-20251101` as people say it: Opus 4.5. */
function modelName(model) {
  if (!model) return "";
  const claude = /^claude-(?:(\d+)(?:-(\d+))?-)?([a-z]+)(?:-(\d+)(?:-(\d{1,2}))?)?(?:-\d{8})?(?:\[.*\])?$/.exec(model);
  if (claude) return [claude[3][0].toUpperCase() + claude[3].slice(1), [claude[4] ?? claude[1], claude[5] ?? claude[2]].filter(Boolean).join(".")].filter(Boolean).join(" ");
  return model.replace(/^gpt/i, "GPT").replace(/^gemini-/i, "Gemini ").replace(/-(?=[a-z])/g, " ");
}
