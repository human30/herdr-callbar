// Muse Code keeps its session as a log of events. The conversation is what happened in its runs.
// Which events hold it was worked out by the open readers finik/shepherd and seanthegeek/doubleagent.
// While Muse Code runs it holds a lock in the session's folder.
import { limit, tell, whole } from "../plan.js";
import { places } from "../source.js";
import { inside, parsed, Talk } from "../talk.js";

const FIND = { sh: `open_files "$1" | grep '/sessions/.*/\\.session\\.lock$' | grep -v '/subagent/' | sort -u | while IFS= read -r lock; do
  log="\${lock%/.session.lock}/session.jsonl"
  [ -f "$log" ] && printf '! %s\\n' "$log"
done`,
  power: String.raw`$data = @((given 'XDG_DATA_HOME'), ($user + '/.local/share'), $env:LOCALAPPDATA, $env:APPDATA) | Where-Object { $_ }
$logs = foreach ($one in $data) { Get-ChildItem -LiteralPath ($one + '/muse/sessions') -Recurse -File -Filter 'session.jsonl' }
newest ($logs | Where-Object { (fwd $_.FullName) -notmatch '/subagent/' }) 8 | ForEach-Object { say (fwd $_.FullName) }` };

class Log extends Talk {
  take(row) {
    const { payload } = row, at = row.recorded_at ? row.recorded_at / 1000 : null;
    if (row.payload_type === "user_shell.command") return this.shell(payload.record ?? payload);
    if (row.payload_type === "user_shell.result") return this.shelled(payload.record ?? payload);
    if (row.payload_type !== "runtime.session" || payload?.kind !== "run") return;
    const { event } = payload;
    switch (event?.kind) {
      case "started": return this.says(event.prompt, [], at);
      case "inbox_item_queued": // Said while it worked. Other things wait in the same place.
        if (event.source?.source === "user_steer") this.says(event.payload?.prompt ?? event.body ?? event.summary);
        return;
      case "model_completed":
        this.filled((event.usage?.input_tokens ?? 0) + (event.usage?.output_tokens ?? 0));
        return event.model ? this.modelSettings(event.model) : undefined;
      case "reasoning_summary_committed": return this.thinking(event.text);
      case "assistant_message_committed": return this.assistant(event.text);
      case "assistant_tool_calls_committed": return event.tool_calls?.forEach((call) => {
        const id = call.call_id ?? call.id, input = typeof call.args === "string" ? parsed(call.args) ?? {} : call.args ?? {};
        this.latest = id;
        if (!/request_user_input/.test(call.name) || !this.asks(id, input)) this.toolUse(id, call.name, input);
      });
      case "tool_result_batch_committed": case "tool_results_committed": return event.results?.forEach((one) => this.came(one));
      case "tool_result": case "tool_result_committed": return this.came(event);
      case "tool_result_model_visible_content": return this.seen(event);
      case "context_compaction_installed": return this.summed();
      case "run_retracted": return this.back(1);
      case "terminal":
        if (event.terminal === "cancelled") this.stopped();
        else if (event.terminal === "failed" && event.reason) this.agentError({ message: event.reason });
        return at ? this.ends(at) : undefined;
    }
  }

  came(one) {
    const id = one.tool_call_id ?? one.call_id, text = one.text ?? one.output ?? one.result ?? "";
    if (this.questionCallIds.has(id)) return void this.answerQuestion(null, id);
    const report = parsed(text); // Of a command, a report with its output in it.
    const plain = typeof report?.output === "string" ? report.output : text;
    this.result(id, plain, { error: one.is_error === true || /^tool failed: /.test(text), exit: Number.isInteger(report?.exit_code) ? report.exit_code : null });
  }

  /** A picture a tool looked at comes on its own. */
  seen(event) {
    const item = this.tools.get(event.tool_call_id ?? event.call_id ?? this.latest);
    if (!item) return;
    for (const one of event.content ?? []) if (one.kind === "image") item.images.push(...inside(one.media_type, one.base64_data));
    this.revision++;
  }

  shell(one) {
    this.says(`! ${one.command_text}`);
    this.toolUse(one.command_id, "shell", { command: one.command_text });
  }

  shelled(one) { this.result(one.command_id, one.visible_output, { exit: one.exit_code ?? null }); }
}

// `muse usage` tells the limits. How much a model holds stands in the list that it keeps of them.
const ASK = { sh: `data=$(given "$1" XDG_DATA_HOME)
for file in "\${data:-\${XDG_DATA_HOME:-$HOME/.local/share}}"/muse/model-catalog/*; do [ -f "$file" ] && { printf 'models '; tr -d '\\n' < "$file"; echo; }; done
program muse && knows muse usage && talk "" "" "" usage --json`,
  power: String.raw`$data = @((given 'XDG_DATA_HOME'), ($user + '/.local/share'), $env:LOCALAPPDATA, $env:APPDATA) | Where-Object { $_ }
foreach ($one in $data) { Get-ChildItem -LiteralPath ($one + '/muse/model-catalog') -File | ForEach-Object { say ('models ' + ((text $_.FullName) -replace '[\r\n]', '')) } }
$run = program 'muse'; if ($run -and (knows 'muse' 'usage')) { talk $run '' '' '' @('usage', '--json') }` };

async function tells(terminal, model) {
  const lines = await tell(terminal, ASK), kept = lines.filter((line) => line.startsWith("models "));
  const size = kept.flatMap((line) => parsed(line.slice(7))?.rows ?? []).find((one) => one.model_id === model)?.context_limit ?? null;
  const all = whole(lines.filter((line) => !line.startsWith("models ")));
  if (!all) return { size };
  return { size, plan: { name: "", limits: [all.allowance?.window, all.allowance?.weekly].flatMap((one, n) => (one ? limit(one.usedPercent, one.windowDurationMins ?? (n ? 10080 : 300), one.resetsAtMs) : [])) } };
}

export default { key: "muse", name: "Muse Code", run: ["muse"], known: /^muse(-code|-bin.*)?$/, find: (terminal) => places(terminal, FIND), log: () => new Log(), tells };
