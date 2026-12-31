// A question on the way, asked beside the conversation: /btw. It is answered by one that knows all that
// was said so far, while the first one goes on, and neither waits for it nor hears of it.
//
// Most agents can copy a conversation and go on in the copy. That is done here in a terminal of its own,
// which stands in no tab and ends when its page is closed. Where an agent can't, or where it isn't certain
// that it did, a fresh one is told what was said. So nothing asked here can end up in the first one.
import { run } from "herdr";
import { agentOf, nameOf, open, programOf } from "./agents/index.js";
import { Chat, core, written } from "./chat.js";
import { terminalOf } from "./look.js";
import { asked } from "./screen.js";
import { machineOf, onWindows } from "./source.js";
import { stateOf } from "./states.js";
import { powerLine } from "./windows.js";
import { say } from "./words.js";

const OF = "quiet.beside", MARK = "quiet.mark"; // What its terminal is labelled with.
const MOST = 20000; // Letters of the first conversation that a fresh one is told.
const own = (address) => address.slice(address.indexOf("/") + 1);

const closed = new Set(); // Herdr lists a terminal a moment longer than it lives.

/** The terminals that stand beside the one at an address. */
export const standing = (all, address) => all.filter((one) => one.labels?.[OF] === own(address) && machineOf(one.address) === machineOf(address) && live(one) && !closed.has(one.address));
export const live = (terminal) => Boolean(terminal) && (terminal.state ?? "live") === "live";
/** Whose question a terminal is for, as an address. */
export const beside = (terminal) => { const of = terminal.labels?.[OF], on = machineOf(terminal.address); return of ? (on ? `${on}/${of}` : of) : null; };

/** Starts an agent as Herdr does, in the shell that knows where it is. That shell stays when the agent
 * ends, so what it said last can be read. */
const LAUNCH = `shell=\${SHELL:-/bin/sh}
case "\${shell##*/}" in
  fish) exec "$shell" -lic 'command $argv[2..]; exec $argv[1] -i' "$shell" "$@" ;;
  sh|bash|zsh|dash|ksh) exec "$shell" -lic '"$@"; exec "$0" -i' "$shell" "$@" ;;
  *) "$@"; exec sh -i ;;
esac`;
const launch = (argv, on) => (onWindows(on) ? ["powershell.exe", "-NoLogo", "-NoExit", "-Command", typeof argv === "string" ? argv : powerLine(argv)] : ["sh", "-c", LAUNCH, "sh", ...argv]);

const NOTE = `This is a side question, asked beside the main conversation. Everything above is background: the main agent goes on with that work by itself, so do not continue it, and do not change files, settings or anything else unless asked to here. Just answer. More questions may follow.`;
const TOLD = `This is a side question about a conversation that goes on elsewhere, between the same user and another agent like you. What was said there so far stands below, as background: the other agent goes on with that work by itself, so do not continue it, and do not change files, settings or anything else unless asked to here. Just answer the question at the end. More questions may follow.`;

export class Beside extends Chat {
  /** @param {Chat} main the conversation it stands beside @param {any} [terminal] where it goes on, if it is open already */
  constructor(main, terminal = null) {
    super(terminal?.address ?? "");
    this.main = main;
    this.on = main.on;
    this.state = "ready";
    this.mark = terminal?.labels?.[MARK] ?? Math.random().toString(36).slice(2, 8).padEnd(6, "0");
    this.began = Boolean(terminal); // It has been asked something.
    this.seen = Boolean(terminal); // Its terminal has been in Herdr's list.
    this.over = false;
    this.opened = terminal ? Promise.resolve() : null;
    this.opening = false;
    this.fresh = false; // It is a fresh one, which has to be told what was said.
  }

  /** Whether its agent has ended and left the shell behind: what is typed there would be a command. */
  get quit() { return !this.opening && Boolean(this.address) && live(terminalOf(this.address)) && !agentOf(terminalOf(this.address)); }

  /** Whether its terminal was closed, here or elsewhere. */
  get gone() { return this.over || (this.seen && !this.opening && Boolean(this.address) && !live(terminalOf(this.address))); }

  get agent() {
    const terminal = terminalOf(this.address), program = this.main.agent?.program ?? (this.main.kind ? programOf(this.main.kind) : null);
    if (!program || this.over || this.quit) return null;
    const at = { address: this.address, program, title: terminal?.title ?? "", status: null, since: null };
    if (!live(terminal) || !agentOf(terminal)) return at;
    if (terminal.status || !agentOf(terminal).state) return { ...at, status: terminal.status ?? null, since: terminal.status_ms ?? null };
    return { ...at, untold: true, ...stateOf(this.address) };
  }

  /** What was said since it stands here. All before that is the first conversation's. */
  get entries() {
    const all = this.log?.entries ?? [], at = `${all.length}:${this.log?.revision}`;
    if (this.cutFor === this.log && this.cutAt === at) return this.own;
    const end = `[/btw ${this.mark}]`, first = all.findIndex((one) => one.kind === "user" && one.text.includes(end));
    this.cutFor = this.log;
    this.cutAt = at;
    if (first < 0) return (this.own = []);
    const said = all[first].text;
    return (this.own = [{ ...all[first], text: said.slice(said.indexOf(end) + end.length).replace(/<\/pasted_content\b[^>]*>\s*$/, "").trim() }, ...all.slice(first + 1)]);
  }

  // -- opening --

  /** Opens it, once, or again where that failed. What is asked meanwhile waits for it. */
  openUp(cx) {
    if (this.opened) return this.opened;
    this.opening = true;
    this.opened = this.build(cx).then(() => { this.opening = false; }, (error) => {
      this.opening = this.fresh = false;
      this.opened = null;
      this.leave();
      throw error;
    });
    this.opened.catch(() => {}); // It is told where something was asked.
    return this.opened;
  }

  async build(cx) {
    const { main } = this, { kind, place } = main, name = nameOf(terminalOf(main.address), kind);
    if (kind.fork && place) {
      try {
        await this.start(kind.fork(name, place, this.on));
        await this.free(cx);
        if (kind.copies) await this.copy(cx, kind.copies, place);
        return;
      } catch (error) {
        if (this.over) throw error;
        this.leave();
      }
    }
    this.fresh = true;
    await this.start([name]);
    await this.free(cx);
  }

  async start(argv) {
    const { main, on } = this, cwd = terminalOf(main.address)?.foreground?.cwd;
    const made = await core(["run", "--bg", "--json", "--no-parent", "--no-notify", ...(on ? ["--on", on] : []), ...(cwd ? ["--cwd", cwd] : []),
      "--label", `${OF}=${own(main.address)}`, "--label", `${MARK}=${this.mark}`, "--", ...launch(argv, on)]);
    const address = made.address ?? made.terminal?.address;
    if (!address) throw new Error(say("besideNot"));
    this.seen = false;
    this.address = on && machineOf(address) !== on ? `${on}/${address}` : address;
    if (this.over) { this.leave(); throw new Error(say("besideNot")); }
  }

  /** Waits until the agent has its box to write in: what is typed while it starts gets lost. It may ask
   * something first, like how much of a long conversation to take over. */
  async free(cx, most = 60000) {
    let before = "", still = 0, calm = 0, gone = 0, ran = false;
    for (let left = most; left > 0; left -= this.question ? 0 : 700) {
      await cx.sleep(700);
      if (this.over) break;
      const terminal = terminalOf(this.address), kind = agentOf(terminal);
      if (!live(terminal)) { if (this.seen) break; continue; }
      this.seen = true;
      if (!kind) { // Still the shell that starts it, or that shell again.
        const screen = await this.read();
        gone = ran || (screen.trim() && screen === before) ? gone + 1 : 0;
        before = screen;
        if (gone > (ran ? 4 : 14)) throw new Error(last(screen));
        continue;
      }
      ran = true;
      gone = 0;
      const screen = await this.read(), status = terminal.status ?? kind.state?.(screen, terminal.title ?? "");
      const found = status === "idle" || status === "done" ? null : asked(screen, kind);
      this.question = found?.options.length > 1 && found.pointed ? found : null;
      cx.notify();
      still = screen.trim() && screen === before ? still + 1 : 0;
      calm = this.question || status === "working" ? 0 : calm + 1;
      before = screen;
      if (calm && still >= (terminal.status ? 1 : 3) || calm > (terminal.status ? 8 : 20)) return;
    }
    throw new Error(say("besideNot"));
  }

  /** Has the agent copy the conversation it stands in, and sees that it did before anything is asked. */
  async copy(cx, { type, shows }, place) {
    await core(["send", "--json", "--", this.address, type]);
    for (let n = 0; n < 40 && !this.over; n++) {
      await cx.sleep(700);
      if (shows ? shows(await this.read(), place) : (await this.main.kind.find(terminalOf(this.address))).some((one) => one.sure && one.place !== place)) return this.free(cx, 20000);
    }
    throw new Error(say("besideNot"));
  }

  // -- asking --

  /** The first question comes with a word on what this is. It stands between marks, by which the record is
   * known and the word is left out again. */
  async tell(text) {
    await this.opened;
    if (this.gone || this.quit) throw new Error(say("besideOver"));
    if (!this.address) throw new Error(say("besideNot"));
    const { main, mark } = this;
    if (this.began) return super.tell(text);
    const said = this.fresh ? written(main.entries, "Agent").slice(-MOST) : "";
    await super.tell(`[btw ${mark}]\n${this.fresh ? TOLD : NOTE}\n${said ? `\n${said}\n` : ""}[/btw ${mark}]\n\n${text}`);
    this.began = true;
  }

  async attach(path) {
    try { await this.opened; } catch { /* It says so where something is asked. */ }
    return super.attach(path);
  }

  // -- reading --

  async look() {
    if (this.over || this.opening || !this.address) return false;
    const terminal = terminalOf(this.address);
    if (!live(terminal)) return false;
    this.seen = true;
    if (!agentOf(terminal)) return false;
    const news = await super.look(), changed = news && (this.state === "ready" || Boolean(this.trouble));
    this.state = "ready"; // What was asked is shown before there is a record.
    return changed;
  }

  async ask() { return this.opening || !this.address || !live(terminalOf(this.address)) ? false : super.ask(); }

  /** Its record is the one that has the first question in it. */
  async find(terminal, kind) {
    if (this.place && this.kind === kind) return this.place;
    if (!this.began) return null;
    const end = `[/btw ${this.mark}]`;
    for (const { place } of await kind.find(terminal, true)) {
      if (place === this.main.place) continue;
      const log = kind.log();
      try { for (const line of await open(kind, place, this.on, true).more()) log.feed(line); } catch { continue; }
      if (!log.entries.some((one) => one.kind === "user" && one.text.includes(end))) continue;
      this.main.others.add(place);
      return place;
    }
    return null;
  }

  // -- closing --

  leave() {
    if (this.address) {
      closed.add(this.address);
      run("terminal.kill", { terminal: this.address });
    }
    this.address = "";
    this.question = null;
  }

  /** Ends it, whatever it does. The first conversation doesn't notice. */
  end() {
    this.over = true;
    this.leave();
  }
}

/** The last thing that a program said. */
const last = (screen) => screen.split("\n").map((line) => line.trim()).filter((line) => line && !/^\S*[$%#❯>]$/.test(line)).slice(-2).join(" ").slice(0, 200) || say("besideNot");
