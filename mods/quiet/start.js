// Where a new conversation starts: the machine first, then the folder on it, then what runs there, a
// plain terminal or an agent that is installed on that machine.
import { div } from "gpui-kit";
import { h_flex, v_flex, Input, InputState } from "gpui-base";
import { closeOverlay, home, knownAgents, machines, openOverlay, panes, pickFolder, props, run, setShared, settings, shared, spaces } from "herdr";
import { starters } from "./agents/index.js";
import { choice, colors, icon, moved, programIcon, spinner, veil } from "./look.js";
import { shell } from "./source.js";
import { say } from "./words.js";

const zoom = () => Number(settings().zoom) || 1;

/** The agents that were there last time, on each machine. @returns {Record<string, any[]>} */
const known = () => /** @type {any} */ (shared("quiet.agents")) ?? {};

/** Opens below "New chat". @param {{ space?: string, folder?: string }} place */
export const openStart = (place) => openOverlay({ mod: "quiet", kind: "popup", width: 304, at: { x: 12 * zoom(), y: 92 * zoom() }, props: { part: "start", ...place } });

const INSTALLED = { sh: '"${SHELL:-/bin/sh}" -lic "$1" < /dev/null', power: "$a | Select-Object -Skip 1 | Where-Object { Get-Command $_ } | ForEach-Object { say ('quiet-has:' + $_) }" };
const FOLDER = { sh: 'case "$1" in "~"|"~/"*) set -- "$HOME${1#\\~}" ;; esac; cd -- "$1" && pwd',
  power: "$folder = Get-Item -LiteralPath (full $a[0]) -Force; if ($folder -isnot [IO.DirectoryInfo]) { exit 1 }; say $folder.FullName" };

/** The agents installed on a machine, the most picked first, and then those that Herdr itself has no
 * way to start. They are looked for as Herdr does it, in the shell that they will run in. */
export async function startable(machine) {
  const names = starters.map(({ run: [name] }) => name);
  const line = starters.map(({ run: [name] }) => `unalias ${name} 2>/dev/null; command -v ${name} >/dev/null 2>&1 && printf '\\nquiet-has:%s\\n' ${name};`).join(" ");
  const [told, more] = await Promise.all([
    knownAgents({ on: machine }),
    shell(INSTALLED, [`${line} true`, ...names], machine, { timeout: 30000 }).then((done) => done.stdout.split("\n"), () => []),
  ]);
  const own = starters.filter(({ key, run: [name] }) => more.includes(`quiet-has:${name}`) && !told.some((one) => one.key === key || one.run[0] === name));
  return [...told.filter((one) => one.installed), ...own];
}

/** Where a project is now: its first terminal's folder, else the one it was made in. */
function folderOf(space) {
  const cwd = panes().find((pane) => pane.cwd && space.tabs.some((tab) => tab.id === pane.tab))?.cwd ?? space.folder ?? "";
  const mine = space.machine ? "" : home();
  return mine && (cwd === mine || cwd.startsWith(`${mine}/`)) ? `~${cwd.slice(mine.length)}` : cwd;
}

export class Start {
  constructor(cx) {
    const { space: id, folder = "" } = props() ?? {}, space = spaces().find((one) => one.id === id);
    this.lists = new Map(Object.entries(known())); // What was there last time stands until it is known better.
    this.looking = new Set();
    this.slow = new Set();
    this.failed = new Set();
    this.at = -1;
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.input = InputState.new({ placeholder: say("folderPath") });
    this.input.on("submit", (_e, cx) => this.typed(cx));
    this.input.on("change", (_e, cx) => { this.wrong = false; cx.notify(); });
    this.turn(space && this.up(space.machine) ? space.machine : null, cx);
    if (space && space.machine === this.machine) this.place = { space: space.id, folder };
  }

  up(machine) { return machines().find((one) => one.name === (machine ?? null))?.layout === "ready" || !machine; }

  /** Turns to a machine: to its first project, or its home folder where it has none. */
  turn(machine, cx) {
    this.machine = machine ?? null;
    this.place = { space: spaces().find((one) => one.machine === this.machine)?.id ?? null, folder: "" };
    this.open = this.typing = this.wrong = false;
    this.at = -1;
    this.look(cx);
  }

  look(cx) {
    const { machine } = this, key = machine ?? "";
    if (this.looking.has(key)) return;
    this.looking.add(key);
    this.failed.delete(key);
    this.slow.delete(key);
    cx.timer.after(4000, (cx) => { this.slow.add(key); cx.notify(); });
    cx.spawn(async (cx) => {
      try {
        const found = await startable(machine), all = known();
        this.lists.set(key, found);
        if (JSON.stringify(all[key]) !== JSON.stringify(found)) setShared("quiet.agents", { ...all, [key]: found });
      } catch { this.failed.add(key); }
      this.looking.delete(key);
      cx.notify();
    });
  }

  begin(argv) {
    const { machine, place } = this, more = argv ? { argv } : {};
    closeOverlay(props()?.overlay);
    if (place.space) run("tab.new", { space: place.space, ...(place.folder ? { folder: place.folder } : {}), ...more });
    else run("space.new", { machine: machine ?? "", folder: place.folder || (machine ? "" : home()), ...more });
    if (!argv) run("layout.select", { stack: "view", child: "terminals" });
  }

  settle(place, cx) {
    this.place = place;
    this.open = this.typing = false;
    this.handle.focus();
    cx.notify();
  }

  /** Another folder: picked in the system's own window here, typed for another machine. */
  other(cx) {
    if (this.machine) { this.typing = true; this.input.focus(); cx.notify(); return; }
    cx.spawn(async (cx) => {
      const folder = await pickFolder();
      if (folder) this.settle({ space: null, folder }, cx);
    });
  }

  typed(cx) {
    const { machine } = this, text = this.input.value().trim();
    if (!text) return;
    cx.spawn(async (cx) => {
      const found = await shell(FOLDER, [text], machine).catch(() => null);
      if (machine !== this.machine) return;
      if (found?.code === 0 && found.stdout.trim()) this.settle({ space: null, folder: found.stdout.trim() }, cx);
      else { this.wrong = true; cx.notify(); }
    });
  }

  /** What can be started: a plain terminal, and the agents. */
  starts() { return [null, ...(this.lists.get(this.machine ?? "") ?? [])]; }

  key(event, cx) {
    if (this.typing || !this.up(this.machine)) return;
    const all = this.starts(), to = moved(event.key, this.at, all.length);
    if (to >= 0) { this.at = to; cx.notify(); } else if (event.key === "enter" && this.at >= 0) this.begin(all[this.at]?.run ?? null);
  }

  // -- drawing --

  render(_cx) {
    const t = colors(), every = machines();
    return v_flex().id("start").track_focus(this.handle).w_full().min_h(0).p(6).rounded(9).bg(t.popover).on_key_down((event, cx) => this.key(event, cx))
      .when(every.length > 1, (el) => el.child(this.label(t, "machine"))
        .child(h_flex().w_full().px(8).pb(4).gap(6).flex_wrap().children(every.map((one) => this.node(t, one)))))
      .when(this.up(this.machine), (el) => el.child(this.label(t, "folder")).child(this.where(t))
        .child(div().mx(8).my(6).h(1).flex_none().bg(t.border)).child(this.what(t)))
      .when(!this.up(this.machine), (el) => el.child(this.note(t, say("lost", this.machine ?? ""))));
  }

  label(t, word) { return div().px(9).pt(6).pb(6).text_size(11.5).text_color(t.muted).child(say(word)); }
  note(t, text) { return div().px(9).py(8).text_size(12.8).line_height("19px").text_color(t.muted).child(text); }

  node(t, { name, layout }) {
    const on = name === this.machine, up = this.up(name);
    return h_flex().id(`node-${name ?? ""}`).h(29).px(10).gap(6).items_center().rounded_full().border(1)
      .border_color(on ? t.accent : t.border).when(on, (el) => el.bg(veil(t.accent, 0.14)))
      .when(up, (el) => el.cursor_pointer().hover((s) => s.bg(on ? veil(t.accent, 0.2) : t.hover)).on_click((_e, cx) => { this.turn(name, cx); cx.notify(); }))
      .child(icon("machine", 12, on ? t.accent : up ? t.muted : t.dim))
      .child(div().max_w(150).truncate().text_size(12.8).text_color(up ? t.foreground : t.dim).when(on, (el) => el.font_medium()).child(name ?? say("thisMac")))
      .when(!up, (el) => el.child(div().flex_none().text_size(11.3).text_color(t.dim).child(say(layout === "loading" ? "connecting" : "offline"))));
  }

  where(t) {
    const { place, machine } = this, mine = spaces().filter((one) => one.machine === machine);
    const space = mine.find((one) => one.id === place.space), tail = place.folder.split(/[\\/]/).filter(Boolean).pop();
    const row = (id, mark, name, path, on, action) => h_flex().id(id).h(33).px(9).gap(10).flex_none().items_center().rounded(8).cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => action(cx)).child(icon(mark, 15, t.muted))
      .child(div().flex_none().max_w(150).truncate().text_size(13.3).text_color(t.foreground).child(name))
      .child(div().flex_1().min_w(0).truncate().text_size(11.8).text_color(t.dim).child(path)).when(Boolean(on), (el) => el.child(on));
    const chosen = row("place", "folder", space && !place.folder ? space.name : tail ?? say("home"), space && !place.folder ? folderOf(space) : place.folder, icon(this.open ? "down" : "right", 12, t.dim),
      (cx) => { this.open = !this.open; this.typing = this.wrong = false; cx.notify(); });
    if (!this.open) return chosen;
    const tick = (on) => (on ? icon("check", 13, t.accent) : null);
    return v_flex().w_full().child(chosen).child(v_flex().w_full().mt(2).rounded(9).bg(t.background).border(1).border_color(t.border).p(3)
      .child(v_flex().id("places").w_full().max_h(204).overflow_y_scrollbar()
        .children(mine.map((one) => row(`place-${one.id}`, "chat", one.name, folderOf(one), tick(one === space && !place.folder), (cx) => this.settle({ space: one.id, folder: "" }, cx))))
        .child(row("place-home", "folder", say("home"), "", tick(!space && !place.folder), (cx) => this.settle({ space: null, folder: "" }, cx))))
      .child(row("place-other", "plus", say("otherFolder"), "", null, (cx) => this.other(cx)))
      .when(this.typing, (el) => el.child(v_flex().w_full().p(5).gap(6)
        .child(Input.new(this.input).h(33).px(9).rounded(8).border_1().border_color(this.wrong ? t.ansi1 : t.accent).bg(t.surface).text_size(13).text_color(t.foreground))
        .when(this.wrong, (el) => el.child(div().px(2).text_size(11.8).text_color(t.ansi1).child(say("noFolder")))))));
  }

  what(t) {
    const key = this.machine ?? "", list = this.lists.get(key), failed = this.failed.has(key);
    return v_flex().w_full()
      .child(choice(t, "start-terminal", "terminal", say("terminal"), () => this.begin(null), { at: this.at === 0, height: 36 }))
      .when(Boolean(list?.length), (el) => el.child(v_flex().id("agents").w_full().max_h(396).overflow_y_scrollbar()
        .children(list.map((agent, n) => choice(t, `start-${agent.key}`, programIcon(t, agent, 16), agent.name, () => this.begin(agent.run), { at: this.at === n + 1, height: 36 })))))
      .when(!list && !failed, (el) => el.child(h_flex().w_full().px(9).py(8).gap(10).items_start().child(spinner(15, t.dim))
        .child(div().flex_1().min_w(0).text_size(12.8).line_height("19px").text_color(t.muted).child(say(this.slow.has(key) ? "slow" : "looking", this.machine ?? say("thisMac"))))))
      .when(Boolean(list) && !list.length, (el) => el.child(this.note(t, say("noneInstalled"))))
      .when(!list && failed, (el) => el.child(this.note(t, say("notLooked"))).child(choice(t, "again", "back", say("lookAgain"), (cx) => { this.look(cx); cx.notify(); })));
  }
}
