// The question an agent stopped at, read from its screen: only after the agent itself reported that
// it is blocked. The same reading as the helper's callbar/screen.py, so that the page and the call
// offer the same choices.
const FRAME = /[\u2500-\u259f\u2800-\u28ff]+/g;
const CHROME = /\? for shortcuts|esc to (?:interrupt|cancel|exit)|ctrl\+\w to |shift\+tab|accept edits|context left|tokens? used|bypass permissions|\/help for|enter to (?:select|confirm|send)|press (?:enter|esc)\b|↑\/↓|tab to /i;
const OPTION = /^\s*(?:[❯›>*●○◉◯→]\s*)?(\d)[.)]\s+(\S.*)$/;
const POINTED = /^\s*[❯›>*●◉→]\s*\d[.)]/;
const CLOCK = /\b(?:\d+m ?)?\d+(?:\.\d+)?s\b|\b\d+:\d\d(?::\d\d)?\b/g;
const YES_NO = /[[(]\s*y(?:es)?\s*\/\s*n(?:o)?\s*[\])]/i;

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
  const above = lines.slice(0, first).map((line) => line.trim()).filter((line) => line && !CHROME.test(line));
  const text = above.slice(-8).join("\n").slice(-900);
  return {
    kind, text, options, pointed,
    yesNo: !options.length && YES_NO.test(lines.slice(-8).join("\n")),
    // Tells this question from the next one that looks alike. A clock may tick beside it.
    mark: `${bare(text.replace(CLOCK, ""))}|${options.map((o) => o.text).join("|")}`,
  };
}
