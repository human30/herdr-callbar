// Codex keeps its own record open. With two open, neither is surely the one on the screen.
import { Transcript } from "../from-herdr-chat/parse.js";
import { places } from "../source.js";

const FIND = `found=$(open_files "$1" | grep '/sessions/.*rollout-.*\\.jsonl$' | sort -u)
[ "$(printf '%s\\n' "$found" | grep -c .)" = 1 ] && printf '! %s\\n' "$found"`;

export default { key: "codex", name: "Codex", known: /codex/, find: (terminal) => places(terminal, FIND), log: () => new Transcript("codex") };
