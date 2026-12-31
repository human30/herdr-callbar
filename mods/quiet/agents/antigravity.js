// Antigravity names its conversation as it is started, or by what it holds open.
import { Transcript } from "../from-herdr-chat/parse.js";
import { limit, tell, whole } from "../plan.js";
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

// `agy usage` tells the limits of each group of models, and what is left of them.
const ASK = { sh: `program agy && knows agy usage && talk "" "" "" usage --json`,
  power: String.raw`$run = program 'agy'; if ($run -and (knows 'agy' 'usage')) { talk $run '' '' '' @('usage', '--json') }` };
const MODELS = [[/^gemini/, /gemini/i], [/^3p/, /claude|gpt|opus|sonnet|haiku/i]];

async function tells(terminal) {
  const groups = whole(await tell(terminal, ASK))?.command?.data?.groups;
  if (!groups) return {};
  return { plan: { name: "", limits: groups.flatMap(({ name, buckets }) => (buckets ?? []).filter((one) => !one.disabled && typeof one.remaining_fraction === "number")
    .flatMap((one) => limit(100 - one.remaining_fraction * 100, { "5h": 300, weekly: 10080 }[one.window] ?? 0, one.reset_time, name.replace(/ models$/i, ""), MODELS.find(([id]) => id.test(one.id ?? ""))?.[1] ?? null))
    .sort((a, b) => a.minutes - b.minutes)) } };
}
/** Only where it is set to show it: "ctx 42%". */
const fills = (screen) => { const share = /\bctx (\d+)%/.exec(screen)?.[1]; return share ? { share: Number(share) / 100 } : null; };

export default {
  key: "agy", name: "Antigravity", known: /^(agy|antigravity)$/, find: (terminal, any = false) => places(terminal, FIND, any ? "1" : ""), log: () => new Transcript("agy"), tells, fills, usual: "gemini",
  guess: (_used, _asked, model) => (/gemini/i.test(model ?? "gemini") ? 1048576 : null),
  // It copies a conversation once that is open, and then says how to go back: "/resume <the first one>".
  fork: (name, place) => [name, "--conversation", idOf(place)],
  copies: { type: "/fork", shows: (screen, place) => screen.replace(/\s/g, "").includes(`/resume${idOf(place)}`) },
};
