// Reads the record an agent keeps of its conversation as it grows, on this computer or on the machine
// the agent runs on. Where each agent keeps it stands in agents/.
import { exec } from "herdr";
import { Buffer } from "buffer";
import { FAMILY, power, SQL as POWER_SQL } from "./windows.js";

const TAIL = 3 * 1024 * 1024; // Of a long record only the end is read.
const PIECE = 4 * 1024 * 1024; // Herdr hands over 8 MiB at most, and a picture can be one long line.
const MOST = 7.5 * 1024 * 1024;

/** `vps/t7` is on vps, `t7` is here. */
export const machineOf = (address) => (address?.includes("/") ? address.slice(0, address.indexOf("/")) : null);

const windows = new Set();
/** Whether a machine turned out to run Windows. */
export const onWindows = (on) => windows.has(on ?? "");

/** Runs a script on a machine, written for sh and for the PowerShell of Windows. The sh that Git brings
 * along there knows neither the programs nor the folders, so it isn't used.
 * @param {{ sh: string, power: string }} script @param {string[]} args @param {string | null} on
 * @param {{ timeout?: number }} more */
export async function shell(script, args, on, more = {}) {
  if (onWindows(on)) return power(script.power, args, on, more);
  let none = null;
  try {
    const done = await exec("sh", ["-c", `[ "\${OS-}" = Windows_NT ] && exit 97\n${script.sh}`, "sh", ...args], { on, ...more });
    if (done.code !== 97) return done;
  } catch (error) { none = error; }
  if (none && !/cannot start sh\b/.test(none.message ?? none)) throw none;
  let done;
  try { done = await power(script.power, args, on, more); } catch (error) { throw none ?? error; }
  windows.add(on ?? "");
  return done;
}

/** Whether two paths name one folder. Windows takes "/" for a backslash, and minds no capitals. */
export const same = (one, other) => plain(one) === plain(other);
const plain = (path = "") => { const bare = path.replace(/^\\\\\?\\/, ""); return /^([a-z]:|\\\\)/i.test(bare) ? bare.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase() : path; };

// Asks a database one thing: sql <file> <statement>. Every Mac has sqlite3, and most else has Python.
const SQL = `sql() { if command -v sqlite3 >/dev/null 2>&1; then sqlite3 -batch -init /dev/null -readonly -cmd '.timeout 3000' "$1" "$2"
elif command -v python3 >/dev/null 2>&1; then PYTHONIOENCODING=utf-8 python3 -I -X utf8 -c 'import sqlite3, sys, urllib.parse
base = sqlite3.connect("file:" + urllib.parse.quote(sys.argv[1]) + "?mode=ro", uri=True, timeout=3)
for row in base.execute(sys.argv[2]): print("" if row[0] is None else row[0])' "$1" "$2"
else echo "sqlite3 or python3 is needed to read this conversation" >&2; return 4; fi; }
`;

// $1 is the program in the terminal. An agent may run in a child of it.
const HELP = `kids=$(pgrep -P "$1" 2>/dev/null | tr '\\n' ' ')
grand=$(for k in $kids; do pgrep -P "$k" 2>/dev/null; done | tr '\\n' ' ')
files_of() { for p; do
  { lsof -nP -p "$p" -Fn 2>/dev/null | sed -n 's/^n//p'; ls -l "/proc/$p/fd" 2>/dev/null | sed 's/.* -> //'; }
done; }
open_files() { files_of "$1" $kids $grand; }
now=$(date +%s)
# When a process began, in seconds since 1970: right to a second or two.
began() { ps -o etime= -p "$1" 2>/dev/null | tr -d ' ' | awk -F: -v now="$now" '{ days = 0; first = $1
  if (split($1, part, "-") == 2) { days = part[1]; first = part[2] }
  print now - (days * 86400 + (NF == 3 ? first * 3600 + $2 * 60 + $3 : first * 60 + $2)) }'; }
# One setting the agent was started with.
given() { { tr '\\0' '\\n' < "/proc/$1/environ" || { ps -Eww -o command= -p "$1" || ps eww -o command= -p "$1"; } | tr ' ' '\\n'; } 2>/dev/null | sed -n "s/^$2=//p" | head -n 1; }
`;

/** The lines a script prints about the program in a terminal, on that terminal's machine.
 * @param {{ sh: string, power: string }} script */
export async function ask(terminal, script, ...args) {
  const pid = terminal?.foreground?.pid ?? terminal?.pid;
  if (!pid) return [];
  const found = await shell({ sh: SQL + HELP + script.sh, power: FAMILY + POWER_SQL + script.power }, [String(pid), ...args], machineOf(terminal.address));
  if (found.code === 4) throw new Error(found.stderr.trim());
  return found.stdout.split("\n").filter(Boolean);
}

/** Where the record may be, the likeliest first: `{ place, sure }`. A script puts "! " before a place
 * that needs no proof. Any other is taken once its words are seen on the terminal's screen. */
export const places = async (terminal, script, ...args) => (await ask(terminal, script, ...args))
  .map((line) => (line.startsWith("! ") ? { place: line.slice(2), sure: true } : { place: line, sure: false }));

/** Whether a conversation began together with its program: `at` in ms, `began` in s as `began` tells it. */
export const born = (at, began) => at > Number(began) * 1000 - 3000 && at < Number(began) * 1000 + 8000;

// The first line says where the piece starts and how long the record is. A piece always starts with a
// line: half a line may start with half a letter, and then its bytes can't be counted here.
const READ = { sh: `s=$(wc -c < "$1") || exit 3
s=$((s)); o=$2; skip=$5
[ "$o" -lt 0 ] && { o=$((s - $3)); skip=1; [ "$o" -le 0 ] && { o=0; skip=0; }; }
[ "$o" -gt "$s" ] && { o=0; skip=0; }
[ "$skip" = 1 ] && o=$((o + $(tail -c +$((o + 1)) "$1" | head -n 1 | wc -c)))
echo "$o $s"
tail -c +$((o + 1)) "$1" | head -c "$4"`,
  power: String.raw`$f = open $a[0]; if (!$f) { stop 'The record is gone' 3 }
$s = $f.Length; $o = [long]$a[1]; $most = [int]$a[3]; $skip = $a[4] -eq '1'; $b = New-Object byte[] 65536
if ($o -lt 0) { $o = $s - [long]$a[2]; $skip = $true; if ($o -le 0) { $o = 0; $skip = $false } }
if ($o -gt $s) { $o = 0; $skip = $false }
if ($skip) {
  $f.Position = $o
  while (($n = $f.Read($b, 0, $b.Length)) -gt 0) { $end = [Array]::IndexOf($b, [byte]10, 0, $n); if ($end -ge 0) { $o += $end + 1; break }; $o += $n }
}
say ([string]$o + ' ' + $s)
$f.Position = $o
while ($most -gt 0 -and ($n = $f.Read($b, 0, [Math]::Min($most, $b.Length))) -gt 0) { $sink.Write($b, 0, $n); $most -= $n }` };

export class Record {
  constructor(file, on, tail = TAIL) {
    this.file = file;
    this.on = on;
    this.tail = tail;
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
      const found = await shell(READ, [this.file, String(this.at), String(this.tail), String(piece), this.skip ? "1" : "0"], this.on);
      if (found.code !== 0) throw new Error(found.stderr.trim().split("\n").pop() || `exit ${found.code}`);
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

/** What stands in a text, as SQL writes it. */
export const quote = (text) => `'${String(text).replace(/'/g, "''")}'`;

const ROWS = { sh: `${SQL}sql "$1" "$2"`, power: `${POWER_SQL}$out = sql $a[0] $a[1]; if ($null -eq $out) { stop $wrong 1 }
$b = [Text.Encoding]::UTF8.GetBytes($out); $sink.Write($b, 0, $b.Length)` };

/** A conversation kept in a database. `about({ since, from, most })` gives the SQL for the rows that
 * changed, one JSON object to a row, each with its `key` first. The very first object says how far
 * this goes: `{ head, at, from, rows, cut }`. */
export class Rows {
  constructor(file, on, about, { most = 300, back = 2000 } = {}) {
    this.file = file;
    this.on = on;
    this.about = about;
    this.most = most; // How many messages are read, from the end.
    this.back = back; // A row may be stamped a moment before it can be seen, so the last ones are read twice.
    this.at = 0; // How far it has been read, as the database counts.
    this.from = null; // Where the first message that was read stands.
    this.keys = new Set();
    this.cut = false;
    this.anew = false;
  }

  async more() {
    const first = this.from === null;
    const { lines, head } = await this.read(first);
    if (!head) return [];
    for (const line of lines) { const key = /^\{"key":"([^"]*)"/.exec(line)?.[1]; if (key) this.keys.add(key); }
    // What was taken back is gone from the database. Then all of it is read again.
    const missing = this.keys.size - head.rows;
    if (first) { this.missing = missing; this.from = head.from ?? 0; this.cut = Boolean(head.cut); }
    else if (missing !== this.missing) this.anew = true;
    this.at = Math.max(this.at, head.at ?? 0);
    return lines;
  }

  async read(first) {
    for (;;) {
      let wrong = "";
      try {
        const found = await shell(ROWS, [this.file, this.about({ since: Math.max(0, this.at - this.back), from: this.from, most: this.most })], this.on);
        const lines = found.stdout.split("\n").filter(Boolean);
        if (found.code !== 0) wrong = found.stderr.trim().split("\n").pop() || `sql ${found.code}`;
        else if (!lines.length) return { lines, head: null };
        else { JSON.parse(lines.at(-1)); return { lines, head: JSON.parse(lines[0]) }; }
      } catch (error) { wrong = error instanceof Error ? error.message : String(error); }
      // It may have been too much to hand over at once.
      if (!first || this.most < 8) throw new Error(wrong);
      this.most = Math.floor(this.most / 4);
    }
  }
}
