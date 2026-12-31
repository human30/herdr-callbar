// How much of a plan is used up, and how much a model can hold, as the agent's own program tells it. That
// one is asked beside the conversation, for what it has ready to tell: no model answers, so it costs
// nothing of the plan, and its sign-in stays its own.
import { ask } from "./source.js";
import { parsed } from "./talk.js";

const TALK = { sh: `pid=$1
# The program of a name goes into $run: the very one in the terminal, or the one that the user's shell starts.
program() { run=
  for p in "$pid" $kids $grand; do
    one=$(readlink "/proc/$p/exe" 2>/dev/null || lsof -a -p "$p" -d txt -Fn 2>/dev/null | sed -n 's/^n//p' | head -n 1)
    case "$1 \${one##*/}" in "$1 $1"|"$1 $1"-bin*|"claude "[0-9]*.[0-9]*.[0-9]*) [ -x "$one" ] && { run=$one; return 0; } ;; esac
  done
  run=$("\${SHELL:-/bin/sh}" -lic "unalias $1 2>/dev/null; command -v $1" < /dev/null 2>/dev/null | grep '^/' | tail -n 1); [ -n "$run" ]; }
# knows <name> <word>: whether its help lists that word. One that has no such word might ask its model.
knows() { "$run" --help < /dev/null 2>&1 | grep -Eq "^[[:space:]]*($1 +)?$2([[:space:]]|$)"; }
# talk <what to say> <what its last answer has> <what each answer has> <words to start it with>
talk() { say=$1; last=$2; each=$3; shift 3
  box=$(mktemp -d) && mkfifo "$box/in" || return
  (cd "\${TMPDIR:-/tmp}" && exec "$run" "$@") < "$box/in" > "$box/out" 2>/dev/null & it=$!
  exec 3> "$box/in"; if [ -n "$say" ]; then (printf '%s\\n' "$say" >&3) 2>/dev/null; else exec 3>&-; fi
  n=0; until [ "$n" -ge 60 ] || ! kill -0 "$it" 2>/dev/null; do
    [ -n "$last" ] && grep -q -- "$last" "$box/out" && [ -z "$(tail -c 1 "$box/out")" ] && break
    sleep 0.25; n=$((n + 1))
  done
  exec 3>&-; grep -- "$each" "$box/out"
  n=0; until [ "$n" -ge 8 ] || ! kill -0 "$it" 2>/dev/null; do sleep 0.25; n=$((n + 1)); done
  kill "$it" 2>/dev/null; rm -f "$box/in" "$box/out"; rmdir "$box"; }
`,
  power: String.raw`function program($name) {
  foreach ($one in $ours) { if ($one.ExecutablePath -and (fwd $one.ExecutablePath).Split('/')[-1] -match ('^' + $name + '(-bin.*)?(\.exe)?$')) { return $one.ExecutablePath } }
  $all = @(Get-Command $name -CommandType Application | ForEach-Object { $_.Source }) # npm lays one for sh beside it.
  @($all | Where-Object { $_ -match '\.(exe|com|cmd|bat)$' }) + $all | Select-Object -First 1
}
function knows($name, $word) { [bool](([string](ran $run @('--help'))).Split([char]10) -cmatch ('^\s*(' + $name + ' +)?' + $word + '(\s|$)')) }
function talk($run, $say, $last, $each, $words) {
  $i = New-Object Diagnostics.ProcessStartInfo; $i.FileName = $run; $i.Arguments = (@($words | ForEach-Object { quoted $_ }) -join ' ')
  $i.WorkingDirectory = [IO.Path]::GetTempPath(); $i.UseShellExecute = $false; $i.CreateNoWindow = $true
  $i.RedirectStandardInput = $true; $i.RedirectStandardOutput = $true; $i.RedirectStandardError = $true; $i.StandardOutputEncoding = New-Object Text.UTF8Encoding $false
  try { [Console]::InputEncoding = New-Object Text.UTF8Encoding $false } catch { } # Else a mark may come first.
  try { $p = [Diagnostics.Process]::Start($i) } catch { return }
  $bad = $p.StandardError.ReadToEndAsync(); $end = [datetime]::UtcNow.AddSeconds(15)
  if ($say) { $p.StandardInput.Write($say + [char]10); $p.StandardInput.Flush() } else { $p.StandardInput.Close() }
  while (($left = ($end - [datetime]::UtcNow).TotalMilliseconds) -gt 0) {
    $next = $p.StandardOutput.ReadLineAsync(); if (!$next.Wait([int]$left) -or $null -eq $next.Result) { break }
    if ($next.Result.Contains($each)) { say $next.Result }
    if ($last -and $next.Result.Contains($last)) { break }
  }
  if ($say) { $p.StandardInput.Close() }; if (!$p.WaitForExit(2000)) { $p.Kill() }
}
` };

/** What an agent's program said, a line each. @param {{ sh: string, power: string }} script @param {string[]} args */
export const tell = (terminal, script, ...args) => ask(terminal, { sh: TALK.sh + script.sh, power: TALK.power + script.power }, ...args);

/** The one answer of a program that writes it over many lines. */
export const whole = (lines) => parsed(lines.slice(Math.max(0, lines.findIndex((line) => line.startsWith("{")))).join("\n"));

/** One limit of a plan. `only` says which models it is for.
 * @param {number} percent how much is used @param {number} minutes how long it runs @param {string | number | null | undefined} resets
 * @param {string} [of] @param {RegExp | null} [only] */
export function limit(percent, minutes, resets, of = "", only = null) {
  const at = typeof resets === "string" ? Date.parse(resets) : Number(resets ?? 0);
  return typeof percent === "number" && minutes > 0 ? [{ share: Math.min(1, Math.max(0, percent / 100)), minutes, resets: at > 1e12 ? at : null, of, only }] : [];
}

/** `max` is Max, `chatgpt_plus` Plus. */
export const planName = (name) => (typeof name === "string" && /^[a-z][a-z_ ]*$/i.test(name) ? name.replace(/^(chatgpt|claude)[_ ]/i, "").split(/[_ ]/).map((word) => word[0]?.toUpperCase() + word.slice(1)).join(" ") : "");

/** A number as a program shows it: 195k, 1.0M, 12,345. */
export function count(text) {
  const [, number, unit = ""] = /^([\d.,]+)([km])?$/i.exec(text ?? "") ?? [];
  return number ? Math.round(Number(number.replace(/,/g, "")) * ({ k: 1e3, m: 1e6 }[unit.toLowerCase()] ?? 1)) : null;
}
