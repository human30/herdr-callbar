// Takes an answer's Markdown apart into what is drawn differently: prose, tables, code and pictures.

/** How wide a text is, in columns of a terminal: Hangul and its like take two. */
export function columns(text) {
  let wide = 0;
  for (const letter of text) {
    const code = letter.codePointAt(0);
    wide += code > 0x10ff && (code < 0x2000 || code > 0x2e7f) && code < 0x1f000 ? 2 : code >= 0x1f000 ? 2 : 1;
  }
  return wide;
}

/** About how many px a line of the page's own font takes. */
export function extent(line, size) {
  let px = 0;
  for (const letter of line) px += size * (columns(letter) > 1 ? 0.935 : /[A-Z@%&mwMW]/.test(letter) ? 0.72 : /[\s.,:;'|!ijlI()[\]]/.test(letter) ? 0.32 : /\d/.test(letter) ? 0.63 : 0.57);
  return px;
}

const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([^`]*)$/;
const RULER = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/;
const PICTURE = /^\s*!\[([^\]]*)\]\(\s*<?((?:\/|~\/|\.{1,2}\/|file:\/\/)?[^)>\s][^)>]*?\.(?:png|jpe?g|gif|webp|svg|bmp))>?\s*\)\s*$/i;

/** The cells of a table's row. A pipe inside `code` or after a backslash is part of the cell. */
export function cells(row) {
  const out = [];
  let cell = "", code = false;
  const line = row.trim().replace(/^\|/, "").replace(/(^|[^\\])\|$/, "$1");
  for (let at = 0; at < line.length; at++) {
    const letter = line[at];
    if (letter === "\\" && line[at + 1] === "|") { cell += "|"; at++; continue; }
    if (letter === "`") code = !code;
    if (letter === "|" && !code) { out.push(cell.trim()); cell = ""; continue; }
    cell += letter;
  }
  out.push(cell.trim());
  return out;
}

function table(lines, at) {
  if (!lines[at].includes("|") || at + 1 >= lines.length) return null;
  if (!lines[at + 1].includes("-") || !RULER.test(lines[at + 1])) return null;
  const head = cells(lines[at]), ruler = cells(lines[at + 1]);
  if (head.length !== ruler.length || (head.length < 2 && !lines[at + 1].includes("|"))) return null;
  const align = ruler.map((r) => (/^:.*:$/.test(r) ? "center" : /:$/.test(r) ? "right" : "left"));
  const rows = [];
  let end = at + 2;
  for (; end < lines.length && lines[end].includes("|") && lines[end].trim(); end++) {
    const row = cells(lines[end]);
    rows.push(head.map((_h, n) => row[n] ?? ""));
  }
  // Numbers line up on the right, also when the writer did not ask for it.
  head.forEach((_h, n) => {
    const filled = rows.map((r) => r[n]).filter(Boolean);
    if (align[n] === "left" && filled.length && filled.every((c) => /^[~+\-−$₩€£]?\s?[\d.,]+\s?(%|ms|s|초|분|개|원|KB|MB|GB|x|배)?$/i.test(c.replace(/\*\*/g, "")))) align[n] = "right";
  });
  return { head, align, rows, end };
}

/** @returns {({ prose: string } | { code: string, lang: string } | { table: { head: string[], align: string[], rows: string[][] } } | { picture: string, alt: string })[]} */
export function split(markdown) {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const parts = [];
  let prose = [];
  const flush = () => {
    const text = prose.join("\n").replace(/^\n+|\s+$/g, "");
    if (text) parts.push({ prose: text });
    prose = [];
  };
  for (let at = 0; at < lines.length; at++) {
    const fence = FENCE.exec(lines[at]);
    if (fence) {
      const close = new RegExp(`^ {0,3}${fence[1][0]}{${fence[1].length},}\\s*$`);
      let end = at + 1;
      while (end < lines.length && !close.test(lines[end])) end++;
      flush();
      parts.push({ code: lines.slice(at + 1, end).join("\n"), lang: fence[2].trim().split(/\s/)[0] ?? "" });
      at = end;
      continue;
    }
    const picture = PICTURE.exec(lines[at]);
    if (picture && !/^https?:/i.test(picture[2])) {
      flush();
      parts.push({ picture: picture[2].replace(/^file:\/\//i, ""), alt: picture[1] });
      continue;
    }
    const found = table(lines, at);
    if (found) {
      flush();
      const { end, ...rest } = found;
      parts.push({ table: rest });
      at = end - 1;
      continue;
    }
    prose.push(lines[at]);
  }
  flush();
  return parts;
}

/** Column widths in px for a table on a page this wide. It always takes the whole page: each column
 * gets some air, and what is left goes to the widest column of words, so that numbers stay close to
 * what they belong to. Where the words need more than the page, it scrolls sideways. */
export function measure({ head, rows, align = [] }, page, size = 13.8) {
  const plain = (cell) => cell.replace(/[*`_~]|\[([^\]]*)\]\([^)]*\)/g, "$1");
  const longest = (text) => Math.max(...text.split(/<br\s*\/?>/i).map((line) => extent(plain(line), size)));
  const wants = head.map((h, n) => Math.min(Math.max(340, page * 0.5), Math.max(56,
    30 + 1.03 * Math.max(longest(h), ...rows.slice(0, 200).map((r) => longest(r[n]))))));
  const sum = (widths) => widths.reduce((a, b) => a + b, 0);
  let total = sum(wants);
  const full = [...wants];
  if (total > page) {
    // Take the room from the widest columns first: their text can wrap.
    for (let turn = 0; turn < 400 && total > page; turn++) {
      const widest = Math.max(...wants);
      if (widest <= 130) break;
      wants.forEach((w, n) => { if (w > widest - 8) wants[n] = Math.max(130, w - 8); });
      total = sum(wants);
    }
    // It scrolls anyway, so the words get room again instead of making every row tall.
    if (total > page) return full.map((w) => Math.floor(Math.min(w, Math.max(320, page * 0.4))));
  }
  const widths = wants.map((w) => Math.floor(w * Math.min(1.5, page / total)));
  const words = widths.map((w, n) => (align[n] === "right" ? 0 : w));
  const widest = Math.max(...words);
  widths[widest ? words.lastIndexOf(widest) : widths.length - 1] += Math.floor(page) - sum(widths);
  return widths;
}
