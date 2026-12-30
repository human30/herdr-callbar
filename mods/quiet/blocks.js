// Draws a conversation's blocks: answers with real tables, code and pictures, the work between them
// folded to one line, and the files a turn changed.
import { div, image } from "gpui-kit";
import { h_flex, v_flex, TextView } from "gpui-base";
import { openOverlay } from "herdr";
import { icon, mono, spinner, veil } from "./look.js";
import { fit, look } from "./pictures.js";
import { same } from "./source.js";
import { extent, measure, split } from "./text.js";
import { paint } from "./code.js";
import { about, gather, kindOf, toolName } from "./changes.js";
import { say, spent } from "./words.js";

const SIZE = 15, LINE = 25, CODE = 20;
const NAME = /[^\\/]+$/;
const short = (path) => NAME.exec(path)?.[0] ?? path;

export class Blocks {
  /** @param {{ chat: any, t: any, width: number, room: { width: number, height: number }, cwd: string }} about */
  constructor({ chat, t, width, room, cwd }) { this.chat = chat; this.t = t; this.width = width; this.room = room; this.cwd = cwd; }

  /** A picture leaves some of the page around it in sight. */
  get tallest() { return Math.max(200, Math.min(560, Math.round(this.room.height * 0.7))); }

  id(...parts) { return [this.chat.address, ...parts].join(":"); }
  opened(key) { return this.chat.open.has(key); }
  turn(key) { return (_e, cx) => { if (!this.chat.open.delete(key)) this.chat.open.add(key); cx.notify(); }; }

  draw(block, cx) {
    switch (block.kind) {
      case "user": return this.mine(block, cx);
      case "assistant": return this.answer(block, cx);
      case "work": return this.work(block, cx);
      case "changes": return this.changes(block);
      case "question": return this.asked(block);
      case "output": return this.plainBox(this.id(block.key), block.text, block.error ? this.t.ansi1 : this.t.muted, 14);
      case "error": return h_flex().gap(9).items_start().px(14).py(11).rounded(11).bg(veil(this.t.ansi1, 0.12))
        .child(div().mt(6).size(7).flex_none().rounded_full().bg(this.t.ansi1))
        .child(div().flex_1().min_w(0).text_size(13.5).line_height("21px").text_color(this.t.foreground).child(block.text));
      case "notice": return this.notice(block);
      case "note": return this.small(block.text);
      default: return div();
    }
  }

  small(text) { return h_flex().w_full().justify_center().child(div().text_size(12).text_color(this.t.dim).child(text)); }

  notice(block) {
    if (block.event === "completed") {
      return block.seconds < 3 ? div() : div().text_size(12).text_color(this.t.dim).child(say("took", spent(block.seconds)));
    }
    if (block.event === "settings_changed") return this.small(block.text);
    return this.small(say(block.event, block.text ?? ""));
  }

  // The width is always given: without one the text is measured at its narrowest and comes out tall.
  prose(id, text, { width = this.width, size = SIZE, line = LINE, color = this.t.foreground } = {}) {
    return TextView.markdown(id, text).selectable(true).raw_html(false).w(width).text_size(size).line_height(`${line}px`).text_color(color);
  }

  /** The user's words in a bubble that is as wide as they are. A long one can be selected. */
  bubble(id, text) {
    const most = Math.round(this.width * 0.8) - 32;
    if (/```/.test(text) || text.split("\n").some((line) => extent(line, SIZE) > most)) return this.prose(id, literal(text), { width: most, line: 24 });
    return div().text_size(SIZE).line_height("24px").text_color(this.t.foreground).child(text);
  }

  // -- the user's own words --

  mine(block, cx) {
    const { t } = this;
    const pictures = (block.images ?? []).slice(0, 6), files = block.files ?? [];
    return v_flex().w_full().items_end().gap(6)
      .when(pictures.length > 0, (el) => el.child(h_flex().gap(8).flex_wrap().justify_end().children(pictures.map((p, n) => this.picture(this.id(block.key, "p", n), p, cx, 260, 200)))))
      .when(files.length > 0, (el) => el.child(h_flex().gap(6).flex_wrap().justify_end().children(files.map((f) => this.tag(short(f.path))))))
      .when(Boolean(block.text), (el) => el.child(div().max_w(Math.round(this.width * 0.8)).px(16).py(10).rounded(18).bg(t.raised)
        .child(block.command ? div().text_size(13.5).font_family(mono()).text_color(t.foreground).child(block.text)
          : this.bubble(this.id(block.key), block.text))));
  }

  tag(text) {
    return h_flex().h(30).px(10).gap(7).items_center().rounded(9).bg(this.t.raised)
      .child(icon("file", 14, this.t.muted)).child(div().max_w(220).truncate().text_size(12.5).text_color(this.t.foreground).child(text));
  }

  sent(one, n) {
    const { t } = this;
    const queued = this.chat.status === "working";
    return v_flex().w_full().items_end().gap(5)
      .child(div().max_w(Math.round(this.width * 0.8)).px(16).py(10).rounded(18).bg(t.raised).opacity(0.7)
        .child(this.bubble(this.id("sent", one.at, n), one.text)))
      .child(div().pr(6).text_size(11.5).text_color(t.dim).child(say(queued ? "queued" : "sending")));
  }

  // -- answers --

  answer(block, cx) {
    if (block.partsOf !== block.text) { block.parts = split(block.text); block.partsOf = block.text; }
    return v_flex().w_full().gap(14).children(block.parts.map((part, n) => {
      const id = this.id(block.key, n);
      if (part.table) return this.table(id, part.table);
      if (part.picture) return this.picture(id, (part.asPicture ??= { path: part.picture }), cx, this.width, this.tallest, part.alt);
      if (part.code !== undefined) return this.code(id, part.code, part.lang);
      return this.prose(id, part.prose);
    }));
  }

  table(id, table) {
    const { t } = this;
    const inner = this.width - 2;
    if (table.measuredFor !== inner) { table.widths = measure(table, inner); table.measuredFor = inner; }
    const { widths } = table, total = widths.reduce((a, b) => a + b, 0);
    const shown = this.opened(id) ? table.rows : table.rows.slice(0, 40);
    const cell = (text, at, row, head) => {
      const body = text.replace(/<br\s*\/?>/gi, "\n");
      const plain = !/[*`_~[<\\&]|https?:/.test(body);
      return div().w(widths[at]).flex_none().px(13).py(head ? 9 : 10)
        .when(table.align[at] === "right", (el) => el.text_right().when(!head, (el) => el.whitespace_nowrap())).when(table.align[at] === "center", (el) => el.text_center())
        .text_size(head ? 12.5 : 13.8).line_height("21px").text_color(head ? t.muted : t.foreground).when(head, (el) => el.font_medium())
        .child(plain ? body || " " : this.cell(`${id}-${row}-${at}`, body, table.align[at], head, widths[at] - 26));
    };
    const line = (row, n, head) => h_flex().w(total).flex_none().items_start()
      .when(head, (el) => el.bg(t.surface)).when(!head, (el) => el.border_t(1).border_color(t.border))
      .children(row.map((text, at) => cell(text, at, n, head)));
    return v_flex().w(Math.min(inner, total) + 2).max_w(this.width).rounded(12).border(1).border_color(t.border).overflow_hidden()
      .child(div().id(id).w_full().overflow_x_scroll()
        .child(v_flex().w(total).child(line(table.head, "h", true)).children(shown.map((row, n) => line(row, n, false)))))
      .when(shown.length < table.rows.length, (el) => el.child(this.more(id, table.rows.length - shown.length)));
  }

  cell(id, text, align, head, room) {
    const width = align === "left" ? room : Math.min(room, Math.ceil(extent(text.replace(/[*`_~]/g, ""), 13.8) * 1.04) + (text.includes("`") ? 16 : 5));
    const view = this.prose(id, text, { width, size: head ? 12.5 : 13.8, line: 21, color: head ? this.t.muted : this.t.foreground });
    return h_flex().w(room).when(align === "right", (el) => el.justify_end()).when(align === "center", (el) => el.justify_center()).child(view);
  }

  more(id, count) {
    return h_flex().id(`${id}-more`).h(34).px(14).items_center().border_t(1).border_color(this.t.border).cursor_pointer()
      .hover((s) => s.bg(this.t.hover)).on_click(this.turn(id))
      .child(div().text_size(12.5).text_color(this.t.muted).child(say("moreLines", count)));
  }

  code(id, code, lang) {
    const { t } = this;
    const lines = code.split("\n"), whole = this.opened(id) || lines.length <= 46;
    const text = whole ? code : lines.slice(0, 40).join("\n");
    const done = this.chat.copied === id;
    const ink = { comment: t.dim, string: t.ansi2, number: t.ansi3, fixed: t.ansi6, keyword: t.ansi5, name: t.ansi4, type: t.ansi3, added: t.ansi2, removed: t.ansi1 };
    return v_flex().w_full().rounded(12).border(1).border_color(t.border).bg(t.surface).overflow_hidden()
      .child(h_flex().h(34).pl(14).pr(6).items_center()
        .child(div().flex_1().text_size(12).text_color(t.dim).child(lang || say("code")))
        .child(this.copy(id, code, done)))
      .child(div().id(id).w_full().pb(12).overflow_x_scroll().child(v_flex().px(14).children(this.painted(id, text, lang).map((line) =>
        h_flex().h(CODE).flex_none().text_size(13).font_family(mono()).children(line.map(({ kind, text }) =>
          div().flex_none().whitespace_nowrap().text_color(ink[kind] ?? t.foreground).child(text)))))))
      .when(!whole, (el) => el.child(this.more(id, lines.length - 40)));
  }

  painted(id, text, lang) {
    const old = this.chat.paints.get(id);
    if (old?.text === text) return old.lines;
    if (this.chat.paints.size > 200) this.chat.paints.clear();
    const lines = paint(text, lang);
    this.chat.paints.set(id, { text, lines });
    return lines;
  }

  copy(id, text, done) {
    const { t } = this;
    return h_flex().id(`${id}-copy`).h(26).px(8).gap(5).items_center().rounded(7).cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => {
        cx.write_to_clipboard(text);
        this.chat.copied = id;
        cx.notify();
        cx.spawn(async (cx) => { await cx.sleep(1600); if (this.chat.copied === id) { this.chat.copied = ""; cx.notify(); } });
      })
      .child(icon(done ? "check" : "copy", 13, done ? t.done : t.muted))
      .child(div().text_size(11.5).text_color(t.muted).child(say(done ? "copied" : "copy")));
  }

  picture(id, picture, cx, most = this.width, tallest = this.tallest, alt = "") {
    const { t } = this;
    const found = look(picture, this.chat.on, this.cwd, id, cx);
    if (typeof found === "string") {
      return h_flex().w(Math.min(most, 220)).h(120).items_center().justify_center().rounded(12).bg(t.surface)
        .child(found === "coming" ? spinner(18, t.dim) : div().px(12).text_size(12).text_color(t.dim).child(alt || say("image")));
    }
    const [width, height] = fit(found, most - 2, tallest);
    return v_flex().gap(7)
      .child(div().id(id).w(width + 2).h(height + 2).flex_none().rounded(12).border(1).border_color(t.border).overflow_hidden().cursor_pointer()
        .on_click(() => {
          const [w, h] = fit(found, this.room.width, this.room.height);
          openOverlay({ mod: "quiet", kind: "dialog", frame: "none", width: w, height: h, props: { part: "picture", path: found.path, width: w, height: h } });
        })
        .child(image(found.path).w(width).h(height).rounded(11)))
      .when(Boolean(alt), (el) => el.child(div().text_size(12).text_color(t.dim).child(alt)));
  }

  // -- the work between answers --

  work(block, cx) {
    const { t } = this;
    const { items, thoughts, key } = block, on = this.opened(key);
    const counts = new Map(), files = { read: new Set(), edit: new Set() };
    let failed = 0;
    for (const item of items) {
      const kind = kindOf(item.name);
      if (kind === "plan") continue;
      if (files[kind]) files[kind].add(about(item)); else counts.set(kind, (counts.get(kind) ?? 0) + 1);
      if (item.error) failed++;
    }
    const said = [...["read", "search", "edit", "run", "web", "agent", "other"].flatMap((kind) => {
      const n = files[kind]?.size ?? counts.get(kind) ?? 0;
      return n ? [say(kind, n)] : [];
    })];
    if (!said.length && !thoughts.length) return div();
    const pictures = items.flatMap((item) => item.images ?? []).slice(0, 4);
    return v_flex().w_full().gap(8)
      .child(h_flex().id(this.id(key, "fold")).h(28).ml(-6).px(6).gap(7).items_center().rounded(7).cursor_pointer().hover((s) => s.bg(t.hover))
        .on_click(this.turn(key))
        .child(icon(on ? "down" : "right", 12, t.dim))
        .child(div().text_size(13).text_color(t.muted).child(said.length ? said.join("  ·  ") : say("thought")))
        .when(failed > 0, (el) => el.child(div().text_size(12).text_color(t.ansi1).child(say("failed", failed))))
        .child(div().flex_1()))
      .when(on, (el) => el.child(v_flex().w_full().pl(14).ml(1).gap(2).border_l(1).border_color(t.border)
        .children(thoughts.map((one, n) => div().pb(8).child(this.prose(this.id(key, "t", n), one.text, { width: this.width - 32, size: 13.2, line: 21, color: t.muted }))))
        .children(items.filter((item) => kindOf(item.name) !== "plan").map((item, n) => this.step(`${key}-${n}`, item)))))
      .when(pictures.length > 0, (el) => el.child(h_flex().gap(10).flex_wrap()
        .children(pictures.map((p, n) => this.picture(this.id(key, "p", n), p, cx, pictures.length > 1 ? 300 : 460, pictures.length > 1 ? 200 : 300)))));
  }

  step(key, item) {
    const { t } = this;
    const kind = kindOf(item.name), on = this.opened(key), what = about(item).split("\n")[0];
    const sign = { read: "file", search: "search", edit: "edit", run: "terminal", web: "web", agent: "agent" }[kind] ?? "tool";
    const files = kind === "read" || kind === "edit";
    return v_flex().w_full()
      .child(h_flex().id(this.id(key)).h(28).px(8).gap(9).items_center().rounded(7).cursor_pointer().hover((s) => s.bg(t.hover)).on_click(this.turn(key))
        .child(item.result === null && this.chat.status === "working" ? spinner(13, t.working) : icon(sign, 14, item.error ? t.ansi1 : t.dim))
        .when(kind === "other", (el) => el.child(div().flex_none().max_w(260).truncate().text_size(12.8).text_color(t.muted).child(toolName(item.name))))
        .child(div().flex_1().min_w(0).truncate().text_size(12.6).text_color(item.error ? t.ansi1 : t.muted)
          .when(kind !== "agent" && kind !== "web" && kind !== "other", (el) => el.font_family(mono())).child(files ? this.near(what) : what)))
      .when(on, (el) => {
        const changed = kind === "edit" ? gather([item]) : [];
        const full = about(item);
        return el.child(v_flex().w_full().pl(8).pt(4).pb(10).gap(6)
          .when(full.includes("\n"), (box) => box.child(this.plainBox(this.id(key, "in"), full, t.foreground, 12)))
          .child(changed.length ? this.lines(this.id(key, "diff"), changed[0].lines)
            : this.plainBox(this.id(key, "out"), item.result || say(item.result === null ? "working" : "noOutput"), item.error ? t.ansi1 : t.muted, 18)));
      });
  }

  /** A path as seen from the agent's folder. */
  near(path) { const { length } = this.cwd; return length && /[\\/]/.test(path[length] ?? "") && same(path.slice(0, length), this.cwd) ? path.slice(length + 1) : path; }

  plainBox(id, text, color, most) {
    const { t } = this;
    const lines = text.replace(/\s+$/, "").split("\n"), whole = this.opened(id) || lines.length <= most + 4;
    const shown = (whole ? lines : lines.slice(0, most)).join("\n");
    return v_flex().w_full().rounded(10).bg(t.surface).border(1).border_color(t.border).overflow_hidden()
      .child(div().px(12).py(9).text_size(12.3).line_height("19px").font_family(mono()).text_color(color).child(shown))
      .when(!whole, (el) => el.child(this.more(id, lines.length - most)));
  }

  // -- changed files --

  changes(block) {
    const { t } = this;
    const { files } = block;
    const sum = (name) => files.reduce((n, f) => n + f[name], 0);
    const numbers = (added, removed, size) => h_flex().flex_none().gap(7).text_size(size)
      
      .when(added > 0, (el) => el.child(div().text_color(t.ansi2).child(`+${added}`)))
      .when(removed > 0, (el) => el.child(div().text_color(t.ansi1).child(`−${removed}`)));
    return v_flex().w_full().rounded(12).border(1).border_color(t.border).overflow_hidden()
      .child(h_flex().h(40).px(14).gap(9).items_center().bg(t.surface)
        .child(icon("edit", 15, t.muted))
        .child(div().flex_1().text_size(13).font_medium().text_color(t.foreground).child(say("changed", files.length)))
        .child(numbers(sum("added"), sum("removed"), 12.5)))
      .children(files.map((file) => {
        const key = `${block.key}-${file.path}`, on = this.opened(key), path = this.near(file.path), name = short(path);
        const folder = path.slice(0, -name.length).replace(/\/$/, "");
        return v_flex().w_full().border_t(1).border_color(t.border)
          .child(h_flex().id(this.id(key)).h(38).px(14).gap(9).items_center().cursor_pointer().hover((s) => s.bg(t.hover)).on_click(this.turn(key))
            .child(icon(on ? "down" : "right", 12, t.dim))
            .child(div().flex_none().max_w(320).truncate().text_size(13).text_color(t.foreground).child(name))
            .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(folder))
            .child(numbers(file.added, file.removed, 12)))
          .when(on, (el) => el.child(div().border_t(1).border_color(t.border).child(this.lines(this.id(key, "diff"), file.lines, true))));
      }));
  }

  lines(id, lines, bare = false) {
    const { t } = this;
    const whole = this.opened(id) || lines.length <= 64;
    const look = { "+": [t.ansi2, veil(t.ansi2, 0.13)], "-": [t.ansi1, veil(t.ansi1, 0.13)] };
    return v_flex().w_full().when(!bare, (el) => el.rounded(10).border(1).border_color(t.border)).overflow_hidden().py(4)
      .children((whole ? lines : lines.slice(0, 60)).map((line) => {
        if (line.mark === "@") return h_flex().h(20).px(12).items_center().child(div().text_size(11.5).font_family(mono()).text_color(t.dim).truncate().child(line.text || "···"));
        const [ink, paper] = look[line.mark] ?? [t.dim, null];
        return h_flex().w_full().px(12).gap(10).items_start().when(Boolean(paper), (el) => el.bg(paper))
          .text_size(12.3).line_height("20px").font_family(mono())
          .child(div().w(9).flex_none().text_color(ink).child(line.mark === "-" ? "−" : line.mark))
          .child(div().flex_1().min_w(0).text_color(line.mark === " " ? t.muted : t.foreground).child(line.text.replace(/\t/g, "    ") || " "));
      }))
      .when(!whole, (el) => el.child(this.more(id, lines.length - 60)));
  }

  /** A question the agent asked in its record (Codex, Antigravity). Its choices are on the screen. */
  asked(block) {
    const { t } = this;
    return v_flex().w_full().px(16).py(13).gap(10).rounded(12).bg(t.surface).border(1).border_color(t.border)
      .children(block.questions.map((q) => v_flex().gap(5)
        .child(div().text_size(14).line_height("22px").font_medium().text_color(t.foreground).child(q.question || q.title))
        .children((q.options ?? []).map((o) => h_flex().gap(8).items_start()
          .child(div().mt(8).size(5).flex_none().rounded_full().bg(t.dim))
          .child(div().flex_1().min_w(0).text_size(13.2).line_height("21px").text_color(t.muted).child(o.description ? `${o.label}: ${o.description}` : o.label))))))
      .when(Boolean(block.answer), (el) => el.child(div().text_size(13.2).text_color(t.accent).child(block.answer)));
  }

  /** What the agent does right now, in a few words. */
  now(items) {
    const item = items.findLast((one) => one.result === null && kindOf(one.name) !== "plan");
    if (!item) return "";
    const what = about(item).split("\n")[0], kind = kindOf(item.name);
    return (kind === "read" || kind === "edit" ? short(what) : what || toolName(item.name)).slice(0, 90);
  }
}

/** The user's own words are shown as typed: single line ends stay, and nothing turns into a heading. */
function literal(text) {
  if (/```/.test(text)) return text;
  return text.replace(/^(\s*)([#>|+=-])/gm, "$1\\$2").replace(/([*_])/g, "\\$1").replace(/\n/g, "  \n");
}
