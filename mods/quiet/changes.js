// What a tool did, in a few words, and what it changed in files, whichever agent called it.

const KIND = {
  read: /^(read|view|notebookread|view_file|view_image|view_code_item|read_file|readfile|readmediafile|read_text_file|open_file)$/,
  search: /^(grep|glob|ls|find|list|search|grep_search|find_by_name|list_dir|list_directory|codebase_search|search_files|session_search|file_search|toolsearch|rg)$/,
  edit: /^(edit|write|create|patch|multiedit|notebookedit|apply_patch|write_to_file|write_file|edit_file|replace_file_content|multi_replace_file_content|create_file|search_replace|str_replace|str_replace_editor|strreplacefile|strreplace|writefile|applypatch|delete|delete_file)$/,
  run: /^(bash|bashoutput|bash_input|killshell|shell|shell_command|exec_command|execute|execute_code|local_shell|write_stdin|run_command|command_status|send_command_input|exec|terminal|process|powershell|run_terminal_cmd|run_terminal_command|(read|write|stop|list)_(bash|powershell))$/,
  web: /^(webfetch|websearch|web_fetch|web_search|web_extract|search_web|searchweb|fetch|fetchurl|read_url_content|browser_.*|open_browser_url)$/,
  agent: /^(task|agent|agentswarm|subagent|subagent_.*|spawn_agent|spawn_subagent|delegate_task|wait_agent|browser_subagent|send_input|read_agent)$/,
  plan: /^(todo|todos|todowrite|todo_write|todolist|settodolist|write_todos|update_todo|update_plan|taskcreate|taskupdate|tasklist|task_boundary)$/,
};
export function kindOf(name) {
  const bare = String(name ?? "").toLowerCase();
  for (const kind of Object.keys(KIND)) if (KIND[kind].test(bare)) return kind;
  return "other";
}

/** A tool's own name for people: `mcp__github__list_issues` is "github · list issues". */
export function toolName(name) {
  const mcp = /^mcp__(.+?)__(.+)$/.exec(name ?? "");
  return (mcp ? `${mcp[1]} · ${mcp[2]}` : name ?? "").replace(/_/g, " ");
}

const PATHS = ["file_path", "filePath", "notebook_path", "TargetFile", "AbsolutePath", "target_file", "target_path", "path", "file", "filename"];
const pathOf = (input) => PATHS.map((name) => input[name]).find((one) => typeof one === "string" && one) ?? "";

/** The file a tool worked on, what it looked for, or the command it ran. */
export function about(item) {
  const input = item.input ?? {};
  const sought = kindOf(item.name) === "search" ? input.pattern ?? input.query ?? input.Query ?? input.Pattern : null;
  if (typeof sought === "string" && sought) return sought;
  const path = pathOf(input);
  if (path) return path;
  const command = input.command ?? input.cmd ?? input.CommandLine;
  if (Array.isArray(command)) return (/(^|\/)(ba|z)?sh$/.test(command[0]) ? command.slice(2) : /(^|[\\/])(pwsh|powershell)(\.exe)?$/i.test(command[0]) ? command.slice(-1) : command).join(" ");
  if (typeof command === "string") return command;
  return item.summary ?? "";
}

/** Lines that went and came, by the longest common run of lines. */
export function compare(before, after) {
  const a = before === "" ? [] : before.replace(/\n$/, "").split("\n"), b = after === "" ? [] : after.replace(/\n$/, "").split("\n");
  let head = 0, tail = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const x = a.slice(head, a.length - tail), y = b.slice(head, b.length - tail);
  const lines = a.slice(Math.max(0, head - 2), head).map((text) => ({ mark: " ", text }));
  if (x.length * y.length > 250000) {
    lines.push(...x.map((text) => ({ mark: "-", text })), ...y.map((text) => ({ mark: "+", text })));
  } else {
    const best = Array.from({ length: x.length + 1 }, () => new Uint32Array(y.length + 1));
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) {
      best[i][j] = x[i] === y[j] ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1]);
    }
    let i = 0, j = 0;
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) { lines.push({ mark: " ", text: x[i] }); i++; j++; }
      else if (i < x.length && (j >= y.length || best[i + 1][j] >= best[i][j + 1])) lines.push({ mark: "-", text: x[i++] });
      else lines.push({ mark: "+", text: y[j++] });
    }
  }
  lines.push(...a.slice(a.length - tail, a.length - tail + 2).map((text) => ({ mark: " ", text })));
  return lines;
}

function patched(patch) {
  const files = [];
  let file = null;
  for (const line of patch.split("\n")) {
    const start = /^\*\*\* (Update|Add|Delete) File: (.+)$/.exec(line);
    if (start) { files.push(file = { path: start[2].trim(), lines: [], gone: start[1] === "Delete" }); continue; }
    const moved = /^\*\*\* Move to: (.+)$/.exec(line);
    if (moved && file) { file.path = moved[1].trim(); continue; }
    if (!file || /^\*\*\*/.test(line)) continue;
    if (/^@@/.test(line)) { if (file.lines.length) file.lines.push({ mark: "@", text: line.replace(/^@@\s?/, "") }); continue; }
    if (/^[ +-]/.test(line)) file.lines.push({ mark: line[0], text: line.slice(1) });
  }
  return files;
}

const OLD = ["old_string", "oldString", "old_text", "oldText", "old_str", "old", "TargetContent"];
const NEW = ["new_string", "newString", "new_text", "newText", "new_str", "new", "ReplacementContent", "content", "contents", "file_text", "CodeContent", "new_source", "text"];

/** The files one tool call changed, each with its lines. */
export function changesOf(item) {
  if (kindOf(item.name) !== "edit" && !/apply_patch/.test(about(item))) return [];
  if (item.error) return [];
  const input = item.input ?? {};
  const text = typeof input === "string" ? input : input.patch ?? input.patchText ?? input.input ?? about(item);
  if (typeof text === "string" && text.includes("*** Begin Patch")) return patched(text.slice(text.indexOf("*** Begin Patch")));
  if (typeof input !== "object") return [];
  const path = pathOf(input);
  if (!path || /^(view|undo_edit)$/.test(input.command ?? "")) return [];
  if (/^delete_file$/i.test(item.name)) return [{ path, lines: [], gone: true }];
  const pairs = (input.edits ?? input.ReplacementChunks ?? [input]).filter(Boolean).map((one) => [OLD, NEW].map((names) => names.map((name) => one[name]).find((text) => typeof text === "string")));
  const lines = [];
  for (const [before, after] of pairs) {
    if (lines.length) lines.push({ mark: "@", text: "" });
    lines.push(...compare(String(before ?? ""), String(after ?? "")));
  }
  return [{ path, lines, gone: false }];
}

/** All files changed by these tool calls, with one entry for a file that was changed often. */
export function gather(items) {
  const files = new Map();
  for (const item of items) for (const change of changesOf(item)) {
    const file = files.get(change.path);
    if (!file) files.set(change.path, { ...change, lines: [...change.lines] });
    else file.lines.push({ mark: "@", text: "" }, ...change.lines);
  }
  return [...files.values()].map((file) => ({
    ...file,
    added: file.lines.filter((l) => l.mark === "+").length,
    removed: file.lines.filter((l) => l.mark === "-").length,
  }));
}

/** The latest list of things to do, from the tool that keeps one: [{ text, state }] or null. */
export function planOf(items) {
  for (let at = items.length - 1; at >= 0; at--) {
    const input = items[at].input ?? {};
    const list = kindOf(items[at].name) === "plan" ? input.todos ?? input.plan : null;
    if (Array.isArray(list) && list.length) {
      return list.map((t) => ({ text: String(t.content ?? t.step ?? t.title ?? t.text ?? ""), state: String(t.status ?? "pending").replace("-", "_").replace(/^done$/, "completed") }));
    }
  }
  return null;
}
