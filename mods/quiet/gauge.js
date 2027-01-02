// How full a conversation is and how much of its plan is used up: a small ring for each in the box to
// write in, and what they stand for in a card, while the pointer rests there.
import { div, PathBuilder } from "gpui-kit";
import { h_flex, v_flex, HoverCard } from "gpui-base";
import { terminalOf, veil } from "./look.js";
import { ago, lasts, say } from "./words.js";

const STALE = 5 * 60000, SOON = 60000; // How old what a plan's program said may get, and how old while it is looked at.
const DAY = 1440;

/** How much a model holds, as an agent's program said. @type {Map<string, number>} */
const sizes = new Map();

export class Gauge {
  constructor(chat) {
    this.chat = chat;
    this.kind = null; // The agent that all of this is about. Another one can be started in its terminal.
    this.anew();
  }

  anew() {
    this.shown = null; // What the screen says of the context.
    this.shownAt = 0;
    this.plan = null; // { name, limits }
    this.planAt = 0;
    this.askedAt = 0;
    this.askedFor = null;
    this.worked = false;
    this.asking = null; // The question on its way to the plan's program. An answer to an older one is for another agent.
  }

  get going() { return this.asking !== null; }

  /** Says which agent this is about. Another one has a plan of its own. */
  of(kind) {
    if (kind === this.kind) return;
    if (this.kind) this.anew();
    this.kind = kind;
  }

  /** Another conversation begins. With the same agent, the plan is still the same. */
  forget() {
    this.shown = null;
    this.shownAt = 0;
  }

  get model() { return this.chat.log?.model ?? null; }
  get key() { return [this.chat.on ?? "", this.chat.kind?.key, this.model].join("|"); }

  /** What stands beside another conversation is on the same plan. */
  get first() { return this.chat.main?.gauge ?? this; }

  /** Looks for what is new. Says whether the screen told something. */
  async look(cx) {
    const { chat, first } = this, { kind } = chat;
    if (!kind || chat.state !== "ready") return false;
    if (first.due()) cx.spawn((cx) => first.ask(cx));
    if (!kind.fills || Date.now() - this.shownAt < 4000) return false;
    this.shownAt = Date.now();
    let found = null;
    try { found = kind.fills(await chat.read()); } catch { return false; }
    if (!found || JSON.stringify(found) === JSON.stringify(this.shown)) return false; // Something may stand over it for a moment.
    this.shown = found;
    return true;
  }

  // -- the plan --

  /** What was said last of the plan, by its program or in the record. */
  get told() {
    const { chat } = this, noted = chat.kind?.noted?.(chat.log);
    return noted && noted.at > this.planAt ? noted : this.plan ? { plan: this.plan, at: this.planAt } : null;
  }

  due() {
    const { chat, told } = this, now = Date.now(), working = chat.status === "working";
    const ended = this.worked && !working;
    this.worked = working;
    if (!chat.kind?.tells || this.going) return false;
    const last = Math.max(this.askedAt, told?.at ?? 0), unsized = (chat.kind.guess || !chat.log?.context?.window) && !sizes.has(this.key);
    return now - last > STALE || (ended && now - last > SOON) || (unsized && this.model !== this.askedFor && now - this.askedAt > 5000)
      || Boolean(told?.plan.limits.some((one) => one.resets && one.resets < now && one.resets > last));
  }

  async ask(cx) {
    const { chat, model, key } = this;
    if (this.going || chat.kind !== this.kind) return; // Another agent is there, and its record is still looked for.
    const mine = this.asking = {};
    this.askedAt = Date.now();
    this.askedFor = model;
    try {
      const { size, plan } = await chat.kind.tells(terminalOf(chat.address), model, sizes.has(key));
      if (this.asking !== mine) return;
      if (size) sizes.set(key, size);
      if (plan !== undefined) { this.plan = plan?.limits.length ? plan : null; this.planAt = Date.now(); }
    } catch { /* What was known stays, and says how old it is. */ } finally { if (this.asking === mine) this.asking = null; }
    cx.notify();
  }

  /** It is looked at: then it should be right. */
  rest(cx) {
    const { first } = this;
    if (first.chat.kind?.tells && Date.now() - Math.max(first.askedAt, first.told?.at ?? 0) > SOON) cx.spawn((cx) => first.ask(cx));
  }

  // -- the context --

  /** @returns {{ share: number, used: number | null, size: number | null, guessed: boolean } | null} */
  get context() {
    const { kind, log } = this.chat, { shown } = this, own = log?.context;
    if (!kind) return null;
    let used = shown?.used ?? own?.used ?? null, size = sizes.get(this.key) ?? shown?.size ?? (kind.guess ? null : own?.window) ?? null;
    let guessed = false;
    if (kind.guess && used && (!size || used > size)) { size = kind.guess(used, this.first.askedAt > 0 && !this.first.going, this.model); guessed = Boolean(size); }
    const share = shown?.share ?? (used !== null && size ? used / size : null);
    if (share === null) return null;
    if (used === null && size) used = Math.round(share * size);
    return { share: Math.min(1, share), used, size, guessed };
  }
}

// -- drawing --

const color = (t, share) => (share >= 0.95 ? t.ansi1 : share >= 0.8 ? t.blocked : t.muted);

/** A part of a circle, from the top on. */
function arc(at, radius, width, share, paint) {
  const path = PathBuilder.stroke(width).move_to(at, at - radius), end = 2 * Math.PI * Math.min(share, 0.9999);
  if (share > 0.5) path.arc_to(radius, radius, 0, false, true, at, at + radius);
  path.arc_to(radius, radius, 0, false, true, at + radius * Math.sin(end), at - radius * Math.cos(end));
  return globalThis.window.paint_path(path.build(), paint).absolute().top(0).left(0).size_full();
}

/** Rings, one in the other, the outer one first. */
function dial(t, shares) {
  const SIZE = 18, WIDTH = shares.length > 1 ? 2 : 2.4;
  return div().relative().size(SIZE).flex_none().children(shares.flatMap((share, n) => {
    const radius = SIZE / 2 - WIDTH / 2 - 0.5 - n * (WIDTH + 1.4);
    return [arc(SIZE / 2, radius, WIDTH, 1, veil(t.foreground, 0.15)), ...(share > 0.004 ? [arc(SIZE / 2, radius, WIDTH, Math.max(0.03, share), color(t, share))] : [])];
  }));
}

const percent = (share) => `${share > 0 && share < 0.01 ? "<1" : Math.round(share * 100)}%`;
/** 84,210 is 84k. */
export const short = (n) => (n < 1000 ? String(n) : n < 999500 ? `${Math.round(n / 1000)}k` : `${(n / 1e6).toFixed(1).replace(/\.0$/, "")}M`);

/** What a limit is called: by how long it runs, and what it is for. */
const nameOf = ({ minutes, of }) => [of, minutes === 7 * DAY ? say("weekly") : minutes % DAY ? say("hours", Math.round(minutes / 60)) : say("days", minutes / DAY)].filter(Boolean).join(" · ");

function row(t, name, share, more) {
  return v_flex().w_full().gap(6)
    .child(h_flex().w_full().gap(12).child(div().flex_1().min_w(0).truncate().text_size(12.8).text_color(t.foreground).child(name))
      .child(div().flex_none().text_size(12.8).font_medium().text_color(share >= 0.8 ? color(t, share) : t.foreground).child(say("used", percent(share)))))
    .child(div().w_full().h(4).rounded_full().bg(veil(t.foreground, 0.12)).child(div().h_full().w(`${Math.max(share > 0 ? 2 : 0, share * 100)}%`).rounded_full().bg(color(t, share))))
    .when(Boolean(more), (el) => el.child(div().text_size(11.8).text_color(t.dim).child(more)));
}

function hover(t, gauge, id, name, shares, rows) {
  return HoverCard.new(`${id}-${gauge.chat.address}`).anchor("bottom_right").open_delay(100).close_delay(120)
    .trigger(h_flex().id(id).size(30).flex_none().items_center().justify_center().rounded(9).hover((s) => s.bg(t.hover)).accessibility_label(name)
      .on_hover((over, cx) => { if (over) gauge.rest(cx); }).child(dial(t, shares)))
    .content(v_flex().w(248).mb(6).p(14).gap(13).rounded(13).bg(t.popover).border(1).border_color(t.border).shadow_lg().children(rows));
}

/** The rings that have something to say. */
export function rings(t, gauge, withPlan) {
  const { context } = gauge, told = withPlan ? gauge.told : null, out = [], now = Date.now();
  if (told?.plan.limits.length) {
    // One that has run out since then begins anew.
    const limits = told.plan.limits.map((one) => (one.resets && one.resets < now ? { ...one, share: 0, resets: null } : one));
    const model = gauge.model ?? gauge.chat.kind?.usual ?? "", ours = limits.filter((one) => !one.only || one.only.test(model));
    const most = (some) => (some.length ? [Math.max(...some.map((one) => one.share))] : []);
    const shares = [...most(ours.filter((one) => one.minutes > DAY)), ...most(ours.filter((one) => one.minutes <= DAY))];
    if (shares.length) {
      out.push(hover(t, gauge, "plan-ring", say("quota"), shares, [
        h_flex().w_full().gap(12).child(div().flex_1().text_size(12).font_medium().text_color(t.muted).child(told.plan.name ? say("planOf", told.plan.name) : say("quota")))
          .child(div().flex_none().text_size(11.5).text_color(t.dim).child(now - told.at < SOON ? say("checkedNow") : say("checked", ago(now - told.at)))),
        ...limits.slice(0, 8).map((one) => row(t, nameOf(one), one.share, one.resets ? say("resets", lasts(one.resets - now)) : "")),
      ]));
    }
  }
  if (context) {
    const { used, size, share, guessed } = context;
    const more = used !== null && size ? say("tokensOf", short(used), short(size)) : used !== null ? say("tokens", short(used)) : "";
    out.push(hover(t, gauge, "context-ring", say("context"), [share], [row(t, say("context"), share, [more, guessed ? say("guessed") : ""].filter(Boolean).join(" · "))]));
  }
  return out;
}
