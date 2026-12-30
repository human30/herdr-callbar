// The Hermes CLI keeps every conversation in one database, a row to a message. Rows are not removed: one
// that was taken back or summed up is marked. Older versions don't tell Herdr how they are doing.
import { fromDataUrl } from "../from-herdr-chat/parse.js";
import { ask, born, quote, Rows } from "../source.js";
import { parsed, Retold } from "../talk.js";

const FIND = `db=$(open_files "$1" | grep '/state\\.db$' | sort -u | head -n 1)
if [ -z "$db" ]; then home=$(given "$1" HERMES_HOME); db="\${home:-$HOME/.hermes}/state.db"; fi
[ -f "$db" ] || exit 0
at=$(began "$1")
echo "$at $(date -r "$at" +%Y%m%d_%H%M%S 2>/dev/null || date -d "@$at" +%Y%m%d_%H%M%S)"
printf '%s\\n' "$db"
sql "$db" "select 'has ' || ifnull(group_concat(name), '') from pragma_table_info('messages') where name = 'display_kind'" || exit 4
sql "$db" "select json_object('id', s.id, 'made', s.started_at, 'folder', s.cwd, 'over', s.ended_at) from sessions s where s.source in ('cli', 'tui')
  order by ifnull((select max(timestamp) from messages where session_id = s.id), s.started_at) desc limit 12"`;

// A conversation's id begins with the time Hermes was started, as the clock there showed it.
const clock = (text) => { const [y, m, d, h, min, s] = (/^(\d{4})(\d\d)(\d\d)_(\d\d)(\d\d)(\d\d)/.exec(text ?? "") ?? []).slice(1).map(Number); return Date.UTC(y, m - 1, d, h, min, s); };

async function find(terminal) {
  const [times, db, columns, ...rows] = await ask(terminal, FIND);
  const [began, shown] = (times ?? "").split(" ");
  return rows.map(parsed).filter((row) => row && (row.made > Number(began) - 5 || (!row.over && (!row.folder || row.folder === terminal.foreground?.cwd))))
    .map((row) => ({ place: [db, columns.includes("display_kind") ? "1" : "0", row.id].join("\t"), sure: born(clock(row.id), clock(shown) / 1000) })).slice(0, 6);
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
    union all select json_object('key', cast(id as text), 'role', role, 'content', ${content}, 'calls', tool_calls, 'call', tool_call_id, 'tool', tool_name, 'at', timestamp, 'why', ifnull(reasoning, reasoning_content), 'end', finish_reason${kinds === "1" ? ", 'kind', display_kind" : ""})
      from messages where id in near and id >= ${since}`, { most: brief ? 12 : 600, back: 6 });
}

const text = (content) => (Array.isArray(content) ? content.filter((one) => one.type === "text" || one.type === "input_text").map((one) => one.text).join("\n") : content ?? "");
const pictures = (content) => (Array.isArray(content) ? content : []).flatMap((one) => [fromDataUrl(one.image_url?.url ?? one.image_url)].filter(Boolean));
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
    if (/^\[CONTEXT (COMPACTION|SUMMARY)/.test(text(content))) return talk.summed();
    if (row.role === "user") talk.says(row.kind === "steer" ? STEERED.exec(text(content))?.[1] ?? text(content) : text(content), pictures(content), at);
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

export default {
  key: "hermes", name: "Hermes", known: /^hermes(-agent)?$/, find, open, log: () => new Log(), stop: ["ctrl+c"],
  state: (screen) => (/↑\/↓ to select, Enter to confirm|^\s*⚠ ❯/m.test(screen) ? "blocked" : /│ ⏱ /.test(screen) ? "working" : "idle"),
};
