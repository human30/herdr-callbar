// Codex keeps the record of each open conversation open. Unless it was started with --no-daemon, that is
// not done by the program in the terminal but by a server in the background, which all of them share.
// Then nothing says which conversation stands in which terminal, but when it began and its words.
import { Transcript } from "../from-herdr-chat/parse.js";
import { ask, born } from "../source.js";

const FIND = `own= # The server may be a child of the terminal that was first.
for p in "$1" $kids $grand; do case "$(ps -ww -o args= -p "$p" 2>/dev/null) " in *" app-server "*) ;; *) own="$own $p" ;; esac; done
records() { grep '/sessions/.*rollout-.*\\.jsonl$' | sort -u; }
found=$(files_of $own | records)
if [ -n "$found" ]; then echo own; else
  home=$(given "$1" CODEX_HOME); [ -d "$home" ] || home=$HOME/.codex
  at=$(began "$1"); echo "\${at:-0}"
  server=$(sed -n 's/.*"pid": *\\([0-9][0-9]*\\).*/\\1/p' "$home/app-server-daemon/daemon.pid" 2>/dev/null | head -n 1)
  [ -n "$server" ] && found=$(files_of "$server" | records)
  [ -n "$found" ] || found=$(ls -t "$home"/sessions/*/*/*/rollout-*.jsonl 2>/dev/null | head -n 12)
fi
printf '%s\\n' "$found" | while IFS= read -r file; do
  [ -f "$file" ] && printf '%s\\t%s\\n' "$file" "$(head -c 3000 "$file" | head -n 1)"
done`;

const part = (text, name) => { try { return JSON.parse(new RegExp(`"${name}":("(?:[^"\\\\]|\\\\.)*")`).exec(text)?.[1] ?? "null"); } catch { return null; } };

async function find(terminal) {
  const [first, ...rows] = await ask(terminal, FIND);
  const args = (terminal.foreground?.argv ?? terminal.argv ?? []).join(" ");
  const open = rows.map((row) => {
    const [place, head = ""] = row.split("\t"), id = /-([0-9a-f-]{36})\.jsonl$/.exec(place)?.[1] ?? place;
    const began = first !== "own" && born(Date.parse(part(head.slice(head.indexOf('"payload"')), "timestamp")), first);
    const helper = part(head, "thread_source") === "subagent" || head.includes('"source":{"subagent"');
    return { place, helper, named: args.includes(id), began, here: part(head, "cwd") === terminal.foreground?.cwd };
  }).filter((one) => !one.helper);
  if (first === "own") return open.map(({ place }) => ({ place, sure: open.length === 1 }));
  const weight = (one) => (one.named ? 4 : 0) + (one.began ? 2 : 0) + (one.here ? 1 : 0);
  open.sort((a, b) => weight(b) - weight(a));
  const alone = open.length > 0 && weight(open[0]) > 2 && (open.length === 1 || weight(open[1]) < weight(open[0]));
  return open.map(({ place }, n) => ({ place, sure: alone && n === 0 })).slice(0, 8);
}

export default { key: "codex", name: "Codex", known: /codex/, find, log: () => new Transcript("codex") };
