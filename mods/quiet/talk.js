// A conversation as an agent's own reader tells it: what the user said, what was answered, thought
// and done. Each reader in agents/ turns its record's lines into these few calls.
import { extOf, parseAsyncQuestions, Transcript } from "./from-herdr-chat/parse.js";

/** A picture that came inside the record. */
export const inside = (media, data) => (data ? [{ data, ext: extOf(media) }] : []);
/** @returns {any} */
export const parsed = (text) => { try { return JSON.parse(text); } catch { return null; } };

export class Talk extends Transcript {
  constructor() {
    super("talk");
    this.asked = null; // When the user last said something, in ms.
  }

  feed(line) {
    const row = parsed(line);
    try { if (row) this.take(row); } catch { /* One odd line is no reason to show none. */ }
  }

  /** One line of the record. @param {any} _row */
  take(_row) {}

  /** @param {string} text @param {any[]} [images] @param {number | null} [at] */
  says(text, images = [], at = null) {
    if (at) this.asked = at;
    this.user(text ?? "", images);
  }

  /** What a tool gave back. */
  result(id, text, { error = false, exit = null, images = [] } = {}) {
    this.toolResult(id, text ?? "", error || Boolean(exit));
    const item = this.tools.get(id);
    if (!item) return;
    if (exit !== null) item.exitCode = exit;
    item.images.push(...images);
  }

  /** A question with choices. Says whether the input held one. */
  asks(id, input) { return Boolean(this.question(id, parseAsyncQuestions("ask_question", input))); }

  /** The answer to one, out of what the agent was told: {"answers":{"Which?":"Tea"}}, or "Which?"="Tea" among other words. */
  answered(id, text) {
    const told = Object.values(parsed(text)?.answers ?? {}).flat().map(String), quoted = [...(text ?? "").matchAll(/"="([^"]*)"/g)].map((found) => found[1]);
    this.answerQuestion((told.length ? told : quoted).join(", ") || text || null, id);
  }

  /** The end of a turn, and how long it took if that is known. */
  ends(at) {
    if (this.asked && at > this.asked) this.completed(at - this.asked, at, `turn-${this.asked}`);
    this.asked = null;
  }

  stopped() { if (this.last()?.event !== "interrupted") this.push({ kind: "notice", event: "interrupted" }); }
  summed() { this.push({ kind: "notice", event: "compacted", compact: true }); }

  /** Text that comes in pieces: each goes on where the last one ended. */
  piece(kind, text) {
    const last = this.last();
    if (last?.kind === kind && last.growing) { last.text += text; this.revision++; } else if (text) this.push({ kind, text, growing: true });
  }

  /** So much of what the model can hold was sent and answered last, in tokens. */
  filled(used) { if (used > 0) this.context = { used, window: null }; }

  /** Starts from nothing. */
  over() { this.entries.length = 0; this.revision++; }

  /** Takes back the last things the user said, and all that came of them. */
  back(times) {
    for (let at = this.entries.length - 1; at >= 0 && times > 0; at--) {
      if (this.entries[at].kind === "user" && --times === 0) this.entries.length = at;
    }
    this.revision++;
  }
}

/** For a record whose lines change after they were written, or are taken back: all of them are kept,
 * and the conversation is told again from its start when one of them is new. */
export class Retold {
  constructor() {
    this.rows = new Map();
    this.revision = 0;
    this.told = new Talk();
    this.stale = false;
  }

  feed(line) {
    const row = parsed(line);
    if (row) this.take(row, line);
  }

  /** @param {any} row @param {string} line */
  take(row, line) { this.keep(row.key, row, line); }

  keep(key, row, line) {
    if (key === undefined || this.rows.get(key)?.line === line) return;
    this.rows.set(key, { row, line });
    this.stale = true;
    this.revision++;
  }

  /** Tells the rows as a conversation. @param {Talk} _talk */
  tell(_talk) {}

  get talk() {
    if (this.stale) {
      this.stale = false;
      this.told = new Talk();
      try { this.tell(this.told); } catch { /* What was told until then is shown. */ }
    }
    return this.told;
  }

  get entries() { return this.talk.entries; }
  get model() { return this.talk.model; }
}

const bare = (text) => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** How much of a conversation's end stands on a screen, in letters. */
export function onScreen(log, screen) {
  const all = bare(screen);
  const lines = log.entries.filter((e) => e.kind === "user" || e.kind === "assistant").slice(-6).flatMap((e) => e.text.split("\n")).map(bare);
  return [...new Set(lines.filter((line) => line.length > 3).map((line) => line.slice(0, 24)))].reduce((n, line) => n + (all.includes(line) ? line.length : 0), 0);
}
