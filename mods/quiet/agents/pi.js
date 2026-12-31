// Pi writes a session file for a folder once the first message is answered. The file is named by when
// the session began, which is when Pi was started, unless another session was opened later. Its lines
// form a tree: going back in it starts another branch, and the last line stands on the one in use.
import { count } from "../plan.js";
import { ask, born } from "../source.js";
import { inside, Retold } from "../talk.js";

const FIND = { sh: `home=$(given "$1" PI_CODING_AGENT_DIR); home=\${home:-$HOME/.pi/agent}
dir=$(given "$1" PI_CODING_AGENT_SESSION_DIR)
[ -n "$dir" ] || dir=$(sed -n 's/.*"sessionDir"[[:space:]]*:[[:space:]]*"\\([^"]*\\)".*/\\1/p' "$home/settings.json" 2>/dev/null | head -n 1)
case "$dir" in "~"*) dir="$HOME\${dir#"~"}" ;; esac
began "$1"
folder=$(printf '%s' "$2" | sed 's#^/##; s#[/\\\\:]#-#g')
{ ls -t "$home/sessions/--$folder--"/*.jsonl; [ -n "$dir" ] && ls -t "$dir"/*.jsonl | head -n 30; } 2>/dev/null | while IFS= read -r file; do
  head -n 1 "$file" | grep -qF "\\"cwd\\":\\"$2\\"" && printf '%s\\n' "$file"
done | head -n 6`,
  power: String.raw`$base = given 'PI_CODING_AGENT_DIR'; if (!$base) { $base = $user + '/.pi/agent' }
$dir = given 'PI_CODING_AGENT_SESSION_DIR'; if (!$dir) { $dir = field (text ($base + '/settings.json')) 'sessionDir' }
say $began
$places = @($base + '/sessions/--' + ($a[1] -replace '^[\\/]', '' -replace '[\\/:]', '-') + '--') + @(full $dir) | Where-Object { $_ }
$logs = foreach ($one in $places) { newest (Get-ChildItem -LiteralPath $one -File -Filter '*.jsonl') 30 }
$logs | Where-Object { same (field (first $_.FullName) 'cwd') $a[1] } | Select-Object -First 6 | ForEach-Object { say (fwd $_.FullName) }` };

async function find(terminal) {
  const [began, ...files] = await ask(terminal, FIND, terminal.foreground?.cwd ?? "");
  const NAMED = /(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z_[^/]*$/;
  return files.map((place) => {
    const [, day, h, m, s, ms] = NAMED.exec(place) ?? [];
    return { place, sure: Boolean(day) && born(Date.parse(`${day}T${h}:${m}:${s}.${ms}Z`), began) };
  });
}

const words = (content) => (typeof content === "string" ? content : (content ?? []).filter((one) => one.type === "text").map((one) => one.text).join("\n"));
const pictures = (content) => (Array.isArray(content) ? content : []).flatMap((one) => (one.type === "image" ? inside(one.mimeType, one.data) : []));

class Log extends Retold {
  take(row, line) {
    if (row.id === undefined || row.type === "session") return;
    this.last = row.id;
    this.keep(row.id, row, line);
  }

  tell(talk) {
    const branch = [];
    for (let id = this.last; this.rows.has(id) && branch.length <= this.rows.size; id = this.rows.get(id).row.parentId) branch.push(this.rows.get(id).row);
    for (const row of branch.reverse()) {
      if (row.type === "message") this.message(talk, row.message, Date.parse(row.timestamp));
      else if (row.type === "model_change") talk.modelSettings(row.modelId);
      else if (row.type === "compaction") talk.summed();
      else if (row.type === "custom_message" && row.display) talk.push({ kind: "output", text: words(row.content), error: false });
    }
  }

  message(talk, message, at) {
    if (message.role === "user") talk.says(words(message.content), pictures(message.content), at);
    else if (message.role === "assistant") {
      for (const part of message.content ?? []) {
        if (part.type === "text") talk.assistant(part.text);
        else if (part.type === "thinking") talk.thinking(part.thinking);
        else if (part.type === "toolCall") talk.toolUse(part.id, part.name, part.arguments);
      }
      if (message.stopReason === "aborted") talk.stopped();
      else if (message.stopReason === "error") talk.agentError({ message: message.errorMessage ?? "" });
      if (message.stopReason !== "toolUse") talk.ends(at);
    } else if (message.role === "toolResult") talk.result(message.toolCallId, words(message.content), { error: message.isError, images: pictures(message.content) });
    else if (message.role === "bashExecution") {
      talk.says(`! ${message.command}`);
      talk.toolUse(`sh-${at}`, "bash", { command: message.command });
      talk.result(`sh-${at}`, message.output, { exit: message.exitCode ?? null });
    }
  }
}

/** "↑2.7k ↓120 0.5%/200k (auto)", in its last lines. */
const fills = (screen) => { const [, share, size] = /(?:^|\s)([\d.]+)%\/([\d.]+[km]?)(?:\s|$)/i.exec(screen.trimEnd().split("\n").slice(-5).join("\n")) ?? []; return size ? { share: Number(share) / 100, size: count(size) } : null; };

export default {
  key: "pi", name: "Pi", known: /^pi$/, find, log: () => new Log(), fills, fork: (name, place) => [name, "--fork", place],
  title: (text) => text.split(" - ").slice(1, -1).join(" - "), // "π - its name - the folder", where it has a name.
};
