// Grok Build keeps every update of a session, as its own protocol has them, and a list of the sessions
// that are open now with the process that has each.
import { count } from "../plan.js";
import { ask } from "../source.js";
import { inside, Talk } from "../talk.js";

const FIND = { sh: `home=$(given "$1" GROK_HOME); home=\${home:-$HOME/.grok}
awk -v RS='}' -v ours=" $1 $kids $grand " -v cwd="\\"$2\\"" '
  /"session_id"/ { id = pid = $0; sub(/.*"session_id": *"/, "", id); sub(/".*/, "", id); sub(/.*"pid": */, "", pid); sub(/[^0-9].*/, "", pid)
    if (index(ours, " " pid " ")) mine = "! " id "\\n" mine; else if (index($0, cwd)) near = "? " id "\\n" near }
  END { printf "%s", mine ? mine : near }' "$home/active_sessions.json" 2>/dev/null | while read -r mark id; do
  for log in "$home"/sessions/*/"$id"/updates.jsonl; do [ -f "$log" ] && printf '%s %s\\n' "$mark" "$log"; done
done`,
  power: String.raw`$base = given 'GROK_HOME'; if (!$base) { $base = $user + '/.grok' }
$list = ConvertFrom-Json (text ($base + '/active_sessions.json'))
$open = @($list | Where-Object { $pids -contains $_.pid }); $mark = '! '
if (!$open) { $open = @($list | Where-Object { same $_.cwd $a[1] }); $mark = '? ' }
foreach ($one in $open) { within (folders ($base + '/sessions')) ($one.session_id + '/updates.jsonl') | ForEach-Object { say ($mark + (fwd $_.FullName)) } }` };

const find = async (terminal) => (await ask(terminal, FIND, terminal.foreground?.cwd ?? "")).map((line) => ({ place: line.slice(2), sure: line.startsWith("!") }));

const words = (content) => (content ?? []).filter((one) => one.type === "content" && one.content?.type === "text").map((one) => one.content.text).join("\n");
const pictures = (content) => (content ?? []).flatMap((one) => (one.content?.type === "image" ? inside(one.content.mimeType, one.content.data) : []));

class Log extends Talk {
  constructor() {
    super();
    this.starts = []; // Where each thing the user said begins, by the number Grok gives it.
  }

  /** @param {any} row */
  take(row) {
    const { update, _meta: about = {} } = row.params ?? {};
    const at = about.agentTimestampMs ?? row.timestamp * 1000;
    switch (update?.sessionUpdate) {
      case "user_message_chunk": return this.userSaid(update, at);
      case "agent_message_chunk": return this.piece("assistant", update.content?.text ?? "");
      case "agent_thought_chunk": return this.piece("thinking", update.content?.text ?? "");
      case "tool_call": return this.called(update);
      case "tool_call_update": return this.went(update);
      case "auto_compact_completed": return this.summed();
      case "model_changed": return this.modelSettings(update.model_id);
      case "rewind_marker":
        this.entries.length = this.starts.slice(update.target_prompt_index).find((start) => start !== undefined) ?? this.entries.length;
        this.starts.length = Math.min(this.starts.length, update.target_prompt_index);
        this.revision++;
        return;
      case "turn_completed":
        if (/cancel/i.test(update.stop_reason ?? "")) this.stopped();
        else if (update.error_kind) this.agentError({ message: update.agent_result ?? update.error_kind });
        return this.ends(at);
    }
  }

  /** @param {any} update @param {number} at */
  userSaid({ content = {}, _meta: about = {} }, at) {
    if (about.hostTurn) return;
    if (about.modelId) this.modelSettings(about.modelId);
    const text = about.displayText ?? content._meta?.displayText ?? content.text ?? "";
    const images = content.type === "image" ? inside(content.mimeType, content.data) : [];
    const last = this.last();
    if (last?.kind === "user" && about.promptIndex !== undefined && last.turn === about.promptIndex) {
      last.text = [last.text, text].filter(Boolean).join("\n");
      last.images.push(...images);
      this.revision++;
      return;
    }
    if (about.promptIndex !== undefined) this.starts[about.promptIndex] ??= this.entries.length;
    this.says(text, images, at);
    if (this.last()?.kind === "user") this.last().turn = about.promptIndex;
  }

  /** @param {any} update */
  called({ toolCallId: id, title, rawInput = {}, _meta: about }) {
    const name = about?.["x.ai/tool"]?.name ?? title;
    if (name === "ask_user_question" && this.asks(id, rawInput)) return;
    // A tool from outside is called through one of Grok's own.
    if (name === "use_tool" && rawInput.tool_name) this.toolUse(id, rawInput.tool_name, rawInput.tool_input ?? {});
    else this.toolUse(id, name, rawInput);
  }

  went({ toolCallId: id, status, content, rawOutput }) {
    if (status !== "completed" && status !== "failed") return;
    if (this.questionCallIds.has(id)) return void this.answered(id, words(content));
    this.result(id, words(content), { error: status === "failed", exit: rawOutput?.exit_code ?? null, images: pictures(content) });
  }
}

// Its answers have a number each, not always from 1 on: " 3 (●) Yes, proceed".
const ROW = /^\s*(\d) \(([○●])\)\s+(\S.*)$/;
function question(screen) {
  const lines = screen.split("\n").map((line) => (/^\s*┃/.test(line) ? line.replace(/^\s*┃\s?/, "").trimEnd() : null));
  const last = lines.findLastIndex((line) => ROW.test(line ?? ""));
  let top = last;
  while (top > 0 && lines[top - 1] !== null) top--;
  const block = last < 0 ? [] : lines.slice(top, last + 1), first = block.findIndex((line) => ROW.test(line));
  if (first < 1) return null;
  const text = block.slice(0, first).map((line) => line.replace(/^\s*[›│]\s*/, "").trim()).filter((line) => line && !/^←\/→/.test(line)).join("\n");
  const rows = block.slice(first).map((line) => ROW.exec(line)).filter(Boolean);
  const options = rows.map(([, key, _mark, name]) => ({ key, text: name.trim().replace(/ {2,}/g, " · "), keys: [key] }));
  return { text, options, pointed: rows.find(([, , mark]) => mark === "●")?.[1] ?? "" };
}

/** "940 / 200k │", at the right of its first lines. */
const fills = (screen) => { const [, used, size] = /\s([\d.]+[km]?) \/ ([\d.]+[km]?) │/i.exec(screen.trimStart().split("\n").slice(0, 4).join("\n")) ?? []; return size ? { used: count(used), size: count(size) } : null; };

export default {
  key: "grok", name: "Grok", known: /^(grok|grok-build)$/, find, log: () => new Log(), question, fills,
  fork: (name, place) => [name, "--resume", place.split("/").at(-2), "--fork-session"],
  // "⚠ Action required - ⠼ - what it does - the title - grok"
  title: (text) => text.replace(/ - grok$|^grok$/, "").replace(/^⚠ [^-]*- /, "").replace(/^[\u2800-\u28ff] - .*?( - |$)/, ""),
};
