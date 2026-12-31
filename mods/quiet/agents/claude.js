// Claude Code. ~/.claude/sessions/<pid>.json names the session that is running now.
import { Transcript } from "../from-herdr-chat/parse.js";
import { limit, planName, tell } from "../plan.js";
import { places } from "../source.js";
import { parsed } from "../talk.js";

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

// Its /usage and /context, asked the way that programs ask for them. A key or a server of one's own is
// paid for in another way than by the plan that is signed in to.
const ASK = { sh: `for name in ANTHROPIC_API_KEY ANTHROPIC_AUTH_TOKEN ANTHROPIC_BASE_URL CLAUDE_CODE_USE_BEDROCK CLAUDE_CODE_USE_VERTEX; do
  [ -n "$(given "$1" "$name")" ] && { echo '{"other":true}'; break; }
done
home=$(given "$1" CLAUDE_CONFIG_DIR); [ -d "$home" ] && export CLAUDE_CONFIG_DIR="$home"
export ENABLE_CLAUDEAI_MCP_SERVERS=0; said=$2; shift 2
program claude && talk "$said" '"request_id":"last"' '"request_id":"l' "$@"`,
  power: String.raw`foreach ($name in 'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX') { if (given $name) { say '{"other":true}'; break } }
$env:CLAUDE_CONFIG_DIR = given 'CLAUDE_CONFIG_DIR'; $env:ENABLE_CLAUDEAI_MCP_SERVERS = '0'; $run = program 'claude'
if ($run) { talk $run $a[1] '"request_id":"last"' '"request_id":"l' @($a | Select-Object -Skip 2) }` };
const WORDS = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--strict-mcp-config", "--no-session-persistence", "--settings", '{"disableAllHooks":true}'];

async function tells(terminal, model, sized) {
  const asks = [["first", { subtype: "initialize" }], [sized ? "last" : "limits", { subtype: "get_usage", skip_behaviors: true }], ...(sized ? [] : [["last", { subtype: "get_context_usage" }]])];
  const said = asks.map(([id, request]) => JSON.stringify({ type: "control_request", request_id: id, request })).join("\n");
  const rows = (await tell(terminal, ASK, said, ...WORDS, ...(model ? ["--model", model] : []))).map(parsed);
  const told = (id) => rows.find((row) => row?.response?.request_id === id)?.response.response;
  const usage = told(asks[1][0]), size = sized ? null : told("last")?.rawMaxTokens ?? told("last")?.maxTokens;
  if (!usage) return { size };
  const all = usage.rate_limits_available && !rows.some((row) => row?.other) ? usage.rate_limits : {};
  if (!all) return { size }; // It has a plan, and could not see it just now.
  const scoped = all.model_scoped?.map((one) => [one.display_name, one.utilization, one.resets_at])
    ?? (all.limits ?? []).filter((one) => one.kind === "weekly_scoped").map((one) => [one.scope?.model?.display_name, one.percent, one.resets_at]);
  for (const name of ["Opus", "Sonnet"]) if (all[`seven_day_${name.toLowerCase()}`]) scoped.push([name, all[`seven_day_${name.toLowerCase()}`].utilization, all[`seven_day_${name.toLowerCase()}`].resets_at]);
  return { size, plan: { name: planName(usage.subscription_type), limits: [
    ...limit(all.five_hour?.utilization, 300, all.five_hour?.resets_at), ...limit(all.seven_day?.utilization, 10080, all.seven_day?.resets_at),
    ...scoped.filter(([name]) => name).flatMap(([name, used, resets]) => limit(used, 10080, resets, name, new RegExp(name.replace(/[^a-z0-9]+/gi, ".*"), "i")))] } };
}

export default { key: "claude", name: "Claude Code", known: /claude/, find: (terminal) => places(terminal, FIND, terminal.foreground?.cwd ?? ""),
  tells, guess: (used, asked) => (used > 200000 ? 1000000 : asked ? 200000 : null), log: () => new Transcript("claude"), fork: (name, place) => [name, "--resume", idOf(place), "--fork-session"] };
