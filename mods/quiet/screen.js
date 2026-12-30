// The question an agent stopped at, read from its screen: only after the agent itself reported that
// it is blocked. The same reading as the helper's callbar/screen.py, so that the page and the call
// offer the same choices.
const FRAME = /[\u2500-\u259f\u2800-\u28ff]+/g;
const CHROME = /\? for shortcuts|esc to (?:interrupt|cancel|exit)|ctrl\+\w to |shift\+tab|accept edits|context left|tokens? used|bypass permissions|\/help for|enter to (?:select|confirm|send)|press (?:enter|esc)\b|↑\/↓|tab to /i;
const OPTION = /^\s*(?:[❯›>*●○◉◯→▶▸]\s*)?(\d)[.)]\s+(\S.*)$/;
const POINTED = /^\s*[❯›>*●◉→▶▸]\s*\d[.)]/;
const CLOCK = /\b(?:\d+m ?)?\d+(?:\.\d+)?s\b|\b\d+:\d\d(?::\d\d)?\b/g;
const YES_NO = /[[(]\s*y(?:es)?\s*\/\s*n(?:o)?\s*[\])]/i;
const RULE = /^\s*[╭┌]?[─━]{20,}[╮┐]?\s*$/;
const BAR = /^\s*┃/;

/** What stands above the first choice: from the rule that opens the dialog, or along the bar beside it. */
function textAbove(screen, first, choices) {
  const every = screen.split("\n"), all = every.slice(0, first);
  let rule = choices ? all.findLastIndex((line) => RULE.test(line)) : -1;
  if (choices && BAR.test(every[first])) for (rule = first - 1; rule >= 0 && BAR.test(all[rule]); ) rule--;
  const said = (lines) => lines.map((line) => line.replace(FRAME, " ").trim()).filter((line) => line && !CHROME.test(line));
  const within = rule < 0 ? [] : said(all.slice(rule + 1));
  return (within.length ? within : said(all)).slice(-8).join("\n").slice(-900);
}

const bare = (text) => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

export function questionOn(screen, kind = "") {
  const lines = screen.split("\n").map((line) => line.replace(FRAME, " ").trimEnd());
  let last = -1;
  for (let at = lines.length - 1; at >= Math.max(0, lines.length - 45); at--) if (OPTION.test(lines[at])) { last = at; break; }
  let options = [], pointed = "", first = lines.length;
  for (let at = last; at >= 0 && at > last - 24; at--) {
    const found = OPTION.exec(lines[at]);
    if (!found) continue;
    if (options.some((o) => o.key === found[1])) break;
    options.unshift({ key: found[1], text: found[2].trim() });
    first = at;
    if (POINTED.test(lines[at])) pointed = found[1];
    if (found[1] === "1") break;
  }
  if (options[0]?.key !== "1") { options = []; pointed = ""; first = lines.length; }
  const text = textAbove(screen, first, options.length);
  return {
    kind, text, options, pointed,
    yesNo: !options.length && YES_NO.test(lines.slice(-8).join("\n")),
    // Tells this question from the next one that looks alike. A clock may tick beside it.
    mark: `${bare(text.replace(CLOCK, ""))}|${options.map((o) => o.text).join("|")}`,
  };
}

const HINT = /(↑|\bup\b).{0,12}(↓|\bdown\b).*(\benter\b|↵)|(\benter\b|↵).*(↑|\bup\b).{0,12}(↓|\bdown\b)/i;
const POINTER = /^(\s*)([❯›>→▶▸⟩]\s+(?:[○●◯◉]\s+)?)(\S.*)$/;

/** A list without numbers, worked with the arrow keys: a pointer stands at one line, and a hint on the
 * keys below. Lines that stand further in belong to the choice above them. */
export function listOn(screen, kind = "") {
  const lines = screen.split("\n").map((line) => line.replace(FRAME, (run) => " ".repeat(run.length)).trimEnd());
  const hint = lines.findLastIndex((line) => HINT.test(line));
  let at = hint - 1;
  while (at >= 0 && at > hint - 30 && !POINTER.test(lines[at])) at--;
  const here = hint > 0 ? POINTER.exec(lines[at] ?? "") : null;
  if (!here) return null;
  const inset = here[1].length + here[2].length;
  const place = (line) => { const mark = /^\s*(?:[❯›>→▶▸⟩]\s+)?(?:[○●◯◉]\s+)?/.exec(line)[0].length; return line.trim() ? mark : -1; };
  let first = at, last = at;
  while (first > 0 && place(lines[first - 1]) >= inset) first--;
  while (last + 1 < hint && place(lines[last + 1]) >= inset) last++;
  const rows = lines.slice(first, last + 1), options = [];
  let pointed = "";
  rows.forEach((line, n) => {
    if (place(line) !== inset) return;
    options.push({ key: String(options.length + 1), text: line.slice(inset).trim().replace(/^\[\d\]\s+/, "") });
    if (first + n === at) pointed = String(options.length);
  });
  if (options.length < 2 || options.length > 9) return null;
  const text = textAbove(screen, first, options.length);
  return { kind, text, options, pointed, yesNo: false, list: true, mark: `${bare(text.replace(CLOCK, ""))}|${options.map((o) => o.text).join("|")}` };
}

/** What an agent asks on its screen, in whichever way it asks. */
export function asked(screen, agent, kind = "") {
  const own = agent?.question?.(screen);
  if (own) return { kind, pointed: "", yesNo: false, mark: `${bare(own.text.replace(CLOCK, ""))}|${own.options.map((o) => o.text).join("|")}`, ...own };
  const found = questionOn(screen, kind);
  return found.options.length ? found : listOn(screen, kind) ?? found;
}
