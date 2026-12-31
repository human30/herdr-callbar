// Antigravity names its conversation as it is started, or by what it holds open.
import { Transcript } from "../from-herdr-chat/parse.js";
import { places } from "../source.js";

const FIND = { sh: `[ -n "$2" ] && { for name in transcript_full transcript; do # Any that was written lately.
  ls -t "$HOME"/.gemini/antigravity-cli/brain/*/.system_generated/logs/$name.jsonl 2>/dev/null | head -n 8; done; exit 0; }
ids=$(ps -o args= -p "$1" $(for k in $kids $grand; do echo "-p $k"; done) 2>/dev/null | grep -Eo -- '--conversation[= ][0-9a-fA-F-]{36}' | grep -Eo '[0-9a-fA-F-]{36}')
[ -n "$ids" ] || ids=$(open_files "$1" | grep -Eo '/antigravity-cli/(presence|conversations|brain)/[0-9a-fA-F-]{36}' | grep -Eo '[0-9a-fA-F-]{36}$' | sort -u)
best=""
for id in $ids; do for name in transcript_full transcript; do
  log="$HOME/.gemini/antigravity-cli/brain/$id/.system_generated/logs/$name.jsonl"
  [ -f "$log" ] || continue
  head -n 1 "$log" 2>/dev/null | grep -q '"USER_INPUT"' || break
  if [ -z "$best" ] || [ "$log" -nt "$best" ]; then best="$log"; fi
  break
done; done
[ -n "$best" ] && printf '! %s\\n' "$best"`,
  power: String.raw`$brain = $user + '/.gemini/antigravity-cli/brain'
function logs($folders) {
  foreach ($one in $folders) { foreach ($name in 'transcript_full', 'transcript') {
    $log = Get-Item -LiteralPath ($one.FullName + '/.system_generated/logs/' + $name + '.jsonl'); if (!$log) { continue }
    if ($a[1] -or (first $log.FullName).Contains('USER_INPUT')) { $log }; break
  } }
}
$ids = @($ours | ForEach-Object { [regex]::Matches([string]$_.CommandLine, '--conversation[= ]\x22?([0-9a-fA-F-]{36})') } | ForEach-Object { $_.Groups[1].Value })
$log = if (!$a[1]) { newest (logs @($ids | ForEach-Object { Get-Item -LiteralPath ($brain + '/' + $_) })) 1 }
if ($log) { say ('! ' + (fwd $log.FullName)); exit 0 }
newest (logs (newest (folders $brain) 40)) 8 | ForEach-Object { say (fwd $_.FullName) }` };

const idOf = (place) => /\/brain\/([^/]+)\//.exec(place)?.[1] ?? "";

export default {
  key: "agy", name: "Antigravity", known: /^(agy|antigravity)$/, find: (terminal, any = false) => places(terminal, FIND, any ? "1" : ""), log: () => new Transcript("agy"),
  // It copies a conversation once that is open, and then says how to go back: "/resume <the first one>".
  fork: (name, place) => [name, "--conversation", idOf(place)],
  copies: { type: "/fork", shows: (screen, place) => screen.replace(/\s/g, "").includes(`/resume${idOf(place)}`) },
};
