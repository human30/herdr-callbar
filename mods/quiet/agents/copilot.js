// GitHub Copilot CLI keeps the events of a session in its folder, where a file named after the process
// that has the session open lies beside them. Such a file can stay behind, so there may be several.
import { places } from "../source.js";
import { inside, Talk } from "../talk.js";

const FIND = { sh: `home=$(given "$1" COPILOT_HOME); cd "\${home:-$HOME/.copilot}/session-state" 2>/dev/null || exit 0
ids=$(for p in "$1" $kids $grand; do ls */inuse."$p".lock 2>/dev/null; done | sed 's#/.*##' | sort -u)
[ -n "$ids" ] || exit 0
mark=; [ "$(printf '%s\\n' "$ids" | wc -l)" -eq 1 ] && mark="! "
ls -t $(printf '%s\\n' "$ids" | sed 's#$#/events.jsonl#') 2>/dev/null | while read -r log; do printf '%s\\n' "$mark$PWD/$log"; done`,
  power: String.raw`$base = given 'COPILOT_HOME'; if (!$base) { $base = $user + '/.copilot' }
$logs = foreach ($p in $pids) { within (folders ($base + '/session-state')) ('inuse.' + $p + '.lock') | ForEach-Object { Get-Item -LiteralPath ($_.DirectoryName + '/events.jsonl') } }
$logs = @(newest $logs 8); $mark = if ($logs.Count -eq 1) { '! ' } else { '' }
$logs | ForEach-Object { say ($mark + (fwd $_.FullName)) }` };

class Log extends Talk {
  constructor() {
    super();
    this.assets = new Map(); // Pictures are kept once, and named wherever they belong.
  }

  take(row) {
    const { type, data = {} } = row, at = Date.parse(row.timestamp);
    if (row.agentId || data.parentToolCallId) return; // What an agent sent by this one says.
    switch (type) {
      case "session.binary_asset": return void this.assets.set(data.assetId, data);
      case "session.start": case "session.resume": return data.selectedModel ? this.modelSettings(data.selectedModel) : undefined;
      case "session.model_change": return data.newModel ? this.modelSettings(data.newModel) : undefined;
      case "user.message": return this.userSaid(data, at);
      case "assistant.reasoning": return this.reasons(data.content);
      case "assistant.message": return this.answers(data, at);
      case "tool.execution_start": return this.called(data);
      case "tool.execution_complete": return this.gave(data);
      case "session.compaction_complete": return data.success === false ? undefined : this.summed();
      case "session.error": return this.agentError({ message: data.message ?? "", code: data.errorCode });
      case "abort": this.stopped(); return this.ends(at);
    }
  }

  userSaid(data, at) {
    if (data.agentAuthored || data.isAutopilotContinuation || /^(skill|agent|system|hook)/.test(data.source ?? "")) return;
    this.says(data.content, this.pictures(data.attachments), at);
  }

  reasons(text) { if (text && !(this.last()?.kind === "thinking" && this.last().text === text)) this.thinking(text); }

  answers(data, at) {
    if (data.model) this.modelSettings(data.model);
    this.reasons(data.reasoningText);
    if (data.content) this.assistant(data.content);
    if (!data.toolRequests?.length) this.ends(at);
  }

  called({ toolCallId: id, toolName, mcpServerName, mcpToolName, arguments: input }) {
    if (toolName === "ask_user" && this.asks(id, input)) return;
    this.toolUse(id, mcpToolName ? `mcp__${mcpServerName}__${mcpToolName}` : toolName, input ?? {});
  }

  gave({ toolCallId: id, success, result, error }) {
    const text = result?.detailedContent || result?.content || error?.message || "";
    if (this.questionCallIds.has(id)) return void this.answered(id, result?.content);
    this.result(id, text, { error: success === false, images: this.pictures(result?.binaryResultsForLlm) });
  }

  pictures(list) {
    return (list ?? []).flatMap((one) => {
      const { data, mimeType = "", type } = one.data ? one : { ...one, ...this.assets.get(one.assetId) };
      return /^image\//.test(mimeType) || type === "image" ? inside(mimeType, data) : [];
    });
  }
}

export default { key: "copilot", name: "Copilot", known: /^(copilot|copilot-cli|github-copilot)$/, find: (terminal) => places(terminal, FIND), log: () => new Log() };
