// The line above the page: what is open, where it runs, and the way to its terminal and files.
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, run, spaces, window } from "herdr";
import { colors, everyone, icon, isHidden, pressable, showing, target, titleOf } from "./look.js";
import { say } from "./words.js";

export class Head {
  constructor(_cx) {}

  render(_cx) {
    const t = colors(), address = target(), at = window();
    const agent = everyone().find((a) => a.address === address);
    const pane = panes().find((p) => p.terminal === address);
    const space = spaces().find((s) => s.tabs.some((tab) => tab.id === pane?.tab));
    const folded = isHidden("side"), page = showing() === "page", panel = !isHidden("panel");
    const place = [agent ? space?.name : null, pane?.branch].filter(Boolean);
    const half = (id, on, name, text, child) => h_flex().id(id).h(26).px(10).gap(6).items_center().rounded(7).cursor_pointer()
      .when(on, (el) => el.bg(t.background).shadow_sm()).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => run("layout.select", { stack: "view", child }))
      .child(icon(name, 14, on ? t.foreground : t.muted))
      .child(div().text_size(12).text_color(on ? t.foreground : t.muted).when(on, (el) => el.font_medium()).child(text));
    return h_flex().size_full().pl(folded ? (at?.platform === "macos" && !at.fullscreen ? 84 : 12) : 18).pr(12).gap(10).items_center().bg(t.background)
      .when(folded, (el) => el.child(pressable(t, "unfold", "side", say("unfold"), () => run("layout.show", { id: "side" }), { size: 30, mark: 17 })))
      .child(div().min_w(0).truncate().text_size(14).font_medium().text_color(t.foreground)
        .child(agent ? titleOf(agent) : pane?.title || space?.name || ""))
      .when(place.length > 0, (el) => el.child(div().min_w(0).truncate().text_size(12.5).text_color(t.dim).child(place.join("  ·  "))))
      .when(Boolean(space?.machine), (el) => el.child(h_flex().flex_none().h(20).px(7).gap(5).items_center().rounded(6).bg(t.raised)
        .child(icon("machine", 11, t.muted)).child(div().text_size(11).text_color(t.muted).child(space.machine))))
      .child(div().flex_1())
      .child(h_flex().flex_none().p(2).gap(2).rounded(9).bg(t.raised)
        .child(half("to-page", page, "chat", say("chat"), "page"))
        .child(half("to-terminal", !page, "terminal", say("terminal"), "terminals")))
      .child(pressable(t, "panel", "panel", say("files"), () => run("layout.toggle", { id: "panel" }), { size: 30, mark: 17, color: panel ? t.accent : t.muted }))
      .when(Boolean(at?.buttons), (el) => el
        .child(pressable(t, "minimize", "minus", "", () => run("window.minimize"), { size: 26, mark: 13 }))
        .child(pressable(t, "close", "x", "", () => run("window.close"), { size: 26, mark: 13 })));
  }
}
