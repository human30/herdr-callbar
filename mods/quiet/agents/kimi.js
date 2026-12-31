// Kimi Code writes its main agent's record into the session's folder, and a note there names the process
// that has the session open.
import { fromDataUrl } from "../from-herdr-chat/parse.js";
import { count } from "../plan.js";
import { places } from "../source.js";
import { parsed, Talk } from "../talk.js";

const FIND = { sh: `home=$(given "$1" KIMI_CODE_HOME); home=\${home:-$HOME/.kimi-code}
for p in "$1" $kids $grand; do ls -t "$home"/sessions/*/*/presence/"$p"-*.json 2>/dev/null; done | head -n 1 | while IFS= read -r note; do
  log="\${note%/presence/*}/agents/main/wire.jsonl"
  [ -f "$log" ] && printf '! %s\\n' "$log"
done`,
  power: String.raw`$base = given 'KIMI_CODE_HOME'; if (!$base) { $base = $user + '/.kimi-code' }
$notes = foreach ($one in within (folders ($base + '/sessions')) '') { foreach ($note in within (folders $one.FullName) 'presence') { Get-ChildItem -LiteralPath $note.FullName -File } }
$notes = $notes | Where-Object { $pids -contains $_.Name.Split('-')[0] }
newest $notes 1 | ForEach-Object { Get-Item -LiteralPath ($_.Directory.Parent.FullName + '/agents/main/wire.jsonl') } | ForEach-Object { say ('! ' + (fwd $_.FullName)) }` };

const words = (content) => (typeof content === "string" ? content : (content ?? []).filter((one) => one.type === "text").map((one) => one.text).join("\n"));
const pictures = (content) => (Array.isArray(content) ? content : []).flatMap((one) => [fromDataUrl(one.imageUrl?.url ?? one.image_url?.url)].filter(Boolean));

class Log extends Talk {
  take(row) {
    if (row.agentId && row.agentId !== "main") return;
    switch (row.type) {
      case "context.append_message": return this.message(row.message, row.time);
      case "context.append_loop_event": return this.step(row.event);
      case "usage.record": return row.model ? this.modelSettings(row.model.split("/").pop()) : undefined;
      case "context.apply_compaction": return this.summed();
      case "context.undo": return this.back(row.count);
      case "context.clear": return this.over();
      case "turn.ended":
        if (row.reason === "cancelled" || row.reason === "aborted" || row.reason === "interrupted") this.stopped();
        else if (row.error) this.agentError({ message: row.error.message ?? "", code: row.error.code });
        return this.ends(row.time);
    }
  }

  message(message, at) {
    if (message.role !== "user") return;
    const { kind = "user", ...origin } = message.origin ?? {};
    if (kind === "user") this.says(words(message.content), pictures(message.content), at);
    else if (kind === "skill_activation" && origin.trigger !== "model") this.says(`/${origin.skillName ?? ""} ${origin.args ?? origin.skillArgs ?? ""}`.trim(), [], at);
  }

  step(event) {
    if (event.type === "content.part") {
      if (event.part.type === "text") this.assistant(event.part.text);
      else if (event.part.type === "think") this.thinking(event.part.think);
    } else if (event.type === "tool.call") {
      if (event.name !== "AskUserQuestion" || !this.asks(event.toolCallId, event.args)) this.toolUse(event.toolCallId, event.name, event.args);
    } else if (event.type === "tool.result") {
      const { output, isError } = event.result;
      if (this.questionCallIds.has(event.toolCallId)) return void this.answered(event.toolCallId, words(output));
      this.result(event.toolCallId, words(output), { error: isError, images: pictures(output) });
    }
  }
}

/** "context: 1% (437/195k)" */
const fills = (screen) => { const [, used, size] = /context: [\d.]+% \(([\d.]+[km]?)\/([\d.]+[km]?)\)/i.exec(screen) ?? []; return size ? { used: count(used), size: count(size) } : null; };

export default { key: "kimi", name: "Kimi", program: "kimi", known: /^(kimi|kimi-code|kimicodecli)$/, find: (terminal) => places(terminal, FIND), log: () => new Log(), fills };
