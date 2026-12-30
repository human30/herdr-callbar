// The sidebar: projects, and in each its conversations with how they are doing.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { spaces, panes, props, run, window, openOverlay, closeOverlay, setAgentOrder, knownAgents, pickFolder, focused, settings } from "herdr";
import { colors, everyone, icon, pressable, programIcon, spinner, statusColor, target, titleOf, veil } from "./look.js";
import { watch } from "./states.js";
import { say, ago } from "./words.js";

const zoom = () => Number(settings().zoom) || 1;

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
    setAgentOrder(every.flatMap((space) => all.filter((a) => a.space === space.id && !a.untold).map((a) => a.address)));
    return v_flex().size_full().min_h(0).bg(t.chrome)
      .child(this.fresh(t))
      .child(v_flex().id("projects").flex_1().min_h(0).px(8).pb(12).overflow_y_scrollbar()
        .children(every.map((space) => this.project(t, space, all.filter((a) => a.space === space.id), here)))
        .when(!every.length, (el) => el.child(div().px(10).py(14).text_size(13).text_color(t.dim).child(say("noAgents")))))
      .child(this.foot(t));
  }

  fresh(t) {
    const space = focused()?.space ?? spaces().find((s) => s.active)?.id;
    return div().px(8).pb(6).child(h_flex().id("new-chat").h(36).px(10).gap(10).items_center().rounded(9).cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click(() => openOverlay({ mod: "quiet", kind: "popup", width: 268, height: 316, at: { x: 12 * zoom(), y: 92 * zoom() }, props: { part: "start", space } }))
      .child(h_flex().size(20).flex_none().items_center().justify_center().rounded_full().bg(t.accent)
        .child(icon("plus", 14, t.accent_foreground)))
      .child(div().text_size(13.5).font_medium().text_color(t.foreground).child(say("newChat"))));
  }

  project(t, space, mine, here) {
    const shut = this.folded.has(space.id);
    const shells = space.tabs.filter((tab) => !mine.some((a) => a.tab === tab.id));
    const waiting = mine.filter((a) => a.status === "blocked").length;
    return v_flex().flex_none().pt(14)
      .child(h_flex().id(`project-${space.id}`).h(26).px(10).gap(6).items_center().rounded(7).cursor_pointer()
        .on_click((_e, cx) => { if (shut) this.folded.delete(space.id); else this.folded.add(space.id); cx.notify(); })
        .on_mouse_down("right", () => { openOverlay({ mod: "menu", kind: "popup", props: { tab: "space", target: space.id } }); })
        .child(div().min_w(0).truncate().text_size(12).font_medium().text_color(t.muted).child(space.name))
        .when(Boolean(space.machine), (el) => el.child(h_flex().flex_none().h(17).px(6).gap(4).items_center().rounded(5).bg(t.raised)
          .child(icon("machine", 10, t.muted)).child(div().text_size(10.5).text_color(t.muted).child(space.machine))))
        .child(div().flex_1())
        .when(shut && waiting > 0, (el) => el.child(div().size(7).rounded_full().bg(t.blocked)))
        .child(icon(shut ? "right" : "down", 12, t.dim)))
      .when(!shut, (el) => el
        .children(mine.map((agent) => this.conversation(t, agent, agent.address === here)))
        .children(shells.map((tab) => this.shell(t, tab, here))));
  }

  conversation(t, agent, on) {
    const { status } = agent;
    const loud = status === "blocked" || status === "done" || on;
    return h_flex().id(`chat-${agent.address}`).h(34).px(10).gap(9).items_center().rounded(8).cursor_pointer()
      .when(on, (el) => el.bg(t.selected)).when(!on, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click(() => run(agent.untold ? "pane.focus" : "agent.focus", { terminal: agent.address }))
      .child(programIcon(t, agent.program, 16))
      .child(div().flex_1().min_w(0).truncate().text_size(13.5).text_color(loud ? t.foreground : t.muted)
        .when(status === "done" || status === "blocked", (el) => el.font_medium()).child(titleOf(agent)))
      .child(status === "working" ? spinner(13, t.working)
        : status === "blocked" ? h_flex().flex_none().h(19).px(7).items_center().rounded_full().bg(veil(t.blocked, 0.18))
          .child(div().text_size(10.5).font_medium().text_color(t.blocked).child(say("blocked")))
          : status === "done" ? div().size(7).flex_none().rounded_full().bg(statusColor(t, status))
            : div().flex_none().text_size(11).text_color(t.dim).child(agent.since ? ago(Date.now() - agent.since) : ""));
  }

  shell(t, tab, here) {
    const pane = panes().find((p) => p.tab === tab.id);
    const on = pane?.terminal === here;
    return h_flex().id(`tab-${tab.id}`).h(34).px(10).gap(9).items_center().rounded(8).cursor_pointer()
      .when(on, (el) => el.bg(t.selected)).when(!on, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click(() => run("tab.select", { id: tab.id }))
      .child(icon("terminal", 15, t.dim))
      .child(div().flex_1().min_w(0).truncate().text_size(13.5).text_color(on ? t.foreground : t.muted)
        .child(tab.named ? tab.name : pane?.program?.name ?? say("terminal")));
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

/** The small list a new conversation starts from: which agent, in which folder. */
export class Start {
  constructor(cx) {
    this.found = null;
    this.space = spaces().find((s) => s.id === props()?.space) ?? spaces().find((s) => s.active) ?? null;
    cx.spawn(async (cx) => {
      try { this.found = (await knownAgents({ on: this.space?.machine ?? null })).filter((a) => a.installed).slice(0, 6); } catch { this.found = []; }
      cx.notify();
    });
  }

  begin(agent, folder) {
    if (folder || !this.space) run("space.new", { ...(folder ? { folder } : {}), argv: agent.run });
    else run("tab.new", { space: this.space.id, argv: agent.run });
    closeOverlay(props().overlay);
  }

  render(_cx) {
    const t = colors(), list = this.found;
    return v_flex().size_full().p(6).bg(t.popover)
      .child(div().px(10).pt(8).pb(6).text_size(11.5).text_color(t.muted).truncate().child(say("startIn", this.space?.name ?? say("thisMac"))))
      .when(!list?.length, (el) => el.child(div().px(10).py(8).text_size(13).text_color(t.dim).child(say(list ? "noneInstalled" : "looking"))))
      .children((list ?? []).map((agent) => h_flex().id(`start-${agent.key}`).h(38).pl(10).pr(5).gap(10).items_center().rounded(8).cursor_pointer()
        .hover((s) => s.bg(t.hover)).on_click(() => this.begin(agent, null))
        .child(programIcon(t, agent, 17))
        .child(div().flex_1().min_w(0).truncate().text_size(13.5).text_color(t.foreground).child(agent.name))
        .when(!this.space?.machine, (el) => el.child(pressable(t, `folder-${agent.key}`, "folder", say("folder"), (cx) => cx.spawn(async () => {
          const folder = await pickFolder();
          if (folder) this.begin(agent, folder);
        }), { size: 28, mark: 14, color: t.dim })))));
  }
}
