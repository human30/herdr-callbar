// The sidebar: projects, and in each its conversations with how they are doing.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { spaces, panes, run, window, openOverlay, setAgentOrder, focused } from "herdr";
import { colors, everyone, icon, isPinned, pressable, programIcon, spinner, statusColor, target, titleOf, veil } from "./look.js";
import { openMenu } from "./menu.js";
import { openStart } from "./start.js";
import { watch } from "./states.js";
import { say, ago } from "./words.js";

export class Brand {
  constructor(_cx) {}

  render(_cx) {
    const t = colors();
    return h_flex().size_full().pr(10).items_center().justify_end().bg(t.chrome)
      .child(pressable(t, "fold", "side", say("fold"), () => run("layout.hide", { id: "side" }), { size: 30, mark: 17 }));
  }
}

export class Side {
  constructor(cx) {
    this.folded = new Set();
    cx.timer.every(4000, (cx) => { if (window()?.visible) cx.spawn(() => watch(everyone())); });
    cx.timer.every(30000, (cx) => { if (window()?.visible) cx.notify(); }); // "3 minutes ago" goes on.
  }

  render(_cx) {
    const t = colors(), all = everyone(), here = target(), every = spaces();
    const rows = every.flatMap((space) => this.rows(space, all.filter((a) => a.space === space.id))), pinned = rows.filter((row) => row.pinned);
    setAgentOrder([...pinned, ...rows.filter((row) => !row.pinned)].filter((row) => row.agent && !row.agent.untold).map((row) => row.agent.address));
    return v_flex().size_full().min_h(0).bg(t.chrome)
      .child(this.fresh(t))
      .child(v_flex().id("projects").flex_1().min_h(0).px(8).pb(12).overflow_y_scrollbar()
        .when(pinned.length > 0, (el) => el.child(v_flex().flex_none().pt(14)
          .child(h_flex().h(26).px(10).gap(6).items_center().child(icon("pin", 12, t.muted)).child(div().text_size(12).font_medium().text_color(t.muted).child(say("pinned"))))
          .children(pinned.map((row) => this.row(t, row, here)))))
        .children(every.map((space) => this.project(t, space, rows.filter((row) => row.space === space && !row.pinned), here)))
        .when(!every.length, (el) => el.child(div().px(10).py(14).text_size(13).text_color(t.dim).child(say("noAgents")))))
      .child(this.foot(t));
  }

  fresh(t) {
    const space = focused()?.space ?? spaces().find((s) => s.active)?.id;
    return div().px(8).pb(6).child(h_flex().id("new-chat").h(36).px(10).gap(10).items_center().rounded(9).cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click(() => openStart({ space }))
      .child(h_flex().size(20).flex_none().items_center().justify_center().rounded_full().bg(t.accent)
        .child(icon("plus", 14, t.accent_foreground)))
      .child(div().text_size(13.5).font_medium().text_color(t.foreground).child(say("newChat"))));
  }

  /** What a project holds: its conversations, and then the terminals without one. */
  rows(space, mine) {
    const shells = space.tabs.filter((tab) => !mine.some((a) => a.tab === tab.id)).map((tab) => ({ tab, pane: panes().find((p) => p.tab === tab.id) }));
    return [
      ...mine.map((agent) => ({ space, agent, tab: agent.tab, pinned: agent.pinned })),
      ...shells.map(({ tab, pane }) => ({ space, shell: tab, pane, tab: tab.id, pinned: isPinned(pane?.terminal) })),
    ];
  }

  project(t, space, rows, here) {
    if (!rows.length && space.tabs.length) return div(); // All of it is pinned, and stands above.
    const shut = this.folded.has(space.id);
    const waiting = rows.filter((row) => row.agent?.status === "blocked").length;
    return v_flex().flex_none().pt(14)
      .child(h_flex().id(`project-${space.id}`).h(26).px(10).gap(6).items_center().rounded(7).cursor_pointer()
        .on_click((_e, cx) => { if (shut) this.folded.delete(space.id); else this.folded.add(space.id); cx.notify(); })
        .on_mouse_down("right", () => { openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "space", target: { id: space.id } } }); })
        .child(div().min_w(0).truncate().text_size(12).font_medium().text_color(t.muted).child(space.name))
        .when(Boolean(space.machine), (el) => el.child(h_flex().flex_none().h(17).px(6).gap(4).items_center().rounded(5).bg(t.raised)
          .child(icon("machine", 10, t.muted)).child(div().text_size(10.5).text_color(t.muted).child(space.machine))))
        .child(div().flex_1())
        .when(shut && waiting > 0, (el) => el.child(div().size(7).rounded_full().bg(t.blocked)))
        .child(icon(shut ? "right" : "down", 12, t.dim)))
      .when(!shut, (el) => el.children(rows.map((row) => this.row(t, row, here))));
  }

  row(t, row, here) {
    const terminal = row.agent?.address ?? row.pane?.terminal ?? null;
    return (row.agent ? this.conversation(t, row, terminal === here) : this.shell(t, row, terminal !== null && terminal === here))
      .on_mouse_down("right", () => openMenu({ terminal, tab: row.tab }));
  }

  /** Where a pinned one belongs. The others stand below their project's name. */
  home(t, { space }) { return div().flex_none().max_w(84).truncate().text_size(11).text_color(t.dim).child(space.name); }

  conversation(t, row, on) {
    const { agent } = row, { status } = agent;
    const loud = status === "blocked" || status === "done" || on;
    const mark = status === "working" ? spinner(13, t.working)
      : status === "blocked" ? h_flex().flex_none().h(19).px(7).items_center().rounded_full().bg(veil(t.blocked, 0.18))
        .child(div().text_size(10.5).font_medium().text_color(t.blocked).child(say("blocked")))
        : status === "done" ? div().size(7).flex_none().rounded_full().bg(statusColor(t, status))
          : agent.since && !row.pinned ? div().flex_none().text_size(11).text_color(t.dim).child(ago(Date.now() - agent.since)) : null;
    return h_flex().id(`chat-${agent.address}`).h(34).px(10).gap(9).items_center().rounded(8).cursor_pointer()
      .when(on, (el) => el.bg(t.selected)).when(!on, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click(() => run(agent.untold ? "pane.focus" : "agent.focus", { terminal: agent.address }))
      .child(programIcon(t, agent.program, 16))
      .child(div().flex_1().min_w(0).truncate().text_size(13.5).text_color(loud ? t.foreground : t.muted)
        .when(status === "done" || status === "blocked", (el) => el.font_medium()).child(titleOf(agent)))
      .when(row.pinned, (el) => el.child(this.home(t, row)))
      .when(Boolean(mark), (el) => el.child(mark));
  }

  shell(t, row, on) {
    const { shell: tab, pane } = row;
    return h_flex().id(`tab-${tab.id}`).h(34).px(10).gap(9).items_center().rounded(8).cursor_pointer()
      .when(on, (el) => el.bg(t.selected)).when(!on, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click(() => run("tab.select", { id: tab.id }))
      .child(icon("terminal", 15, t.dim))
      .child(div().flex_1().min_w(0).truncate().text_size(13.5).text_color(on ? t.foreground : t.muted)
        .child(tab.named ? tab.name : pane?.name ?? pane?.program?.name ?? say("terminal")))
      .when(row.pinned, (el) => el.child(this.home(t, row)));
  }

  foot(t) {
    const row = (id, name, text, action) => h_flex().id(id).h(32).px(10).gap(9).items_center().rounded(8).cursor_pointer()
      .hover((s) => s.bg(t.hover)).on_click(action).child(icon(name, 15, t.muted))
      .child(div().text_size(13).text_color(t.muted).child(text));
    return v_flex().flex_none().p(8).border_t(1).border_color(t.border)
      .child(row("settings", "settings", say("settings"), () => run("app.settings")))
      .child(row("old-look", "back", say("oldLook"), () => run("layout.switch", { name: "main" })));
  }
}
