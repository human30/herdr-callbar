// The page: a conversation to read, the question it waits on, and the box to write in. A question on
// the way, /btw, opens another one beside it.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, nextCommand, run, setShared, settings, shared, terminals, window } from "herdr";
import { Beside, beside, live, standing } from "./beside.js";
import { Chat } from "./chat.js";
import { Column, MARGIN } from "./column.js";
import { colors, icon, pressable, showing, spinner, target, terminalOf } from "./look.js";
import { say } from "./words.js";

const ASIDE = /^\/(?:btw|side)(?:\s+([\s\S]*))?$/;
const NARROW = 760; // Where two conversations have no room side by side, the one that was opened is shown.

export class Page extends Column {
  constructor(cx) {
    super(cx);
    this.chats = new Map();
    this.sides = new Map(); // What stands beside a conversation, by its address.
    this.lost = new Map(); // What stands beside none any more, and since when.
    this.aside = new Aside(cx, this);
    if (checking()) return;
    cx.timer.every(400, (cx) => this.tick(cx));
    cx.timer.every(1000, (cx) => { if (this.seen() && [this.chat, this.side()].some((chat) => chat?.status === "working")) cx.notify(); }); // The clock.
    cx.spawn(async (cx) => {
      for (;;) if ((await nextCommand()) === "focus") { this.input.focus(); cx.notify(); }
    });
    this.tick(cx);
  }

  seen() { return window()?.visible !== false && showing() === "page"; }

  tick(cx) {
    this.sweep();
    if (!this.seen()) { this.away = true; return; }
    const back = this.away;
    this.away = false;
    if (this.pick(target())) cx.notify();
    if (back) (this.side() ? this.aside : this).input.focus(); // Back from the terminal: write here again.
    if (this.chat) this.look(cx);
    if (this.aside.turned(this.side())) cx.notify();
    if (this.aside.chat) this.aside.look(cx);
  }

  /** Turns to another conversation. */
  pick(address) {
    if (address === (this.chat?.address ?? null)) return false;
    if (address && !this.chats.has(address)) this.chats.set(address, new Chat(address));
    this.turn(address ? this.chats.get(address) : null);
    for (const gone of [...this.chats.keys()].filter((a) => a !== address && !this.sides.has(a)).slice(0, Math.max(0, this.chats.size - 8))) this.chats.delete(gone);
    if (this.chat?.agent) this.input.focus();
    return true;
  }

  // -- the one beside --

  /** What stands beside the conversation that is shown. It is known by its terminal, so it is found again
   * after Herdr was closed. */
  side() {
    const { chat } = this;
    if (!chat) return null;
    const open = this.sides.get(chat.address);
    if (open && !open.gone) return open;
    this.sides.delete(chat.address);
    const [terminal] = standing(terminals(), chat.address);
    if (!terminal) return null;
    const found = new Beside(chat, terminal);
    this.sides.set(chat.address, found);
    return found;
  }

  /** Ends what stands beside a conversation that is gone. */
  sweep() {
    const all = terminals(), now = Date.now();
    for (const one of all) {
      const of = beside(one);
      if (!of || !live(one)) continue;
      if (live(all.find((other) => other.address === of))) this.lost.delete(one.address);
      else if (!this.lost.has(one.address)) this.lost.set(one.address, now);
      else if (now - this.lost.get(one.address) > 15000) { this.lost.delete(one.address); run("terminal.kill", { terminal: one.address }); }
    }
  }

  send(cx) {
    const { chat } = this, asked = ASIDE.exec(this.input.value().trim());
    if (!chat || !asked) { super.send(cx); return; }
    if (!chat.place) { chat.trouble = say("besideFirst"); cx.notify(); return; }
    const { files } = chat;
    if (this.side()?.quit) this.side().end();
    const open = this.side() ?? new Beside(chat);
    chat.files = [];
    this.input.set_value("");
    this.sides.set(chat.address, open);
    this.aside.turned(open);
    open.files.push(...files);
    if (asked[1]?.trim() || files.length) { this.aside.input.set_value(asked[1] ?? ""); this.aside.send(cx); } else this.aside.open(cx);
    this.aside.input.focus();
    cx.notify();
  }

  close(cx) {
    this.side()?.end();
    this.aside.turned(null);
    this.input.focus();
    cx.notify();
  }

  // -- drawing --

  render(cx) {
    const t = colors(), { chat } = this, side = this.side(), { width } = this.room;
    // Herdr draws this anew when another agent is picked: turn to it at once, not at the next look.
    if (this.seen() && target() !== (chat?.address ?? null)) cx.spawn(async (cx) => { await cx.sleep(1); this.tick(cx); });
    this.aside.turned(side);
    const both = Boolean(side) && width >= NARROW, part = both ? Math.min(640, Math.round(width * 0.42)) : width, right = onRight();
    const beside = side ? v_flex().id("beside").h_full().min_h(0).w(part).flex_none().child(this.aside.draw(t, cx, part)) : null;
    const main = !chat ? this.nothing(t, say("hello"), say("helloHint")) : this.draw(t, cx, both ? width - part - 1 : width);
    const line = () => div().w(1).h_full().flex_none().bg(t.border);
    return h_flex().id("page").size_full().min_h(0).bg(t.background)
      .on_size_change((size, cx) => {
        const room = { width: Math.floor(size.width / zoom()), height: Math.floor(size.height / zoom()) };
        if (room.width !== this.room.width) cx.notify();
        this.room = this.aside.room = room;
        const narrow = room.width - 2 * MARGIN < 540; // The call floats over the page and can't measure it.
        if (narrow !== Boolean(shared("quiet.narrow"))) setShared("quiet.narrow", narrow);
      })
      .children(!beside ? [main] : !both ? [beside] : right ? [main, line(), beside] : [beside, line(), main]);
  }
}

/** The one that stands beside. */
class Aside extends Column {
  constructor(cx, page) {
    super(cx, "besideWrite");
    this.calls = false; // A call is with the agent that has the focus.
    this.page = page;
  }

  /** Turns to what stands beside now. Says whether that is another one. */
  turned(chat) {
    if (chat === this.chat) return false;
    this.turn(chat);
    return true;
  }

  send(cx) {
    const asked = ASIDE.exec(this.input.value().trim());
    if (asked) this.input.set_value(asked[1] ?? "");
    this.open(cx);
    super.send(cx);
  }

  open(cx) {
    const { chat } = this;
    if (chat && !chat.opened) cx.spawn((cx) => chat.openUp(cx).catch(() => {}).then(() => cx.notify()));
  }

  draw(t, cx, width) {
    return v_flex().size_full().min_h(0).child(this.head(t)).child(super.draw(t, cx, width))
      .when(this.chat.quit, (el) => el.child(div().flex_none().px(MARGIN).py(18).text_size(12.5).text_color(t.dim).child(say("besideOver"))));
  }

  head(t) {
    const { chat } = this, right = onRight();
    return h_flex().mt(shared("callbar.over") ? 66 : 0).h(42).flex_none().pl(MARGIN).pr(10).gap(8).items_center().border_b(1).border_color(t.border)
      .child(icon("chat", 14, t.muted))
      .child(div().flex_none().text_size(13).font_medium().text_color(t.foreground).child("btw"))
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(say("besideHint")))
      .when(Boolean(terminalOf(chat.address)), (el) => el.child(pressable(t, "peek", "terminal", say("openTerminal"), () => run("terminal.peek", { terminal: chat.address }), { size: 28, mark: 14 })))
      .when(this.page.room.width >= NARROW, (el) => el.child(pressable(t, "swap", right ? "side" : "panel", say("swap"), (cx) => { putRight(!right); cx.notify(); }, { size: 28, mark: 15 })))
      .child(pressable(t, "shut", "x", say("closeBeside"), (cx) => this.page.close(cx), { size: 28, mark: 13 }));
  }

  /** Before there is anything to read. */
  start(t) {
    const { chat } = this;
    return v_flex().w_full().pt(90).items_center().gap(12)
      .when(chat.opening, (el) => el.child(spinner(18, t.dim)))
      .child(div().text_size(13.5).text_color(t.muted).child(say(chat.opening ? "besideOpens" : "besideAsk")));
  }
}

const zoom = () => Number(settings().zoom) || 1;

// On which side it stands is the reader's to say, and stays so.
let kept = null;
function onRight() {
  if (kept === null) try { kept = localStorage.getItem("quiet.beside") === "right"; } catch { kept = false; }
  return kept;
}
function putRight(right) {
  kept = right;
  try { localStorage.setItem("quiet.beside", right ? "right" : "left"); } catch { /* It holds until Herdr is closed. */ }
}
