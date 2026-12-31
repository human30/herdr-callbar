// The pieces every part of the page is drawn from, so that they look like one set.
import { div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme, layout, agents, focused, panes, terminals, settings, spaces } from "herdr";
import { agentOf, atChore, programOf } from "./agents/index.js";
import { stateOf } from "./states.js";

/** @returns {Record<string, `#${string}`>} */
export const colors = () => /** @type {any} */ (theme());
export const icon = (name, size, color) => svg(`mods/quiet/icons/${name}.svg`).size(size).flex_none().text_color(color);
/** @type {(color: string, share: number) => `#${string}`} */
export const veil = (color, share) => /** @type {any} */ (color.slice(0, 7) + Math.round(share * 255).toString(16).padStart(2, "0"));
export const mono = () => String(settings().font_family ?? settings().font ?? "JetBrains Mono");

export const statusColor = (t, status) => ({ working: t.working, blocked: t.blocked, done: t.done }[status] ?? t.idle);

export function programIcon(t, program, size) {
  if (!program?.icon) return icon("terminal", size, t.muted);
  return program.tint || program.key === "kimi" /* Its mark is white. */ ? svg(program.icon).size(size).flex_none().text_color(t.foreground) : image(program.icon).size(size).flex_none();
}

/** A round or square button with only a picture. */
export function pressable(t, id, name, tip, action, { size = 28, mark = 16, color = t.muted, bg = null, round = 8 } = {}) {
  return h_flex().id(id).size(size).flex_none().items_center().justify_center().rounded(round).cursor_pointer().tooltip(tip)
    .when(Boolean(bg), (el) => el.bg(bg).hover((s) => s.opacity(0.85)))
    .when(!bg, (el) => el.hover((s) => s.bg(t.hover)))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((e, cx) => action(cx, e)).child(icon(name, mark, color));
}

/** One line of a menu. `at` marks the one that the keyboard stands on. */
export function choice(t, id, mark, text, action, { at = false, hint = "", color = t.foreground, height = 33 } = {}) {
  return h_flex().id(id).h(height).px(9).gap(10).flex_none().items_center().rounded(8).cursor_pointer()
    .when(at, (el) => el.bg(t.hover)).hover((s) => s.bg(t.hover))
    .on_click((_e, cx) => action(cx))
    .child(typeof mark === "string" ? icon(mark, 15, color === t.foreground ? t.muted : color) : mark)
    .child(div().flex_1().min_w(0).truncate().text_size(13.3).text_color(color).child(text))
    .when(Boolean(hint), (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(hint)));
}
/** Where the keyboard goes from line `at` of so many, or -1 when the key is not one that goes anywhere. */
export const moved = (key, at, many) => (key === "down" ? (at + 1) % many : key === "up" ? (at + many - (at < 0 ? 0 : 1)) % many : -1);

export const spinner = (size, color) => icon("spinner", size, color).spin(900);

export function statusMark(t, status) {
  if (status === "working") return spinner(13, t.working);
  return div().size(7).flex_none().rounded_full().bg(statusColor(t, status));
}

function find(node, id) {
  if (!node) return null;
  if (node.id === id) return node;
  for (const child of node.children ?? []) { const found = find(child, id); if (found) return found; }
  return null;
}
export const nodeOf = (id) => find(layout(), id);
/** Which side is up: "page" or "terminals". */
export const showing = () => nodeOf("view")?.active ?? "page";
export const isHidden = (id) => Boolean(nodeOf(id)?.hidden);

/** Every agent: those that tell Herdr how they are doing, and those known here that don't.
 * @returns {any[]} */
export function everyone() {
  const told = agents(), known = new Set(told.map((a) => a.address));
  const spaceOf = new Map(spaces().flatMap((space) => space.tabs.map((tab) => [tab.id, { space, tab }])));
  const rest = panes().flatMap((pane) => {
    if (!pane.terminal || known.has(pane.terminal)) return [];
    known.add(pane.terminal);
    const terminal = terminalOf(pane.terminal), agent = agentOf(terminal);
    if (!agent?.state || atChore(terminal)) return [];
    const { space, tab } = spaceOf.get(pane.tab) ?? {};
    return [{
      address: pane.terminal, untold: true, app: null, tab: pane.tab, tab_name: tab?.name ?? "", space: space?.id ?? "",
      pinned: isPinned(pane.terminal), pane_name: pane.name ?? null, title: terminal.title ?? pane.title ?? "", focused: Boolean(pane.focused),
      program: programOf(agent), ...stateOf(pane.terminal),
    }];
  });
  return [...told, ...rest];
}

/** The terminal the page is about: the agent that has the focus, else the one in its tab. */
export function target() {
  const all = everyone(), at = focused();
  const agent = all.find((a) => a.focused) ?? all.find((a) => a.address === at?.terminal) ?? all.find((a) => a.tab === at?.tab);
  if (agent) return agent.address;
  return at?.terminal ?? panes().find((p) => p.tab === at?.tab && p.terminal)?.terminal ?? null;
}

const IDLE_TITLE = /^(claude( code)?|codex|antigravity|agy|gemini|terminal|zsh|bash|fish|sh|~|\/.*)$/i;
/** What a conversation is called: the name someone gave it, else what the agent calls it. */
export function titleOf(agent) {
  if (agent.pane_name) return agent.pane_name;
  const space = spaces().find((s) => s.id === agent.space);
  if (space?.tabs.find((tab) => tab.id === agent.tab)?.named) return agent.tab_name;
  const own = agentOf(terminalOf(agent.address))?.title;
  const said = own ? own(agent.title ?? "") : (agent.title ?? "").replace(/^[^\p{L}\p{N}/~"'(\[]+/u, "").replace(/\s[|·—-]\s[^|·—-]*$/u, "").trim();
  // Herdr calls a terminal by its address until the program in it says more.
  return said && !IDLE_TITLE.test(said) && !`/${agent.address}`.endsWith(`/${said}`) ? said : agent.program.name;
}

export const terminalOf = (address) => terminals().find((one) => one.address === address) ?? null;
/** Herdr keeps a pin on the terminal itself, so that every window of it shows the same. */
export const isPinned = (address) => Boolean(terminalOf(address)?.labels?.["herdr.pinned"]);
