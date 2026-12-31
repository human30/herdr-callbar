// OpenCode, 1 and 2: a database for all conversations. A message there has its parts in rows of their
// own, which change as a tool runs. OpenCode 1 doesn't tell Herdr how it is doing.
import { fromDataUrl } from "../from-herdr-chat/parse.js";
import { count } from "../plan.js";
import { ask, onWindows, quote, Rows, same } from "../source.js";
import { inside, parsed, Retold } from "../talk.js";

const SHAPE = "select ifnull(group_concat(name), '') from sqlite_master where name in ('session', 'session_v2', 'session_part')";
const LATEST = (table) => `select json_object('id', id, 'title', title, 'folder', directory, 'at', time_updated) from ${table} where parent_id is null order by time_updated desc limit 40`;

const FIND = { sh: `found=$(open_files "$1" | grep '/opencode[^/]*\\.db$' | sort -u)
data=$(given "$1" XDG_DATA_HOME)
[ -n "$found" ] || found=$(ls -t "\${data:-\${XDG_DATA_HOME:-$HOME/.local/share}}"/opencode/opencode*.db 2>/dev/null | head -n 3)
echo "{\\"began\\": $(began "$1")}"
printf '%s\\n' "$found" | while IFS= read -r db; do
  [ -f "$db" ] || continue
  has=$(sql "$db" "${SHAPE}" </dev/null) || exit 4
  case ",$has," in *,session_v2,*) table=session_v2 ;; *,session,*) table=session ;; *) continue ;; esac
  case ",$has," in *,session_part,*) parts=1 ;; *) parts=0 ;; esac
  printf '%s\\t%s\\t%s\\n' "$db" "$table" "$parts"
  sql "$db" "${LATEST("$table")}" </dev/null
done`,
  power: `$data = given 'XDG_DATA_HOME'; if (!$data) { $data = $user + '/.local/share' }
say ('{' + [char]34 + 'began' + [char]34 + ':' + $began + '}')
foreach ($db in newest (Get-ChildItem -LiteralPath ($data + '/opencode') -File -Filter 'opencode*.db') 3) {
  $has = sql $db.FullName $a[1]; if ($null -eq $has) { stop $wrong 4 }
  $has = $has.Trim().Split(','); $table = if ($has -contains 'session_v2') { 'session_v2' } elseif ($has -contains 'session') { 'session' } else { continue }
  say ((fwd $db.FullName) + [char]9 + $table + [char]9 + [int]($has -contains 'session_part'))
  say (sql $db.FullName $a[2].Replace('TABLE', $table))
}` };

const UNNAMED = /^(New|Child) session - /;

/** Which conversation is open: OpenCode 2 names its ids to Herdr, and both put its name into the
 * terminal's title, cut short where it is long. */
export async function find(terminal, any = false) {
  const rows = [];
  let base = "";
  for (const line of await ask(terminal, FIND, SHAPE, LATEST("TABLE"))) {
    const row = parsed(line);
    if (row) rows.push({ ...row, base }); else base = line;
  }
  if (any) return rows.filter((row) => row.id).slice(0, 8).map((row) => ({ place: `${row.base}\t${row.id}`, sure: false })); // The latest first.
  const began = (rows.find((row) => row.began)?.began ?? 0) * 1000 - 3000;
  const shown = /^OC \| (.*)$/.exec(terminal.title ?? "")?.[1] ?? "";
  const named = (title) => Boolean(title) && (title === shown || title === terminal.report?.title || (shown.endsWith("…") && title.startsWith(shown.slice(0, -1))));
  const told = Object.keys(terminal.records ?? {});
  const args = (terminal.foreground?.argv ?? terminal.argv ?? []).join(" ");
  const weight = (row) => (told.includes(row.id) ? 4 : 0) + (named(row.title) ? 3 : 0) + (args.includes(row.id) ? 1 : 0)
    + (same(row.folder ?? "", terminal.foreground?.cwd) ? 1 : 0) + (!shown && UNNAMED.test(row.title ?? "") ? 1 : 0);
  const open = rows.filter((row) => row.id && (told.includes(row.id) || named(row.title) || (!shown && row.at >= began && same(row.folder ?? "", terminal.foreground?.cwd))))
    .map((row) => ({ row, weight: weight(row) })).sort((a, b) => b.weight - a.weight || b.row.at - a.row.at);
  const sure = open.length > 0 && open[0].weight >= 4 && (open.length === 1 || open[1].weight < open[0].weight);
  return open.map(({ row }, n) => ({ place: `${row.base}\t${row.id}`, sure: sure && n === 0 })).slice(0, sure ? 1 : 6);
}

const LONG = 8000, HUGE = 3000000; // Of a tool's output, and of a row with a picture in it.

function rowsOf(place, on, brief) {
  const [db, table, parts, id] = place.split("\t"), one = quote(id);
  const second = table === "session_v2";
  const message = second ? "session_message" : "message", part = second ? "session_part" : "part";
  const own = second ? "'type', type, 'seq', seq," : "";
  const key = second ? "message_id || '/' || ordinal" : "id", order = second ? "ordinal" : "id";
  const slim = second
    ? `case when length(data) > ${HUGE} then json_remove(data, '$.state.content', '$.native', '$.state.metadata')
        when json_extract(data, '$.state.content[0].type') = 'text' then json_set(json_remove(data, '$.native', '$.state.metadata'), '$.exit', json_extract(data, '$.state.metadata.exit'), '$.state.content[0].text', substr(json_extract(data, '$.state.content[0].text'), 1, ${LONG}))
        else json_remove(data, '$.native', '$.state.metadata.files') end`
    : `case when length(data) > ${HUGE} then json_remove(data, '$.url', '$.state.output', '$.state.attachments', '$.state.metadata')
        when json_extract(data, '$.type') = 'tool' then json_set(json_remove(data, '$.state.metadata'), '$.exit', json_extract(data, '$.state.metadata.exit'), '$.state.output', substr(json_extract(data, '$.state.output'), 1, ${LONG}))
        else json(data) end`;
  const withParts = !second || parts === "1";
  return new Rows(db, on, ({ since, from, most }) => `with near as (select id from ${message} where session_id = ${one} and time_created >= ${from ?? `ifnull((select min(t) from (select time_created as t from ${message} where session_id = ${one} order by time_created desc limit ${most})), 0)`})
    select json_object('head', 1, 'at', max(ifnull((select max(time_updated) from ${message} where session_id = ${one}), 0), ${withParts ? `ifnull((select max(time_updated) from ${part} where session_id = ${one}), 0)` : "0"}),
      'from', (select min(time_created) from ${message} where id in near), 'rows', (select count(*) from near)${withParts ? ` + (select count(*) from ${part} where message_id in near)` : ""},
      'cut', (select count(*) from ${message} where session_id = ${one}) > (select count(*) from near), 'revert', case when json_valid(revert) then json(revert) end) from ${table} where id = ${one}
    union all select json_object('key', id, 't', time_created, ${own} 'data', json(case when length(data) > ${HUGE} then json_remove(data, '$.files', '$.output') else json_remove(data, '$.summary.diffs') end)) from ${message} where id in near and time_updated >= ${since}
    ${withParts ? `union all select json_object('key', ${key}, 'of', message_id, 'n', ${order}, 'data', json(${slim})) from ${part} where message_id in near and time_updated >= ${since}` : ""}`,
  { most: brief ? 12 : 300 });
}

const pictures = (files) => (files ?? []).flatMap((file) => {
  const media = file.mime ?? "";
  if (!media.startsWith("image/")) return [];
  const url = file.url ?? file.uri ?? "";
  return file.data ? inside(media, file.data) : url.startsWith("file://") ? [{ path: decodeURI(url.slice(7)) }] : [fromDataUrl(url)].filter(Boolean);
});

const TOLD = ["user", "assistant", "idle", "compaction", "shell"];

class Log extends Retold {
  take(row, line) {
    if (!row.head) return this.keep(row.key, row, line);
    // An undone message stays in the database until the next one is sent.
    const undone = row.revert?.messageID ?? null;
    if (undone !== this.undone) { this.undone = undone; this.stale = true; this.revision++; }
  }

  tell(talk) {
    const messages = [], parts = new Map();
    for (const { row } of this.rows.values()) {
      if (row.of === undefined) messages.push(row);
      else if (parts.has(row.of)) parts.get(row.of).push(row); else parts.set(row.of, [row]);
    }
    messages.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0) || a.t - b.t || (a.key < b.key ? -1 : 1));
    for (const { key, type, data, t } of messages) {
      if (key === this.undone) break;
      const own = (parts.get(key) ?? []).sort((a, b) => (a.n < b.n ? -1 : 1)).map((part) => part.data);
      const who = type ?? data.role;
      if (TOLD.includes(who)) this[who](talk, data, own.length ? own : data.content ?? [], t);
    }
  }

  user(talk, data, parts, t) {
    if (data.text !== undefined) return talk.says(data.text, pictures(data.files), t); // OpenCode 2
    if (parts.some((part) => part.type === "compaction")) return talk.summed();
    talk.says(parts.filter((part) => part.type === "text" && !part.synthetic && !part.ignored).map((part) => part.text).join("\n"), pictures(parts), t);
  }

  assistant(talk, data, parts) {
    const model = data.modelID ?? data.model?.id;
    if (model) talk.modelSettings(model);
    if (data.summary) return; // What a long conversation was summed up to.
    for (const part of parts) {
      if (part.type === "text") { if (!part.synthetic && !part.ignored) talk.assistant(part.text); }
      else if (part.type === "reasoning") talk.thinking(part.text);
      else if (part.type === "tool") this.tool(talk, part);
    }
    const { error, time } = data;
    if (/Abort|interrupt/i.test(error?.name ?? error?.type ?? "")) talk.stopped();
    else if (error) talk.agentError({ message: error.data?.message ?? error.message ?? error.name, code: error.name });
    // OpenCode 2 has a row for the end of a turn.
    if (data.role && time?.completed && data.finish && !/tool/.test(data.finish)) talk.ends(time.completed);
  }

  tool(talk, part) {
    const id = part.callID ?? part.id, name = part.tool ?? part.name, { state } = part;
    const input = typeof state.input === "string" ? parsed(state.input) ?? {} : state.input ?? {};
    const asked = name === "question" && talk.asks(id, input);
    if (!asked) talk.toolUse(id, name, input);
    if (state.status !== "completed" && state.status !== "error") return;
    const text = state.output ?? (state.content ?? []).filter((one) => one.type === "text").map((one) => one.text).join("\n");
    const failed = state.error?.message ?? state.error ?? "";
    if (asked) return void talk.answered(id, text);
    talk.result(id, text || String(failed), { error: state.status === "error", exit: part.exit ?? null, images: pictures(state.attachments ?? state.content) });
  }

  idle(talk, data, _parts, t) {
    if (data.outcome === "interrupted") talk.stopped();
    else if (data.outcome === "failed" && data.error) talk.agentError({ message: data.error.message ?? data.error.name ?? "" });
    talk.ends(t);
  }

  compaction(talk, data) { if (data.status === "completed") talk.summed(); }

  shell(talk, data) {
    const id = data.shellID ?? data.command;
    talk.says(`! ${data.command}`);
    talk.toolUse(id, "shell", { command: data.command });
    if (data.status !== "running") talk.result(id, typeof data.output === "string" ? data.output : data.output?.text ?? data.output?.output ?? "", { exit: data.exit ?? null });
  }
}

// Its answers stand side by side, the first one picked: "Allow once   Allow always   Reject".
const ROW = /^\s*(Allow once|Confirm)\s{2,}(.*)$/;
function question(screen) {
  const lines = screen.split("\n").map((line) => line.replace(/^\s*[┃│]\s?/, "").trimEnd());
  const title = lines.findLastIndex((line) => /^\s*△ /.test(line));
  const at = lines.findLastIndex((line) => ROW.test(line));
  if (title < 0 || at < title) return null;
  const text = lines.slice(title + 1, at).map((line) => line.replace(/\s{6,}\S.*$/, "").trim()).filter(Boolean);
  const first = ROW.exec(lines[at])[1];
  // After a no it may ask for the reason, which Enter leaves empty.
  const options = first === "Confirm" ? [["Confirm", ["enter"]], ["Cancel", ["esc"]]]
    : [["Allow once", ["enter"]], [/Always allow/.test(lines[at]) ? "Always allow" : "Allow always", ["right", "enter"]], ["Reject", ["esc"], [/△ Reject permission/, "enter"]]];
  return { kind: "permission", text: (text.length ? text : [lines[title].replace(/^\s*△ /, "")]).join("\n"), options: options.map(([name, keys, then], n) => ({ key: String(n + 1), text: name, keys, then })) };
}

/** "940 (0%)  ctrl+p commands", in its last lines. */
const fills = (screen) => { const [, used, share] = /(?:^|\s)([\d.,]+[km]?) \((\d+)%\)(?:\s|$)/i.exec(screen.trimEnd().split("\n").slice(-4).join("\n")) ?? []; return share ? { used: count(used), share: Number(share) / 100 } : null; };

// OpenCode 2 has a word for the copy only in its small screen and for its server, which names the new one.
const FORK = `id=$("$1" api session.fork --param "sessionID=$2" -d '{}' | sed -n 's/.*"data":{[^{}]*"id":"\\([A-Za-z0-9_]*\\)".*/\\1/p')
[ -n "$id" ] && exec "$1" --session "$id"`;

function fork(name, place, on) {
  const [, table, , id] = place.split("\t");
  if (table !== "session_v2") return [name, "--session", id, "--fork"];
  if (onWindows(on)) return `$id = (& ${name} api session.fork --param sessionID=${id} -d '{}' | ConvertFrom-Json).data.id; if ($id) { & ${name} --session $id }`;
  return ["sh", "-c", FORK, "sh", name, id];
}

export default {
  key: "opencode", name: "OpenCode", known: /^opencode\d?$/, find, open: rowsOf, log: () => new Log(), question, fills, fork,
  title: (text) => { const name = /^OC \| (.*)$/.exec(text)?.[1] ?? ""; return UNNAMED.test(name) ? "" : name; },
  stop: ["esc", "esc"],
  state: (screen) => (/△ Permission required|△ (Always allow|Reject permission)|↑↓ select\s+enter submit/.test(screen) ? "blocked" : /\besc (again to )?interrupt/.test(screen) ? "working" : "idle"),
};
