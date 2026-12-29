// Colors a piece of code by its words. It knows no language's grammar, only what most have in common:
// comments, strings, numbers, keywords, names of functions and types.

const WORDS = new Set(("abstract and as assert async await begin break case catch chan class const continue debugger def default defer del delete do done elif else end enum esac except export extends extern fi final finally fn for foreach from fun func function get global go goto guard if impl implements import in inline instanceof interface is lambda let loop match mod module mut namespace new nonlocal not of or override package pass private protected pub public raise readonly ref require return select set sizeof static struct super switch template then throw throws trait try type typedef typeof union unless unsafe until use using val var virtual where while with yield").split(" "));
const FIXED = new Set("true false null nil None True False undefined NaN self this super void int float double string bool boolean number char byte long short any never unknown i32 i64 u8 u32 u64 f32 f64 usize str".split(" "));
const SQL = new Set("select insert update delete create alter drop table index view from where join left right inner outer on group order by having limit offset values into set and or not null as distinct count sum avg min max explain analyze primary key references default unique begin commit rollback with union all case when then else end in is like between exists returning".split(" "));

const HASH = new Set("py python rb ruby sh bash zsh shell console yaml yml toml r perl pl make makefile dockerfile elixir ex nix conf ini env".split(" "));
const DASH = new Set("sql lua hs haskell elm".split(" "));
const PLAIN = new Set(["", "text", "txt", "plain", "plaintext", "output", "log", "md", "markdown", "mermaid", "csv"]);

/** @returns {{ kind: string, text: string }[][]} The lines, each as pieces of one kind. */
export function paint(code, lang) {
  const name = lang.toLowerCase();
  if (name === "diff" || name === "patch") {
    return code.split("\n").map((line) => [{ kind: /^\+/.test(line) ? "added" : /^-/.test(line) ? "removed" : /^@@/.test(line) ? "comment" : "", text: line }]);
  }
  if (PLAIN.has(name)) return code.split("\n").map((line) => [{ kind: "", text: line }]);
  const markup = /^(html|xml|svg|vue|svelte)$/.test(name);
  const comment = markup ? "<!--[\\s\\S]*?(?:-->|$)" : HASH.has(name) ? "(?<![\\w$&'\"])#[^\\n]*" : DASH.has(name) ? "--[^\\n]*|\\/\\*[\\s\\S]*?(?:\\*\\/|$)" : name === "css" ? "\\/\\*[\\s\\S]*?(?:\\*\\/|$)" : "\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?(?:\\*\\/|$)";
  const token = new RegExp([
    `(?<comment>${comment})`,
    `(?<string>"""[\\s\\S]*?(?:"""|$)|'''[\\s\\S]*?(?:'''|$)|"(?:\\\\.|[^"\\\\\\n])*"?|'(?:\\\\.|[^'\\\\\\n])*'|\`(?:\\\\[\\s\\S]|[^\`\\\\])*\`?)`,
    `(?<number>\\b(?:0x[\\da-fA-F_]+|\\d[\\d_]*(?:\\.\\d+)?(?:e[+-]?\\d+)?)(?:px|rem|em|ms|s|%)?\\b)`,
    markup ? `(?<tag><\\/?[\\w:.-]+|\\/?>)` : `(?<tag>(?<=<\\/?)[A-Za-z][\\w.]*(?=[\\s>/]))`,
    `(?<word>[A-Za-z_$\\u00c0-\\uffff][\\w$\\u00c0-\\uffff]*)`,
  ].join("|"), "g");
  const lines = [[]];
  const put = (kind, text) => {
    text.split("\n").forEach((part, n) => {
      if (n) lines.push([]);
      if (!part) return;
      const line = lines[lines.length - 1], last = line[line.length - 1];
      if (last && (last.kind === kind || !part.trim())) last.text += part; else line.push({ kind, text: part });
    });
  };
  let at = 0;
  for (const found of code.matchAll(token)) {
    if (found.index > at) put("", code.slice(at, found.index));
    const { comment: c, string, number, tag, word } = found.groups;
    const text = found[0], after = code.slice(found.index + text.length, found.index + text.length + 12);
    at = found.index + text.length;
    if (c) put("comment", text);
    else if (string) put(/^\s*:/.test(after) && /^(json|jsonc|yaml|yml)$/.test(name) ? "name" : "string", text);
    else if (number) put("number", text);
    else if (tag) put("keyword", text);
    else if (word) {
      put(name === "sql" ? (SQL.has(text.toLowerCase()) ? "keyword" : "")
        : /^(json|css|yaml|yml|toml)$/.test(name) ? (/^\s*[:=]/.test(after) ? "name" : FIXED.has(text) ? "fixed" : "")
          : WORDS.has(text) && code[found.index - 1] !== "." ? "keyword" : FIXED.has(text) ? "fixed" : /^\s*\(/.test(after) ? "name"
            : /^[A-Z][a-z]\w*$/.test(text) ? "type" : "", text);
    }
  }
  put("", code.slice(at));
  return lines;
}
