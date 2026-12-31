// Freehand writes all that happens to a journal in the session's folder. It holds a lock there while it
// works, and between turns only the time says which session is its own. What a command printed lies in
// a file by itself. It doesn't tell Herdr how it is doing.
import { ask, born, Record, shell } from "../source.js";
import { parsed, Talk } from "../talk.js";

const FIND = { sh: `held=$(open_files "$1" | grep '/sessions/[^/]*/\\.state/session\\.lock$' | sort -u | head -n 1)
[ -n "$held" ] && { printf '%s\\n' "\${held%/.state/session.lock}/log/journal.jsonl"; exit 0; }
home=$(given "$1" FREEHAND_HOME)
began "$1"
ls -td "\${home:-$HOME/.freehand}"/sessions/*/ 2>/dev/null | head -n 60 | while IFS= read -r dir; do
  [ -f "$dir/log/journal.jsonl" ] && grep -qF "\\"cwd\\": \\"$2\\"" "$dir/session.json" 2>/dev/null || continue
  printf '%s\\t%s\\n' "$(sed -n 's/.*"created": "\\([^"]*\\)".*/\\1/p' "$dir/session.json")" "\${dir%/}/log/journal.jsonl"
done | head -n 6`,
  power: String.raw`$base = given 'FREEHAND_HOME'; if (!$base) { $base = $user + '/.freehand' }
say $began
$logs = newest (within (folders ($base + '/sessions')) 'log/journal.jsonl') 60
$logs | ForEach-Object {
  $about = text ($_.Directory.Parent.FullName + '/session.json')
  if (same (field $about 'cwd') $a[1]) { (field $about 'created') + [char]9 + (fwd $_.FullName) }
} | Select-Object -First 6 | ForEach-Object { say $_ }` };

async function find(terminal) {
  const [first, ...rows] = await ask(terminal, FIND, terminal.foreground?.cwd ?? "");
  if (first?.startsWith("/")) return [{ place: first, sure: true }];
  return rows.map((row) => row.split("\t")).map(([made, place]) => ({ place, sure: born(Date.parse(made.replace(/([+-]\d\d)(\d\d)$/, "$1:$2")), first) }));
}

const MOST = 300, LONG = 6500; // So many outputs are read, and so much of each.
const AT_ONCE = 100; // Windows takes no longer line of names than this.
const OUTPUTS = { sh: `for file; do printf '\\036%s\\n' "$file"; head -c ${LONG} "$file" 2>/dev/null; done`,
  power: `foreach ($file in $a) { say ([char]30 + $file + [char]10 + (text $file ${LONG}).Replace([string][char]13, '')) }` };
const PICTURES = { sh: `ls "$1" 2>/dev/null`, power: `Get-ChildItem -LiteralPath $a[0] -File | ForEach-Object { say $_.Name }` };

class Journal extends Record {
  async more() {
    const lines = await super.more();
    if (!lines.length) return lines;
    const rows = lines.map(parsed);
    const files = rows.flatMap((row) => (row?.kind === "tool_result" && row.output ? [row.output] : [])).slice(-MOST);
    if (files.length) {
      const texts = new Map();
      for (let at = 0; at < files.length; at += AT_ONCE) {
        const found = await shell(OUTPUTS, files.slice(at, at + AT_ONCE), this.on);
        for (const part of found.stdout.split("\x1e").slice(1)) texts.set(part.slice(0, part.indexOf("\n")), part.slice(part.indexOf("\n") + 1));
      }
      // The command stands above what it printed.
      for (const row of rows) if (row?.kind === "tool_result") row.text = (texts.get(row.output) ?? "").replace(/^\$ [^\n]*\n/, "").replace(/\uFFFD$/, "");
    }
    // Pictures are numbered as they were sent.
    if (!this.cut && rows.some((row) => row?.kind === "user" && row.images)) {
      const folder = this.file.replace(/log\/journal\.jsonl$/, "images");
      this.pictures = (await shell(PICTURES, [folder], this.on)).stdout.split("\n").filter(Boolean).map((name) => `${folder}/${name}`);
    }
    for (const row of rows) {
      if (row?.kind !== "user" || !row.images) continue;
      const first = this.sent ?? 0;
      this.sent = first + row.images;
      row.pictures = (this.pictures ?? []).filter((path) => { const n = Number(/(\d+)\.\w+$/.exec(path)?.[1]); return n > first && n <= first + row.images; });
    }
    return rows.filter(Boolean).map((row) => JSON.stringify(row));
  }
}

class Log extends Talk {
  take(row) {
    const at = row.ts * 1000;
    switch (row.kind) {
      case "user": // The first one has the project's rules before it.
        if (!row.context_only) this.says(row.text.replace(/^<context>[\s\S]*?<\/context>/, "").trim(), (row.pictures ?? []).map((path) => ({ path })), row.queued ? null : at);
        return;
      case "reasoning": return this.thinking(row.text);
      case "model_call": return row.model ? this.modelSettings(row.model) : undefined;
      case "assistant": return this.assistant(row.text);
      case "tool_call": {
        const input = parsed(row.args) ?? {};
        this.call = `c${this.next}-${this.tools.size}`;
        if (row.tool === "finish") return this.assistant(input.summary);
        if (row.tool !== "request_user_input" || !this.asks(this.call, input)) this.toolUse(this.call, row.tool, input);
        return;
      }
      case "tool_result": case "tool_error":
        if (this.questionCallIds.has(this.call)) return void this.answerQuestion(null, this.call);
        return this.result(this.call, row.text ?? row.error ?? "", { exit: row.exit_code ?? null, error: row.kind === "tool_error" || row.killed });
      case "interrupt": return this.stopped();
      case "refusal": return this.agentError({ message: typeof row.details === "string" ? row.details : row.details?.message ?? "" });
      case "compaction": return this.summed();
      case "rewind": return this.back(this.entries.filter((e) => e.kind === "user").length - row.users);
      case "turn_end": return this.ends(at);
    }
  }
}

/** "context ━━━━━━━━━━   5%", in its last line. */
const fills = (screen) => { const share = /\bcontext [━─╸╺\s]*(\d+)%\s*$/.exec(screen.trimEnd())?.[1]; return share ? { share: Number(share) / 100 } : null; };

export default {
  key: "freehand", name: "Freehand", run: ["freehand"], known: /^freehand$/, find, log: () => new Log(), fills,
  open: (place, on, brief) => new Journal(place, on, ...(brief ? [150 * 1024] : [])),
  stop: ["esc"],
  state: (screen) => (/↑↓ move · enter select|enter to (select|confirm)/i.test(screen) ? "blocked" : /\besc to interrupt/.test(screen) ? "working" : "idle"),
};
