// The Cursor CLI (agent, cursor-agent) keeps a database for every chat, in a folder named by the MD5 of
// the folder it works in. Its messages are the rows that hold JSON, in the order they were written. The
// shape is not documented, and is known from others who read real ones, so a chat is shown only if its
// words stand on the terminal's screen.
import { Buffer } from "buffer";
import { fromDataUrl } from "../from-herdr-chat/parse.js";
import { places, Rows } from "../source.js";
import { inside, parsed, Talk } from "../talk.js";

const FIND = { sh: `own=$(given "$1" CURSOR_CONFIG_DIR)
hash=$(printf '%s' "$2" | { md5sum 2>/dev/null || md5 -q; } | cut -c 1-32)
{ open_files "$1" | grep '/chats/.*/store\\.db$'
  for home in "$own" "$HOME/.cursor" "$HOME/.config/cursor"; do [ -n "$home" ] && ls -t "$home/chats/$hash"/*/store.db 2>/dev/null; done
} | awk '!seen[$0]++' | head -n 8`,
  power: String.raw`$bases = @((given 'CURSOR_CONFIG_DIR'), ($user + '/.cursor'), ($user + '/.config/cursor')) | Where-Object { $_ }
$all = foreach ($one in $bases) { foreach ($folder in folders ($one + '/chats')) { within (folders $folder.FullName) 'store.db' } }
newest $all 8 | ForEach-Object { say (fwd $_.FullName) }` };

const LONG = 3000000;
const open = (place, on, brief) => new Rows(place, on, ({ since, from, most }) => `with said as (select rowid as n, id, data from blobs where substr(data, 1, 1) = x'7B' and length(data) < ${LONG} and json_valid(cast(data as text))),
  near as (select n, id, data from said where n >= ${from ?? `ifnull((select min(n) from (select n from said order by n desc limit ${most})), 0)`})
  select json_object('head', 1, 'at', (select max(n) from near), 'from', (select min(n) from near), 'rows', (select count(*) from near), 'cut', exists (select 1 from said where n < (select min(n) from near)), 'about', (select value from meta where key = '0'))
  union all select '{"key":"' || id || '","said":' || json(cast(data as text)) || '}' from near where n >= ${since}`, { most: brief ? 16 : 600, back: 4 });

const text = (content) => (typeof content === "string" ? content : (content ?? []).filter((one) => one.type === "text").map((one) => one.text).join("\n"));
const picture = (one) => {
  const data = one.image ?? one.data;
  return typeof data !== "string" ? [] : /^data:/.test(data) ? [fromDataUrl(data)].filter(Boolean) : inside(one.mimeType ?? one.mediaType ?? "image/png", data);
};
const MARKED = /<user_query>\s*([\s\S]*?)\s*<\/user_query>/g;

class Log extends Talk {
  constructor() {
    super();
    this.heard = new Set(); // The last rows come twice.
  }

  take(row) {
    if (row.head) {
      const about = parsed(row.about) ?? parsed(Buffer.from(row.about ?? "", "hex").toString("utf8"));
      return about?.lastUsedModel ? this.modelSettings(about.lastUsedModel) : undefined;
    }
    if (this.heard.has(row.key)) return;
    this.heard.add(row.key);
    const { role, content, createdAt: at = null } = row.said;
    if (role === "user") this.userSaid(content, at);
    else if (role === "assistant") this.answers(content, at);
    else if (role === "tool") for (const one of Array.isArray(content) ? content : []) this.gave(one);
  }

  // What Cursor puts in front by itself, like the folder and the system, is not something the user said.
  userSaid(content, at) {
    const whole = text(content), marked = [...whole.matchAll(MARKED)].map((found) => found[1]);
    const said = marked.length ? marked.join("\n\n") : typeof content === "string" || /^\s*<(user_info|system_reminder|timestamp)\b/.test(whole) ? "" : whole;
    const images = (Array.isArray(content) ? content : []).filter((one) => one.type === "image").flatMap(picture);
    if (said || images.length) this.says(said, images, at);
  }

  answers(content, at) {
    if (typeof content === "string") this.assistant(content);
    let calls = 0;
    for (const one of Array.isArray(content) ? content : []) {
      if (one.type === "text") this.assistant(one.text.replace(/\[REDACTED\]/g, "").trim());
      else if (one.type === "reasoning" || one.type === "thinking") this.thinking(one.text ?? one.thinking ?? "");
      else if (one.type === "tool-call") { calls++; this.toolUse(one.toolCallId, one.toolName, one.args ?? one.input ?? {}); }
    }
    if (!calls) this.ends(at);
  }

  gave(one) {
    if (one.type !== "tool-result") return;
    const { result = one.output } = one, parts = one.experimental_content ?? one.content;
    const plain = typeof result === "string" ? result : Array.isArray(result) ? text(result) : result?.value ?? (result ? JSON.stringify(result, null, 1) : text(parts));
    this.result(one.toolCallId, typeof plain === "string" ? plain : JSON.stringify(plain, null, 1), { error: Boolean(one.isError), images: (Array.isArray(parts) ? parts : []).filter((part) => part.type === "image").flatMap(picture) });
  }
}

export default {
  key: "cursor", name: "Cursor", program: "cursor-agent", known: /^(cursor|cursor-agent)$/, find: (terminal) => places(terminal, FIND, terminal.foreground?.cwd ?? ""), open, log: () => new Log(),
  title: () => "",
  // It tells the terminal how it is doing in its title only: "Working…", "Waiting for you", "Ready".
  state: (_screen, title) => (/waiting for you/i.test(title) ? "blocked" : /\bworking\b/i.test(title) ? "working" : "idle"), stop: ["ctrl+c"],
};
