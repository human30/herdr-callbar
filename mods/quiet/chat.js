// One conversation: its record read as it grows, what was sent and has not shown up there yet, and
// the question it stopped at.
import { hc, agents } from "herdr";
import { Transcript } from "./from-herdr-chat/parse.js";
import { agentKind, locate, machineOf, Record } from "./source.js";
import { gather } from "./changes.js";
import { questionOn } from "./screen.js";
import { terminalOf } from "./look.js";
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
    this.count = 30; // How many blocks are drawn, from the end.
    this.open = new Set(); // What was unfolded.
    this.paints = new Map(); // Code that has its colors.
    this.readAt = 0;
    this.lookedAt = 0;
  }

  get agent() { return agents().find((a) => a.address === this.address) ?? null; }
  get status() { return this.agent?.status ?? null; }
  get busy() { return this.status === "working" || this.waiting.length > 0; }

  /** How long to wait between two looks, in ms: short while something happens, long when nothing does. */
  pace() {
    const soon = this.busy || this.status === "blocked" || this.state === "loading";
    return (soon ? 800 : 3000) * (this.on ? 2 : 1);
  }

  async refresh(cx) {
    if (this.reading) return;
    this.reading = true;
    try {
      const changed = await this.look();
      const asked = await this.ask();
      if (changed || asked) cx.notify();
    } finally {
      this.reading = false;
      this.readAt = Date.now();
    }
  }

  async look() {
    const terminal = terminalOf(this.address);
    const kind = agentKind(terminal);
    const before = this.state;
    if (!terminal || (!kind && !this.agent)) { this.state = "shell"; return before !== this.state; }
    if (!kind) { this.state = "unknown"; return before !== this.state; }
    const pid = terminal.foreground?.pid;
    // Another conversation can take over in the same terminal, so the record is looked up again.
    if (!this.record || pid !== this.pid || Date.now() - this.lookedAt > 6000) {
      this.lookedAt = Date.now();
      let file = null;
      try { file = await locate(terminal, kind); } catch (error) { return this.fail(error); }
      if (file && file !== this.record?.file) {
        this.pid = pid;
        this.begin(file, kind);
      } else if (!file && !this.record) {
        this.state = "none";
        return before !== this.state;
      }
    }
    let lines;
    try {
      lines = await this.record.more();
      if (this.record.anew) { this.begin(this.record.file, kind); lines = await this.record.more(); }
    } catch (error) { return this.fail(error); }
    for (const line of lines) this.log.feed(line);
    const waited = this.waiting.length;
    this.settle();
    const failed = this.trouble && this.unread;
    if (failed) { this.trouble = ""; this.unread = false; }
    this.state = "ready";
    return lines.length > 0 || before !== this.state || waited !== this.waiting.length || Boolean(failed);
  }

  begin(file, kind) {
    this.record = new Record(file, this.on);
    this.log = new Transcript(kind);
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
    const said = this.log.entries.filter((e) => e.kind === "user");
    this.waiting = this.waiting.filter((one) => {
      const there = said.slice(one.after).some((e) => bare(e.text).startsWith(bare(one.text).slice(0, 200)));
      const old = Date.now() - one.at > (this.status === "working" ? 600000 : 20000);
      return !there && !old;
    });
  }

  async ask() {
    if (this.pressing) return false;
    if (this.status !== "blocked") {
      const had = this.question;
      this.question = null;
      return Boolean(had);
    }
    let screen;
    try { screen = (await core(["read", "--json", "--lines", "0", "--", this.address])).text ?? ""; } catch { return false; }
    const found = questionOn(String(screen), terminalOf(this.address)?.report?.kind ?? "");
    const same = this.question?.mark === found.mark;
    if (!same) this.question = found;
    return !same;
  }

  /** Presses an answer, but only if the question is still the one that was shown. A screen takes a
   * moment to change, so enter follows only where the digit is seen to have moved the pointer. */
  async answer(key, cx) {
    const shown = this.question;
    if (!shown || this.pressing) return;
    this.pressing = true;
    this.question = null;
    this.trouble = "";
    cx.notify();
    const read = async () => questionOn(String((await core(["read", "--json", "--lines", "0", "--", this.address])).text ?? ""), shown.kind);
    try {
      const now = await read();
      if (now.mark !== shown.mark) { this.question = now; this.trouble = say("changedAsk"); return; }
      await core(["keys", "--json", "--", this.address, key]);
      for (const wait of [800, 1600]) {
        await cx.sleep(wait);
        if (this.status !== "blocked") return;
        const here = await read();
        if (here.mark !== shown.mark) return;
        if (here.pointed === key) await core(["keys", "--json", "--", this.address, "enter"]);
      }
      this.question = shown;
      this.trouble = say("stuck");
    } catch (error) {
      this.question = shown;
      this.trouble = say("notSent", error instanceof Error ? error.message : "");
    } finally { this.pressing = false; this.readAt = 0; }
  }

  async send(text, files) {
    const quoted = files.map((f) => (/[\s'"()&;$`\\]/.test(f.path) ? `'${f.path.replace(/'/g, `'\\''`)}'` : f.path));
    const whole = [...quoted, text].filter(Boolean).join(" ");
    const one = { text: text || files.map((f) => f.name).join(", "), files, at: Date.now(), after: this.log?.entries.filter((e) => e.kind === "user").length ?? 0 };
    this.waiting.push(one);
    this.trouble = "";
    try { await core(["send", "--json", "--", this.address, whole]); this.readAt = 0; return true; } catch (error) {
      this.waiting = this.waiting.filter((w) => w !== one);
      this.trouble = say("notSent", error instanceof Error ? error.message : "");
      return false;
    }
  }

  async stop() {
    try {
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
    const entries = this.log?.entries ?? [];
    if (this.made && this.madeFor === this.log && this.madeAt === `${entries.length}:${this.log.revision}:${this.status}`) return this.made;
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
    if (this.status !== "working") end();
    this.madeFor = this.log;
    this.madeAt = `${entries.length}:${this.log?.revision}:${this.status}`;
    return (this.made = out);
  }
}
