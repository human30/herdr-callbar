// The Hermes CLI keeps every conversation in one database, a row to a message. Rows are not removed: one
// that was taken back or summed up is marked. Since version 1 it is not the program in the terminal that
// writes there but Hermes's gateway, and that program notes which conversation it has open: the one with
// --tui in a file by itself, the other in a list. Older versions don't tell Herdr how they are doing.
import { fromDataUrl } from "../from-herdr-chat/parse.js";
import { count } from "../plan.js";
import { ask, born, quote, Rows, same } from "../source.js";
import { parsed, Retold } from "../talk.js";

const SHAPE = "select ',' || group_concat(name) || ',' from (select name from pragma_table_info('messages') union all select name from pragma_table_info('sessions'))";
// Summing up may go on in another one.
const LAST = (id) => `with recursive line(id, n) as (select id, 0 from sessions where id = '${id}' union all select s.id, n + 1 from line join sessions p on p.id = line.id
      join sessions s on s.parent_session_id = p.id where p.end_reason = 'compression' and s.started_at >= p.ended_at - 1 and s.source not in ('subagent', 'tool') and n < 200) select id from line order by n desc limit 1`;
const LATEST = (kind) => `select json_object('id', s.id, 'made', s.started_at, 'folder', s.cwd, 'over', s.ended_at) from sessions s where ${kind} not in ('desktop', 'gui', 'subagent', 'tool', 'oneshot', 'cron', 'kanban', 'api_server', 'webhook')
    order by ifnull((select max(timestamp) from messages where session_id = s.id), s.started_at) desc limit 12`;

const FIND = { sh: `began=$(began "$1"); open=; homes=
said() { sed -n 's/.*"session_id": *"\\([^"]*\\)".*/\\1/p' "$1" | head -n 1; }
for p in "$1" $kids $grand; do
  note=$(given "$p" HERMES_TUI_ACTIVE_SESSION_FILE); home=$(given "$p" HERMES_HOME)
  [ -d "$home" ] && homes="$homes$home
"
  [ -z "$open" ] && [ -f "$note" ] && open=$(said "$note")
done
if [ -z "$open" ] && ps -ww -o comm= -p "$1" $(for p in $kids $grand; do echo "-p $p"; done) 2>/dev/null | grep -Eq '(^|/)node$'; then
  tmp=\${TMPDIR:-$(getconf DARWIN_USER_TEMP_DIR 2>/dev/null || echo /tmp)}; tmp=\${tmp%/}
  for note in "$tmp"/hermes-tui-active-session-*.json; do # Its settings can't be read, but there may be one note only.
    [ -f "$note" ] && [ "$(stat -c %Y "$note" 2>/dev/null || stat -f %m "$note")" -ge "$((began - 3))" ] || continue
    got=$(said "$note"); [ -n "$got" ] || continue
    case "$open " in *" $got "*) ;; *) open="$open $got" ;; esac
  done
  case "$open" in " "*" "*) open= ;; esac
fi
root=$(printf '%s' "$homes" | head -n 1 | sed 's#/profiles/[^/]*/*$##'); root=\${root:-$HOME/.hermes}
named() { [ "$1" = default ] && echo "$root" || echo "$root/profiles/$1"; }
homes=$({ open_files "$1" | sed -n 's#/state\\.db$##p'; [ -n "$2" ] && named "$2"; printf '%s' "$homes"
  name=$(head -n 1 "$root/active_profile"); [ -n "$name" ] && named "$name"
  echo "$root"; for one in "$root"/profiles/*; do echo "$one"; done; } 2>/dev/null | awk '!seen[$0]++')
echo "\${began:-0} $(date -r "\${began:-0}" +%Y%m%d_%H%M%S 2>/dev/null || date -d "@\${began:-0}" +%Y%m%d_%H%M%S)"
[ -n "$open" ] || open=$(printf '%s\\n' "$homes" | while IFS= read -r home; do awk -v RS='}' -v ours=" $1 $kids $grand " '
  /"session_id"/ { id = pid = $0; sub(/.*"session_id": *"/, "", id); sub(/".*/, "", id); sub(/.*"pid": */, "", pid); sub(/[^0-9].*/, "", pid)
    if (index(ours, " " pid " ")) print id }' "$home/runtime/active_sessions.json" 2>/dev/null; done | tail -n 1)
id=$(printf '%s' "$open" | tr -cd 'A-Za-z0-9_.:-')
seen=0; printf '%s\\n' "$homes" | while IFS= read -r home; do
  db="$home/state.db"; [ -f "$db" ] && [ "$seen" -lt 3 ] || continue
  has=$(sql "$db" "${SHAPE}" </dev/null) || exit 4
  shape=0; case "$has" in *,display_kind,*) shape=1 ;; esac; case "$has" in *,display_metadata,*) shape=2 ;; esac
  kind=s.source; case "$has" in *,created_source,*) kind="case s.source when 'local' then ifnull(s.created_source, '') else s.source end" ;; esac
  if [ -n "$id" ]; then
    last=$(sql "$db" "${LAST("$id")}" </dev/null)
    [ -n "$last" ] && { printf '%s\\t%s\\n{"id":"%s","open":true}\\n' "$db" "$shape" "$last"; break; }
    continue
  fi
  seen=$((seen + 1)); printf '%s\\t%s\\n' "$db" "$shape"
  sql "$db" "${LATEST("$kind")}" </dev/null
done`,
  power: String.raw`$root = given 'HERMES_HOME'; if ($root) { $root = $root -replace '[\\/]profiles[\\/][^\\/]+[\\/]*$', '' } else { $root = $env:LOCALAPPDATA + '/hermes' }
$names = @($a[1], (first ($root + '/active_profile'))) | Where-Object { $_ -and $_ -ne 'default' }
$homes = @($names | ForEach-Object { $root + '/profiles/' + $_ }) + @($root, ($user + '/.hermes')) + @(folders ($root + '/profiles') | ForEach-Object { $_.FullName })
if ($a[1] -eq 'default') { $homes = @($root) + $homes }
$homes = @($homes | ForEach-Object { fwd $_ } | Select-Object -Unique)
$when = [datetime]::SpecifyKind([datetime]'1970-01-01', 'Utc').AddSeconds($began)
say ([string]$began + ' ' + $when.ToLocalTime().ToString('yyyyMMdd_HHmmss'))
$id = ''
if ($ours | Where-Object { $_.Name -match '^node' }) { # The program that --tui starts.
  $notes = @(Get-ChildItem -LiteralPath ([IO.Path]::GetTempPath()) -File -Filter 'hermes-tui-active-session-*.json' | Where-Object { $_.LastWriteTimeUtc -ge $when.AddSeconds(-3) })
  $open = @($notes | ForEach-Object { field (text $_.FullName) 'session_id' } | Select-Object -Unique); if ($open.Count -eq 1) { $id = $open[0] }
}
if (!$id) { foreach ($one in $homes) { foreach ($row in (ConvertFrom-Json (text ($one + '/runtime/active_sessions.json')))) { if ($pids -contains $row.pid) { $id = $row.session_id } } } }
$id = $id -replace '[^A-Za-z0-9_.:-]', ''; $seen = 0
foreach ($one in $homes) {
  $db = $one + '/state.db'; if ($seen -ge 3 -or !(Test-Path -LiteralPath $db)) { continue }
  $has = sql $db $a[2]; if ($null -eq $has) { stop $wrong 4 }
  $shape = if ($has.Contains(',display_metadata,')) { 2 } elseif ($has.Contains(',display_kind,')) { 1 } else { 0 }
  if ($id) {
    $last = [string](sql $db $a[3].Replace('SESSION', $id)); if (!$last.Trim()) { continue }
    say ($db + [char]9 + $shape); say ('{~id~:~' + $last.Trim() + '~,~open~:true}').Replace('~', [string][char]34); break
  }
  $kind = if ($has.Contains(',created_source,')) { 'case s.source when ''local'' then ifnull(s.created_source, '''') else s.source end' } else { 's.source' }
  $seen++; say ($db + [char]9 + $shape); say (sql $db $a[4].Replace('KIND', $kind))
}` };

// A conversation's id begins with the time Hermes was started, as the clock there showed it.
const clock = (text) => { const [y, m, d, h, min, s] = (/^(\d{4})(\d\d)(\d\d)_(\d\d)(\d\d)(\d\d)/.exec(text ?? "") ?? []).slice(1).map(Number); return Date.UTC(y, m - 1, d, h, min, s); };

async function find(terminal) {
  const argv = terminal.foreground?.argv ?? terminal.argv ?? [], at = argv.findIndex((one) => /^(-p|--profile)(=|$)/.test(one));
  const [times, ...lines] = await ask(terminal, FIND, at < 0 ? "" : argv[at].includes("=") ? argv[at].split("=")[1] : argv[at + 1] ?? "", SHAPE, LAST("SESSION"), LATEST("KIND"));
  const [began, shown] = (times ?? "").split(" "), found = [];
  let base = "";
  for (const line of lines) {
    const row = parsed(line);
    if (!row) { base = line; continue; }
    if (row.open || row.made > Number(began) - 5 || (!row.over && (!row.folder || same(row.folder, terminal.foreground?.cwd))))
      found.push({ place: `${base}\t${row.id}`, sure: Boolean(row.open) || born(clock(row.id), clock(shown) / 1000) });
  }
  return found.slice(0, 6);
}

const LONG = 12000, HUGE = 3000000;

function open(place, on, brief) {
  const [db, kinds, id] = place.split("\t"), one = quote(id);
  // Content that is more than text begins with a zero byte, which ends a text in SQL.
  const content = `case when length(cast(content as blob)) > ${HUGE} then '' when substr(cast(content as blob), 1, 1) = x'00' then cast(substr(cast(content as blob), 2) as text)
    when role = 'tool' then substr(content, 1, ${LONG}) else content end`;
  return new Rows(db, on, ({ since, from, most }) => `with near as (select id from messages where session_id = ${one} and id >= ${from ?? `ifnull((select min(id) from (select id from messages where session_id = ${one} order by id desc limit ${most})), 0)`})
    select json_object('head', 1, 'at', (select max(id) from near), 'from', (select min(id) from near), 'rows', (select count(*) from near), 'model', model,
      'cut', exists (select 1 from messages where session_id = ${one} and id < (select min(id) from near)), 'gone', (select group_concat(id) from messages where id in near and active = 0 and compacted = 0),
      'summed', (select group_concat(id) from messages where id in near and compacted = 1)) from sessions where id = ${one}
    union all select json_object('key', cast(id as text), 'role', role, 'content', ${content}, 'calls', tool_calls, 'call', tool_call_id, 'tool', tool_name, 'at', timestamp, 'why', ifnull(reasoning, reasoning_content), 'end', finish_reason${Number(kinds) > 0 ? ", 'kind', display_kind" : ""}${Number(kinds) > 1 ? ", 'about', display_metadata" : ""})
      from messages where id in near and id >= ${since}`, { most: brief ? 12 : 600, back: 6 });
}

const text = (content) => (Array.isArray(content) ? content.filter((one) => one.type === "text" || one.type === "input_text").map((one) => one.text).join("\n") : content ?? "");
const pictures = (content) => (Array.isArray(content) ? content : []).flatMap((one) => [fromDataUrl(one.image_url?.url ?? one.image_url)].filter(Boolean));
const NEWS = /^(async_delegation_complete|process_complete|auto_continue|model_switch|personality_switch|plugin_card|completion_note|background_result)$/; // Hermes wrote these, not the user.

/** What was typed, where a skill was called: Hermes puts the whole skill in its place. */
function typed(said) {
  const name = /^\[IMPORTANT: The user has invoked the "([^"]*)"/.exec(said)?.[1];
  if (!name) return said;
  const mark = "The user has provided the following instruction alongside the skill invocation: ", at = said.lastIndexOf(mark);
  const more = at < 0 ? /\nUser instruction: ([\s\S]*?)\n\n\[Loaded as part of the /.exec(said)?.[1] ?? "" : said.slice(at + mark.length).split("\n\n[Runtime note:")[0];
  return `${name.startsWith("/") ? "" : "/"}${name} ${more}`.trim();
}
const STEERED = /\[[^\]\n]*\]\n([\s\S]*?)\n\[[^\]\n]*\]\s*$/;

class Log extends Retold {
  take(row, line) {
    if (!row.head) return this.keep(row.key, row, line);
    this.named = row.model;
    const marks = `${row.gone ?? ""}|${row.summed ?? ""}`;
    if (marks === this.marks) return;
    this.marks = marks;
    this.gone = new Set((row.gone ?? "").split(","));
    this.summedUp = new Set((row.summed ?? "").split(","));
    this.stale = true;
    this.revision++;
  }

  tell(talk) {
    if (this.named) talk.modelSettings(this.named);
    const rows = [...this.rows.values()].map(({ row }) => row).filter((row) => !this.gone?.has(row.key)).sort((a, b) => Number(a.key) - Number(b.key));
    // Summing up writes what stays once more, after the rows it stands for.
    const same = (row) => [row.role, row.content, row.calls, row.call].join("\n");
    const before = new Set(rows.filter((row) => this.summedUp?.has(row.key)).map(same));
    let again = false;
    for (const row of rows) {
      if (this.summedUp?.has(row.key)) again = true;
      else if (again && row.role !== "system" && !/^\[CONTEXT (COMPACTION|SUMMARY)/.test(text(row.content))) { if (before.has(same(row))) continue; again = false; }
      this.message(talk, row);
    }
  }

  message(talk, row) {
    const content = row.content?.startsWith("json:") ? parsed(row.content.slice(5)) : row.content, at = row.at * 1000;
    if (row.kind === "hidden") return;
    if (row.role === "user" && (NEWS.test(row.kind ?? "") || row.kind === "internal_notification")) {
      const about = parsed(row.about) ?? {}, news = about.display_text?.trim();
      if (NEWS.test(row.kind) || about.presentation === "notice") return news ? talk.push({ kind: "output", text: news, error: false }) : undefined;
    }
    if (/^\[CONTEXT (COMPACTION|SUMMARY)/.test(text(content))) return talk.summed();
    if (row.role === "user") talk.says(row.kind === "steer" ? STEERED.exec(text(content))?.[1] ?? text(content) : typed(text(content)), pictures(content), at);
    else if (row.role === "assistant") {
      if (row.why) talk.thinking(row.why);
      talk.assistant(text(content));
      for (const call of parsed(row.calls) ?? []) {
        const input = parsed(call.function?.arguments) ?? {};
        if (call.function?.name !== "clarify" || !talk.asks(call.id, input)) talk.toolUse(call.id, call.function?.name, input);
      }
      if (row.end && row.end !== "tool_calls") talk.ends(at);
    } else if (row.role === "tool") {
      if (talk.questionCallIds.has(row.call)) return void talk.answerQuestion(parsed(content)?.user_response ?? null, row.call);
      const report = parsed(content); // Most tools answer with a report.
      const plain = report && !Array.isArray(report) ? report.output ?? report.content ?? report.diff ?? report.error ?? report.message : null;
      talk.result(row.call, typeof plain === "string" ? plain : text(content), { exit: Number.isInteger(report?.exit_code) ? report.exit_code : null, error: Boolean(report?.error) || report?.success === false, images: pictures(content) });
    }
  }
}

/** "⚕ the model │ 900/200K │ [░░░░░] 0% │", in its last lines. */
const fills = (screen) => { const [, used, size] = [...screen.trimEnd().split("\n").slice(-12).join("\n").matchAll(/(?:│|·|\s)\s*[~≈]?([\d.]+[km]?)\/([\d.]+[km])\s*(?:│|·|\[|$)/gim)].at(-1) ?? []; return size ? { used: count(used), size: count(size) } : null; };

export default {
  key: "hermes", name: "Hermes", known: /^hermes(-agent)?$/, find, open, log: () => new Log(), fills, stop: ["ctrl+c"],
  state: (screen) => (/↑\/↓ to select, Enter to confirm|^\s*⚠ ❯/m.test(screen) ? "blocked" : /│ ⏱ /.test(screen) ? "working" : "idle"),
};
