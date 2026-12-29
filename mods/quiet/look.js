// The pieces every part of the page is drawn from, so that they look like one set.
import { div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme, layout, agents, focused, panes, terminals, settings, spaces } from "herdr";

/** @returns {Record<string, `#${string}`>} */
export const colors = () => /** @type {any} */ (theme());
export const icon = (name, size, color) => svg(`mods/quiet/icons/${name}.svg`).size(size).flex_none().text_color(color);
/** @type {(color: string, share: number) => `#${string}`} */
export const veil = (color, share) => /** @type {any} */ (color.slice(0, 7) + Math.round(share * 255).toString(16).padStart(2, "0"));
export const mono = () => String(settings().font_family ?? settings().font ?? "JetBrains Mono");
export const PAGE = 760; // How wide the page's text gets.

export const statusColor = (t, status) => ({ working: t.working, blocked: t.blocked, done: t.done }[status] ?? t.idle);

export function programIcon(t, program, size) {
  if (!program?.icon) return icon("terminal", size, t.muted);
  return program.tint ? svg(program.icon).size(size).flex_none().text_color(t.foreground) : image(program.icon).size(size).flex_none();
}

/** A round or square button with only a picture. */
export function pressable(t, id, name, tip, action, { size = 28, mark = 16, color = t.muted, bg = null, round = 8 } = {}) {
  return h_flex().id(id).size(size).flex_none().items_center().justify_center().rounded(round).cursor_pointer().tooltip(tip)
    .when(Boolean(bg), (el) => el.bg(bg).hover((s) => s.opacity(0.85)))
    .when(!bg, (el) => el.hover((s) => s.bg(t.hover)))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((e, cx) => action(cx, e)).child(icon(name, mark, color));
}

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

/** The terminal the page is about: the agent that has the focus, else the one in its tab. */
export function target() {
  const all = agents(), at = focused();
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
  const said = (agent.title ?? "").replace(/^[^\p{L}\p{N}/~"'(\[]+/u, "").replace(/\s[|·—-]\s[^|·—-]*$/u, "").trim();
  return said && !IDLE_TITLE.test(said) ? said : agent.program.name;
}

export const terminalOf = (address) => terminals().find((one) => one.address === address) ?? null;
