// Claude Code. ~/.claude/sessions/<pid>.json names the session that is running now.
import { Transcript } from "../from-herdr-chat/parse.js";
import { places } from "../source.js";

const FIND = `for p in "$1" $kids; do
  f="\${CLAUDE_CONFIG_DIR:-$HOME/.claude}/sessions/$p.json"
  [ -f "$f" ] || continue
  id=$(sed -n 's/.*"sessionId"[[:space:]]*:[[:space:]]*"\\([^"]*\\)".*/\\1/p' "$f")
  [ -n "$id" ] || continue
  log=$(ls "\${CLAUDE_CONFIG_DIR:-$HOME/.claude}"/projects/*/"$id".jsonl 2>/dev/null | head -1)
  [ -n "$log" ] && echo "! $log" && exit 0
done`;

export default { key: "claude", name: "Claude Code", known: /claude/, find: (terminal) => places(terminal, FIND), log: () => new Transcript("claude") };
