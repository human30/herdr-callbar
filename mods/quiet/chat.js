// One conversation: its record read as it grows, what was sent and has not shown up there yet, and
// the question it stopped at.
import { hc } from "herdr";
import { agentOf, open } from "./agents/index.js";
import { machineOf, onWindows } from "./source.js";
import { onScreen } from "./talk.js";
import { gather } from "./changes.js";
import { asked } from "./screen.js";
import { everyone, terminalOf } from "./look.js";
import { Gauge } from "./gauge.js";
import { note } from "./states.js";
import { say } from "./words.js";

const bare = (text) => text.replace(/\s+/g, " ").trim();

/** Runs hc and gives its answer, or throws hc's own sentence on what is wrong. */
export async function core(args) {
  const done = await hc(args);
  if (done.code === 0) { try { return JSON.parse(done.stdout || "{}"); } catch { return {}; } }
  let told = done.stderr.trim().split("\n").pop() ?? "";
  try { told = JSON.parse(told).error.message; } catch { /* Not JSON: say it as it stands. */ }
  throw new Error(told.slice(0, 240));
}

/** A conversation in plain words: what was said, without the work in between. */
export function written(entries, name) {
  const out = [];
  let last = "";
  const says = (who, text) => { if (who !== last) out.push(`## ${who}`); last = who; out.push(text.trim()); };
  for (const { kind, text, answer } of entries) {
    if (kind === "user" && text?.trim()) says(say("me"), text);
    if ((kind === "assistant" || kind === "question") && text?.trim()) says(name, text);
    if (kind === "question" && answer) says(say("me"), answer);
  }
  return out.join("\n\n");
}

export class Chat {
  constructor(address) {
    this.address = address;
    this.on = machineOf(address);
    this.log = null; // What the record says so far.
    this.state = "loading"; // loading, ready, none (no record found), unknown (an agent not known here), shell
    this.waiting = []; // Sent from here, not in the record yet.
    this.question = null;
    this.trouble = "";
    this.draft = "";
    this.files = [];
    this.back = null; // What was refused and stands in the box again: { text, files }
    this.count = 30; // How many blocks are drawn, from the end.
    this.open = new Set(); // What was unfolded.
    this.paints = new Map(); // Code that has its colors.
    this.readAt = 0;
    this.lookedAt = 0;
    this.doubted = 0;
    this.gauge = new Gauge(this); // How full it is, and what is left of the plan.
    this.others = new Set(); // Records that look like this one's, and are known to belong elsewhere.
  }

  /** What was said, as it is shown. */
  get entries() { return this.log?.entries ?? []; }

  get agent() { return everyone().find((a) => a.address === this.address) ?? null; }
  get status() { return this.agent?.status ?? null; }
  get busy() { return this.status === "working" || this.waiting.length > 0; }

  /** How long to wait between two looks, in ms: short while something happens, long when nothing does. */
  pace() {
    const soon = this.busy || this.status === "blocked" || this.state === "loading";
    return (soon ? 800 : 3000) * (onWindows(this.on) ? 3 : this.on ? 2 : 1); // PowerShell takes a while to start.
  }

  async refresh(cx) {
    if (this.reading) return;
    this.reading = true;
    try {
      const { kind } = this.gauge, changed = await this.look() || kind !== this.gauge.kind;
      const asked = await this.ask(), filled = await this.gauge.look(cx);
      if (changed || asked || filled) cx.notify();
    } finally {
      this.reading = false;
      this.readAt = Date.now();
    }
  }

  async look() {
    const terminal = terminalOf(this.address);
    const kind = agentOf(terminal);
    const before = this.state;
    if (!terminal || (!kind && !this.agent)) { this.state = "shell"; return before !== this.state; }
    if (!kind) { this.state = "unknown"; return before !== this.state; }
    this.gauge.of(kind);
    const pid = terminal.foreground?.pid;
    // Another program runs here now. It may go on with the same conversation, or have none yet.
    const replaced = Boolean(this.record) && (kind !== this.kind || Boolean(pid && this.pid && pid !== this.pid));
    // Another conversation can take over in the same terminal, so the record is looked up again.
    if (!this.record || replaced || pid !== this.pid || Date.now() - this.lookedAt > (onWindows(this.on) ? 15000 : 6000)) {
      this.lookedAt = Date.now();
      let place = null;
      try { place = await this.find(terminal, kind, replaced); } catch (error) {
        if (replaced) { this.forget(); this.state = "none"; }
        return this.fail(error) || before !== this.state;
      }
      if (replaced && (place !== this.place || kind !== this.kind)) this.forget();
      if (place) this.pid = pid;
      if (place && (place !== this.place || kind !== this.kind)) {
        this.begin(place, kind);
      } else if (!place && !this.record) {
        this.state = "none";
        return before !== this.state;
      }
    }
    let lines;
    try {
      lines = await this.record.more();
      if (this.record.anew) { this.begin(this.place, kind); lines = await this.record.more(); }
    } catch (error) { return this.fail(error); }
    const revision = this.log.revision;
    for (const line of lines) this.log.feed(line);
    const waited = this.waiting.length;
    this.settle();
    const failed = this.trouble && this.unread;
    if (failed) { this.trouble = ""; this.unread = false; }
    this.state = "ready";
    // A database gives its last rows twice, so it is the conversation that says whether it changed.
    const grown = this.log.rows ? revision !== this.log.revision : lines.length > 0;
    return grown || before !== this.state || waited !== this.waiting.length || Boolean(failed);
  }

  /** The record of the conversation that is open. Where an agent leaves no sure sign of which one that
   * is, it is the one whose words stand on the terminal's screen. The one that was open until now has
   * the first say, unless its program was replaced. */
  async find(terminal, kind, replaced = false) {
    const found = (await kind.find(terminal)).filter(({ place }) => !this.others.has(place));
    if (!found.length || found[0].sure && found.length === 1) return found[0]?.place ?? null;
    const now = !replaced && kind === this.kind && this.record ? this.place : null;
    const screen = await this.read(200);
    if (now && (onScreen(this.log, screen) || Date.now() - this.doubted < 30000)) return now;
    this.doubted = Date.now();
    const others = found.map((one) => one.place).filter((place) => place !== now);
    const seen = await Promise.all(others.map(async (place) => {
      const log = kind.log();
      try { for (const line of await open(kind, place, this.on, true).more()) log.feed(line); } catch { return 0; }
      return onScreen(log, screen);
    }));
    const most = Math.max(0, ...seen), best = most > 0 ? others[seen.indexOf(most)] : null;
    return best ?? now ?? found.find((one) => one.sure)?.place ?? null;
  }

  /** Lets go of a conversation whose program is gone, and of all that was known from it. What was written
   * here and not sent yet stays. */
  forget() {
    this.place = this.kind = this.record = this.log = this.pid = null;
    this.made = this.madeFor = this.madeAt = null;
    this.open.clear();
    this.paints.clear();
    this.count = 30;
    for (const one of this.waiting) one.after = 0; // It counted what was said in the old one.
    this.gauge.forget();
  }

  begin(place, kind) {
    this.place = place;
    this.kind = kind;
    this.record = open(kind, place, this.on);
    this.log = kind.log();
  }

  /** What stands on the terminal's screen, and so many lines above it. */
  async read(above = 0) {
    return String((await core(["read", "--json", "--lines", String(above), "--", this.address])).text ?? "");
  }

  fail(error) {
    const text = say("unread", error instanceof Error ? error.message : String(error));
    if (text === this.trouble) return false;
    this.trouble = text;
    this.unread = true;
    return true;
  }

  /** Lets go of what was sent once the record has it. */
  settle() {
    const said = this.entries.filter((e) => e.kind === "user");
    this.waiting = this.waiting.filter((one) => {
      const there = said.slice(one.after).some((e) => bare(e.text).startsWith(bare(one.text).slice(0, 200)));
      const old = one.sent && Date.now() - one.sent > (this.status === "working" ? 600000 : 20000);
      return !there && !old;
    });
  }

  async ask() {
    if (this.pressing) return false;
    const terminal = terminalOf(this.address), kind = agentOf(terminal);
    let screen = null, turned = false;
    if (this.agent?.untold) { // It doesn't say how it is doing. Its screen does.
      try { screen = await this.read(); } catch { return false; }
      turned = note(this.address, kind.state(screen, terminal.title ?? ""), true);
    }
    if (this.status !== "blocked") {
      const had = this.question;
      this.question = null;
      return Boolean(had) || turned;
    }
    if (screen === null) try { screen = await this.read(); } catch { return false; }
    const last = this.entries.at(-1); // One that doesn't say what it waits for may have asked in its record.
    const found = asked(screen, kind, terminal?.report?.kind || (last?.kind === "question" && !last.answered ? "question" : ""));
    const same = this.question?.mark === found.mark;
    if (!same) this.question = found;
    return !same || turned;
  }

  /** Presses an answer, but only if the question is still the one that was shown. A screen takes a
   * moment to change, so enter follows only where the pointer is seen to have moved there. */
  async answer(key, cx) {
    const shown = this.question, choice = shown?.options.find((one) => one.key === key) ?? null;
    if (!shown || this.pressing) return;
    this.pressing = true;
    this.question = null;
    this.trouble = "";
    cx.notify();
    const kind = agentOf(terminalOf(this.address));
    let screen = "";
    const read = async () => asked(screen = await this.read(), kind, shown.kind);
    const press = (...keys) => core(["keys", "--json", "--", this.address, ...keys]);
    const over = () => (this.agent?.untold ? kind.state(screen, terminalOf(this.address)?.title ?? "") : this.status) !== "blocked";
    try {
      const now = await read();
      if (now.mark !== shown.mark) { this.question = now; this.trouble = say("changedAsk"); return; }
      const steps = shown.list ? Number(key) - Number(now.pointed) : 0;
      if (!shown.list) await press(...(choice?.keys ?? [key]));
      else await press(...(steps ? Array(Math.abs(steps)).fill(steps > 0 ? "down" : "up") : ["enter"]));
      for (const wait of [800, 1600]) {
        await cx.sleep(wait);
        const here = await read();
        if (choice?.then?.[0].test(screen)) { await press(choice.then[1]); return; }
        if (over() || here.mark !== shown.mark) return;
        if (here.pointed === key && !choice?.keys && !(shown.list && !steps)) await press("enter");
      }
      this.question = shown;
      this.trouble = say("stuck");
    } catch (error) {
      this.question = shown;
      this.trouble = say("notSent", error instanceof Error ? error.message : "");
    } finally { this.pressing = false; this.readAt = 0; }
  }

  /** Sends one thing after the other, in the order in which they were written. */
  send(text, files) {
    const one = { text: text || files.map((f) => f.name).join(", "), files, at: Date.now(), sent: 0, after: this.entries.filter((e) => e.kind === "user").length };
    this.waiting.push(one);
    this.back = null; // It went out with this one, or was thrown away.
    this.trouble = "";
    return (this.line = (this.line ?? Promise.resolve()).then(() => this.hand(one, text)));
  }

  async hand(one, text) {
    const { files } = one;
    const quoted = files.map((f) => (/[\s'"()&;$`\\]/.test(f.path) ? `'${f.path.replace(/'/g, `'\\''`)}'` : f.path));
    const whole = [...quoted, text].filter(Boolean).join(" ");
    try {
      await this.tell(whole);
      one.sent = Date.now();
      this.readAt = 0;
      return true;
    } catch (error) {
      this.waiting = this.waiting.filter((w) => w !== one);
      this.trouble = say("notSent", error instanceof Error ? error.message : "");
      return false;
    }
  }

  /** Takes back what could not be sent: after what came back before it, and before what was written and
   * attached since then. Gives the text that belongs into the box. */
  restore(text, files, since) {
    const back = this.back ?? { text: "", files: [] };
    const older = this.files.filter((file) => back.files.includes(file)), newer = this.files.filter((file) => !back.files.includes(file));
    this.files = [...older, ...files, ...newer].filter((file, n, all) => all.findIndex((one) => one.path === file.path) === n);
    // Where what came back before was changed in the box, all that stands there counts as the older part.
    const as = !back.text || since === back.text || since.startsWith(`${back.text}\n\n`), end = as ? back.text.length : since.length;
    const first = [since.slice(0, end), text].filter((one) => one.trim()).join("\n\n"), rest = since.slice(end).replace(/^\n\n/, "");
    this.back = { text: first, files: [...older, ...files] };
    return !rest.trim() || rest.trim() === text ? first : first ? `${first}\n\n${rest}` : rest;
  }

  /** Types it to the agent. */
  tell(whole) { return core(["send", "--json", "--", this.address, whole]); }

  async stop() {
    try {
      const { agent } = this, kind = agentOf(terminalOf(this.address));
      if (agent?.untold) { // For such a one hc would press ctrl+c, which closes some.
        await core(["keys", "--json", "--", this.address, ...(kind.stop ?? ["esc"])]);
        this.readAt = 0;
        return;
      }
      const { outcome } = await core(["interrupt", "--json", "--timeout", "6", "--", this.address]);
      if (outcome === "still_working") this.trouble = say("notStopped");
    } catch (error) { this.trouble = say("notSent", error instanceof Error ? error.message : ""); }
  }

  /** Lays a file beside the agent, on its own machine, to go with the next message. */
  async attach(path) {
    try {
      const put = await core(["put", "--json", "--", this.address, path]);
      this.files.push({ name: path.split(/[\\/]/).pop(), path: put.path ?? path });
    } catch (error) { this.trouble = say("notAttached", error instanceof Error ? error.message : ""); }
  }

  /** The conversation as blocks to draw: what the user said, answers, and the work between them as
   * one block, with the changed files at the end of a turn. */
  blocks() {
    const { entries } = this;
    if (this.made && this.madeFor === this.log && this.madeAt === `${entries.length}:${this.log?.revision}:${this.status}`) return this.made;
    const out = [];
    let tools = [], work = null;
    const end = () => {
      const files = gather(tools);
      if (files.length) out.push({ kind: "changes", key: `c${out.at(-1)?.key}`, files });
      tools = []; work = null;
    };
    for (const entry of entries) {
      if (entry.kind === "tools" || entry.kind === "thinking") {
        if (!work) out.push(work = { kind: "work", key: entry.key, items: [], thoughts: [] });
        if (entry.kind === "tools") { work.items.push(...entry.items); tools.push(...entry.items); } else work.thoughts.push(entry);
        continue;
      }
      if (entry.kind === "user") end();
      work = null;
      if (entry.kind === "notice" && entry.event === "completed") end();
      out.push(entry);
    }
    if (this.status !== "working" && this.status !== "blocked") end();
    this.madeFor = this.log;
    this.madeAt = `${entries.length}:${this.log?.revision}:${this.status}`;
    return (this.made = out);
  }
}
