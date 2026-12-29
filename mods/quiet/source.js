// Finds the record an agent keeps of its conversation and reads it as it grows, on this computer or
// on the machine the agent runs on. How each agent's record is found was worked out by
// naruse/herdr-chat and AIPIXZ/herdr-chat-plus (MIT: from-herdr-chat/LICENSE).
import { exec } from "herdr";
import { Buffer } from "buffer";

const TAIL = 3 * 1024 * 1024; // Of a long record only the end is read.
const PIECE = 4 * 1024 * 1024; // Herdr hands over 8 MiB at most, and a picture can be one long line.
const MOST = 7.5 * 1024 * 1024;

/** `vps/t7` is on vps, `t7` is here. */
export const machineOf = (address) => (address?.includes("/") ? address.slice(0, address.indexOf("/")) : null);

export const shell = (script, args, on) => exec("sh", ["-c", script, "sh", ...args], { on });

export function agentKind(terminal) {
  const first = terminal?.argv?.[0]?.split("/").pop() ?? "";
  const what = `${terminal?.report?.app ?? ""} ${terminal?.foreground?.name ?? ""} ${terminal?.program?.key ?? ""} ${first}`.toLowerCase();
  return what.includes("claude") ? "claude" : what.includes("codex") ? "codex" : /\b(agy|antigravity)\b/.test(what) ? "agy" : null;
}

const FAMILY = `kids=$(pgrep -P "$1" 2>/dev/null | tr '\\n' ' ')
grand=$(for k in $kids; do pgrep -P "$k" 2>/dev/null; done | tr '\\n' ' ')
open_files() { for p in "$1" $kids $grand; do
  { lsof -nP -p "$p" -Fn 2>/dev/null | sed -n 's/^n//p'; ls -l "/proc/$p/fd" 2>/dev/null | sed 's/.* -> //'; }
done; }
`;

const FIND = {
  // ~/.claude/sessions/<pid>.json names the session that is running now.
  claude: `for p in "$1" $kids; do
  f="\${CLAUDE_CONFIG_DIR:-$HOME/.claude}/sessions/$p.json"
  [ -f "$f" ] || continue
  id=$(sed -n 's/.*"sessionId"[[:space:]]*:[[:space:]]*"\\([^"]*\\)".*/\\1/p' "$f")
  [ -n "$id" ] || continue
  log=$(ls "\${CLAUDE_CONFIG_DIR:-$HOME/.claude}"/projects/*/"$id".jsonl 2>/dev/null | head -1)
  [ -n "$log" ] && echo "$log" && exit 0
done`,
  // Codex keeps its own record open. With two open, neither is surely the one on the screen.
  codex: `found=$(open_files "$1" | grep '/sessions/.*rollout-.*\\.jsonl$' | sort -u)
[ "$(printf '%s\\n' "$found" | grep -c .)" = 1 ] && printf '%s\\n' "$found"`,
  agy: `ids=$(ps -o args= -p "$1" $(for k in $kids $grand; do echo "-p $k"; done) 2>/dev/null | grep -Eo -- '--conversation[= ][0-9a-fA-F-]{36}' | grep -Eo '[0-9a-fA-F-]{36}')
[ -n "$ids" ] || ids=$(open_files "$1" | grep -Eo '/antigravity-cli/(presence|conversations|brain)/[0-9a-fA-F-]{36}' | grep -Eo '[0-9a-fA-F-]{36}$' | sort -u)
best=""
for id in $ids; do for name in transcript_full transcript; do
  log="$HOME/.gemini/antigravity-cli/brain/$id/.system_generated/logs/$name.jsonl"
  [ -f "$log" ] || continue
  head -n 1 "$log" 2>/dev/null | grep -q '"USER_INPUT"' || break
  if [ -z "$best" ] || [ "$log" -nt "$best" ]; then best="$log"; fi
  break
done; done
[ -n "$best" ] && printf '%s\\n' "$best"`,
};

export async function locate(terminal, kind) {
  const pid = terminal?.foreground?.pid;
  if (!pid || !FIND[kind]) return null;
  const found = await shell(FAMILY + FIND[kind], [String(pid)], machineOf(terminal.address));
  return found.stdout.trim().split("\n")[0] || null;
}

// The first line says where the piece starts and how long the record is. A piece always starts with a
// line: half a line may start with half a letter, and then its bytes can't be counted here.
const READ = `s=$(wc -c < "$1") || exit 3
s=$((s)); o=$2; skip=$5
[ "$o" -lt 0 ] && { o=$((s - $3)); skip=1; [ "$o" -le 0 ] && { o=0; skip=0; }; }
[ "$o" -gt "$s" ] && { o=0; skip=0; }
[ "$skip" = 1 ] && o=$((o + $(tail -c +$((o + 1)) "$1" | head -n 1 | wc -c)))
echo "$o $s"
tail -c +$((o + 1)) "$1" | head -c "$4"`;

export class Record {
  constructor(file, on) {
    this.file = file;
    this.on = on;
    this.at = -1; // How far it has been read, in bytes.
    this.skip = false; // It stands inside a line that was too long: go on with the next one.
    this.cut = false; // The conversation started before what was read.
    this.anew = false;
  }

  /** The whole lines that were added since the last call. */
  async more() {
    const lines = [];
    let piece = PIECE;
    for (let turn = 0; turn < 40; turn++) {
      const found = await shell(READ, [this.file, String(this.at), String(TAIL), String(piece), this.skip ? "1" : "0"], this.on);
      if (found.code !== 0) throw new Error(found.stderr.trim().split("\n").pop() || `sh ${found.code}`);
      const first = found.stdout.indexOf("\n");
      const [from, size] = found.stdout.slice(0, first).split(" ").map(Number);
      if (this.at < 0) this.cut = from > 0;
      else if (from < this.at) this.anew = true; // The record was written afresh.
      this.at = from;
      this.skip = false;
      const body = found.stdout.slice(first + 1);
      const end = body.lastIndexOf("\n");
      if (end < 0) {
        if (from + piece >= size) break; // The last line is still being written.
        if (piece < MOST) { piece = MOST; continue; }
        this.at += MOST; // A line too long to hand over: step over it.
        this.skip = true;
        piece = PIECE;
        continue;
      }
      const whole = body.slice(0, end + 1);
      this.at += Buffer.from(whole, "utf8").length;
      for (const line of whole.split("\n")) if (line) lines.push(line);
      if (from + piece >= size) break;
    }
    return lines;
  }
}
