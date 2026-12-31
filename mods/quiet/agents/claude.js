// Claude Code. ~/.claude/sessions/<pid>.json names the session that is running now.
import { Transcript } from "../from-herdr-chat/parse.js";
import { places } from "../source.js";

const FIND = { sh: `for p in "$1" $kids; do
  f="\${CLAUDE_CONFIG_DIR:-$HOME/.claude}/sessions/$p.json"
  [ -f "$f" ] || continue
  id=$(sed -n 's/.*"sessionId"[[:space:]]*:[[:space:]]*"\\([^"]*\\)".*/\\1/p' "$f")
  [ -n "$id" ] || continue
  log=$(ls "\${CLAUDE_CONFIG_DIR:-$HOME/.claude}"/projects/*/"$id".jsonl 2>/dev/null | head -1)
  [ -n "$log" ] && echo "! $log" && exit 0
done`,
  power: String.raw`$home1 = given 'CLAUDE_CONFIG_DIR'; if (!$home1) { $home1 = $user + '/.claude' }
foreach ($p in $pids) {
  $id = field (text ($home1 + '/sessions/' + $p + '.json')) 'sessionId'; if (!$id) { continue }
  $log = within (folders ($home1 + '/projects')) ($id + '.jsonl') | Select-Object -First 1
  if ($log) { say ('! ' + (fwd $log.FullName)); exit 0 }
}
if ($a[1]) { newest (Get-ChildItem -LiteralPath ($home1 + '/projects/' + ($a[1] -replace '[^A-Za-z0-9]', '-')) -Filter '*.jsonl') 6 | ForEach-Object { say (fwd $_.FullName) } }` };

const idOf = (place) => place.split("/").pop().replace(/\.jsonl$/, "");

export default { key: "claude", name: "Claude Code", known: /claude/, find: (terminal) => places(terminal, FIND, terminal.foreground?.cwd ?? ""),
  log: () => new Transcript("claude"), fork: (name, place) => [name, "--resume", idOf(place), "--fork-session"] };
