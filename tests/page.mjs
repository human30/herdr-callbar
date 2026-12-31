// Runs the page's own code without Herdr, on the made-up stage in $STAGE. Records are really found and
// read with sh.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { appendFileSync, chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import "./stub.mjs";

const { STAGE } = process.env;
const stage = JSON.parse(readFileSync(join(STAGE, "world.json"), "utf8"));
const known = JSON.parse(readFileSync(join(STAGE, "agents.json"), "utf8"));
const PROGRAM = { claude: "Claude Code", codex: "Codex", agy: "Antigravity" };
const terminals = stage.terminals.map((t) => ({ ...t, program: PROGRAM[t.argv[0]] ? { key: t.argv[0], name: PROGRAM[t.argv[0]] } : null, report: t.status }));
// The other agents work in homes of their own. Two of them tell Herdr how they are doing.
terminals.push(...known.map((one) => ({
  address: `more/${one.name}`, argv: one.argv, title: one.title, report: null, status: null, records: {}, program: null, home: one.home,
  labels: { "herdr.space": "more", "herdr.tab": `more-${one.name}` }, foreground: { pid: one.pid, name: one.argv[0].split("/").pop(), argv: one.argv, cwd: one.cwd } })));
const agents = terminals.filter((t) => t.program).map((t) => ({
  address: t.address, program: t.program, title: t.title, status: t.status.state, focused: t.address === "t1",
  space: t.labels["herdr.space"], tab: t.labels["herdr.tab"], since: t.status_ms }));
const world = globalThis.world = {
  told: [], ran: [], kept: {}, screens: { ...stage.screens }, refuse: "", focus: "t1",
  terminals: () => terminals, agents: () => agents.map((a) => ({ ...a, focused: a.address === world.focus })),
  spaces: () => [], panes: () => terminals.map((t) => ({ terminal: t.address, tab: t.labels["herdr.tab"], cwd: t.foreground.cwd, focused: t.address === world.focus })),
  shared: (name) => world.kept[name], setShared: (name, value) => { world.kept[name] = value; },
  focused: () => ({ terminal: world.focus, tab: terminals.find((t) => t.address === world.focus)?.labels["herdr.tab"] }),
  layout: () => ({ id: "root", children: [{ id: "view", active: "page" }] }), window: () => ({ platform: "macos", visible: true }),
  theme: () => new Proxy({}, { get: () => "#112233" }), settings: () => ({}), checking: () => false, props: () => ({}),
  run: (...a) => { world.ran.push(a); }, home: () => join(STAGE, "home"), appHome: () => join(STAGE, "app"),
  nextCommand: () => new Promise(() => {}), openOverlay: (o) => { world.ran.push(o); return "o"; }, closeOverlay() {}, placement: () => null,
  exec: (command, args, { on } = {}) => new Promise((done) => {
    const child = spawn(command, args, { env: { ...process.env, HOME: on === "more" ? join(STAGE, "agents", world.at) : on ? join(STAGE, "machines", on) : join(STAGE, "home") } });
    const out = [], bad = [];
    child.stdout.on("data", (d) => out.push(d)); child.stderr.on("data", (d) => bad.push(d));
    child.on("close", (code) => done({ code, stdout: Buffer.concat(out).toString(), stderr: Buffer.concat(bad).toString() }));
  }),
  hc: async (args) => {
    const rest = args.slice(args.indexOf("--") + 1);
    if (args[0] === "read") return { code: 0, stdout: JSON.stringify({ text: world.screens[rest[0]] ?? "" }), stderr: "" };
    world.told.push([args[0], ...rest]);
    if (world.refuse) return { code: 1, stdout: "", stderr: JSON.stringify({ error: { message: world.refuse } }) };
    world.after?.(args[0], rest);
    if (args[0] === "run") return { code: 0, stdout: JSON.stringify(world.start(args.slice(0, args.indexOf("--")), rest)), stderr: "" };
    return { code: 0, stdout: JSON.stringify({ outcome: "stopped", path: `/there/${rest[1]?.split("/").pop()}` }), stderr: "" };
  },
};
const cx = {
  notified: 0, notify() { this.notified++; }, sleep: (ms) => new Promise((done) => setTimeout(done, ms / 50)),
  spawn(body) { const going = Promise.resolve(body(cx)); cx.last = going; return going; },
  timer: { every() {}, after(ms, body) { setTimeout(() => body(cx), ms / 50); } }, focus_handle: () => ({ focus() {} }), write_to_clipboard(text) { cx.copied = text; },
};
const mod = (name) => import(new URL(`../mods/quiet/${name}`, import.meta.url));
const { split, cells, measure } = await mod("text.js");
const { paint } = await mod("code.js");
const { about, compare, gather, planOf, toolName } = await mod("changes.js");
const { asked, listOn, questionOn } = await mod("screen.js");
const { machineOf, Record } = await mod("source.js");
const { agentOf } = await mod("agents/index.js");
const { colors, everyone } = await mod("look.js");
const { watch } = await mod("states.js");
const { Talk } = await mod("talk.js");
const { sizeOf, fit } = await mod("pictures.js");
const { Chat } = await mod("chat.js");
const { Page } = await mod("page.js");
const { Beside } = await mod("beside.js");
const { Side } = await mod("side.js");
const { Menu } = await mod("menu.js");
const { Start } = await mod("start.js");
const { rings, short } = await mod("gauge.js");
const plan = await mod("plan.js");
const { lasts, say } = await mod("words.js");

const all = (el, found = []) => { if (el && typeof el === "object") { found.push(el); el.$kids?.forEach((k) => all(k, found)); } return found; };
const texts = (el) => all(el).flatMap((e) => e.$kids.filter((k) => typeof k === "string"));
const press = (el, id) => all(el).find((e) => e.$id === id).$click({}, cx);
const terminal = (address) => terminals.find((t) => t.address === address);
const until = async (check) => { for (let n = 0; n < 200; n++) { if (check()) return; await cx.sleep(1000); } assert.fail(`never: ${check}`); };

test("an answer comes apart into prose, tables, code and pictures", () => {
  const parts = split("Hi\n\n| a | b |\n|---|--:|\n| `x|y` | 2 |\n| c \\| d |\n\n```js\n| not | a table |\n|---|---|\n```\n![Chart](docs/a b.png)\nBye\n```sh\nstill being writ");
  assert.deepEqual(parts.map((p) => Object.keys(p)[0]), ["prose", "table", "code", "picture", "prose", "code"]);
  assert.deepEqual(parts[1].table, { head: ["a", "b"], align: ["left", "right"], rows: [["`x|y`", "2"], ["c | d", ""]] });
  assert.equal(parts[3].picture, "docs/a b.png");
  assert.deepEqual(parts[5], { code: "still being writ", lang: "sh" });
  assert.deepEqual(split("a | b\nno ruler"), [{ prose: "a | b\nno ruler" }]);
  assert.deepEqual(split("![web](https://example.com/a.png)")[0].prose, "![web](https://example.com/a.png)");
  assert.deepEqual(cells("| a | | c |"), ["a", "", "c"]);
});

test("a table fills the page or scrolls, and never runs thinner than its words", () => {
  const table = { head: ["화면", "메모"], rows: [["상품 목록", "그림을 보일 때만 불러와요, 그래서 처음 화면이 훨씬 빨리 떠요"]] };
  assert.equal(measure(table, 760).reduce((a, b) => a + b), 760);
  const numbers = { head: ["화면", "전", "메모"], align: ["left", "right", "left"], rows: [["결제", "3.1초", "카드 스크립트를 뒤로 미뤘어요"]] };
  for (const page of [300, 716, 1640, 3000]) assert.equal(measure(numbers, page).reduce((a, b) => a + b), page);
  const [first, second, last] = measure(numbers, 3000);
  assert.ok(first + second < 300 && last > 2700, "on a wide page the numbers stay beside their names");
  assert.equal(measure({ head: ["a", "b"], align: ["right", "right"], rows: [["1", "2"]] }, 900).reduce((a, b) => a + b), 900);
  const wide = { head: Array(12).fill("이름이 긴 칸"), rows: [Array(12).fill("값")] };
  assert.ok(measure(wide, 760).every((w) => w >= 56));
  const months = { head: [...Array(12).keys()].map(String).concat("note"), align: [...Array(12).fill("right"), "left"],
    rows: [[...Array(12).fill("250,371"), "A note that is long enough to need its room"]] };
  const parts = measure(months, 800);
  assert.ok(parts.reduce((a, b) => a + b) > 800 && parts.at(-1) >= 300); // It scrolls, so the note keeps its room.
});

test("colors change no letter of the code", () => {
  const code = [
    ["ts", "const a: string = `x ${1}\ny`; // 주석 'not a string\nreturn <Card near={() => 1} />;\n/* open"],
    ["py", "def f(x):\n    \"\"\"한 줄\n    두 줄\"\"\"\n    return x['a#b']  # note\n"],
    ["sh", "echo \"$#\" 'a b' # done\nx=${y#z}"], ["json", "{\"a\": [1, true, \"b\"]}"], ["sql", "SELECT * FROM t -- all\nWHERE a = 'x';"],
    ["html", "<!-- c --><a href=\"x\">안녕</a>"], ["diff", "@@ -1 +1 @@\n-a\n+b\n c"], ["", "it's plain"], ["rust", "fn main<'a>() { let x = 'c'; }"],
  ];
  for (const [lang, text] of code) assert.equal(paint(text, lang).map((l) => l.map((p) => p.text).join("")).join("\n"), text, lang);
  const kinds = Object.fromEntries(paint(code[0][1], "ts").flat().map((p) => [p.text.trim(), p.kind]));
  assert.deepEqual([kinds.const, kinds["// 주석 'not a string"], kinds.Card], ["keyword", "comment", "keyword"]);
  const long = "x = [" + "\"a\", ".repeat(40000) + "]";
  const from = Date.now();
  paint(long, "js");
  assert.ok(Date.now() - from < 1500, "slow on a long line");
});

test("changes of every agent's own tools", () => {
  assert.deepEqual(compare("a\nb\nc\n", "a\nB\nc\n").map((l) => l.mark + l.text), [" a", "-b", "+B", " c"]);
  assert.deepEqual(compare("", "a\n").map((l) => l.mark), ["+"]);
  const files = gather([
    { name: "Edit", input: { file_path: "/a.js", old_string: "1", new_string: "2" } },
    { name: "apply_patch", input: "*** Begin Patch\n*** Update File: b.py\n@@ x\n-1\n+2\n+3\n*** Delete File: c\n*** End Patch" },
    { name: "replace_file_content", input: { TargetFile: "/a.js", TargetContent: "2", ReplacementContent: "" } },
    { name: "Write", input: { file_path: "/bad", content: "x" }, error: true }, { name: "Read", input: { file_path: "/a.js" } },
  ]);
  assert.deepEqual(files.map((f) => [f.path, f.added, f.removed, f.gone]), [["/a.js", 1, 2, false], ["b.py", 2, 1, false], ["c", 0, 0, true]]);
  assert.deepEqual([{ name: "Grep", input: { pattern: "x", path: "src" } }, { name: "Glob", input: { path: "src" } }, { name: "shell", input: { command: ["bash", "-lc", "ls -a"] } }].map(about), ["x", "src", "ls -a"]);
  assert.equal(toolName("mcp__github__list_issues"), "github · list issues");
  assert.deepEqual(planOf([{ name: "update_plan", input: { plan: [{ step: "a", status: "completed" }] } }]), [{ text: "a", state: "completed" }]);
});

test("the question on a screen reads as in the helper", () => {
  const { screens, read } = JSON.parse(readFileSync(join(STAGE, "screens.json"), "utf8"));
  screens.forEach((screen, n) => {
    const { text, options, pointed, yesNo } = questionOn(screen);
    assert.deepEqual({ text, options: options.map((o) => [o.key, o.text]), pointed, yesNo }, read[n], screen);
  });
  assert.notEqual(questionOn(screens[0]).mark, questionOn(screens[0].replace("rm -rf build", "rm -rf /")).mark);
  assert.equal(questionOn(`12s\n${screens[0]}`).mark, questionOn(`13s\n${screens[0]}`).mark);
});

test("each agent's own record is found, here and on another machine", async () => {
  for (const [address, key, part] of [["t1", "claude", ".claude/projects"], ["t3", "codex", "rollout-"], ["t6", "agy", "transcript_full"], ["vps/t4", "claude", "machines/vps/.claude"]]) {
    const agent = agentOf(terminal(address)), [found] = await agent.find(terminal(address));
    assert.equal(agent.key, key);
    assert.ok(found.sure && found.place.includes(part), address);
  }
  assert.equal(agentOf(terminal("t5")), null);
  assert.equal(machineOf("vps/t4"), "vps");
});

test("a conversation that another program writes down is found as well", async () => {
  const found = async (name) => { world.at = name; return agentOf(terminal(`more/${name}`)).find(terminal(`more/${name}`)); };
  for (const [name, folder] of [["hermes_tui", ".hermes"], ["hermes_listed", ".hermes/profiles/work"]]) {
    const all = await found(name);
    assert.deepEqual(all.map((one) => one.sure), [true], name);
    assert.ok(all[0].place.endsWith(`${name}/${folder}/state.db\t2\ts1`), all[0].place);
  }
  // Nothing says which one is open: neither what Hermes holds elsewhere nor what a helper said comes up.
  const at = terminal("more/hermes_tui"), { pid } = at.foreground;
  at.foreground.pid = known.find((one) => one.name === "hermes").pid;
  assert.deepEqual((await found("hermes_tui")).map((one) => one.place.split("\t")[2]).sort(), ["other1", "s1"]);
  at.foreground.pid = pid;
  // Codex's server holds them all. The one that began elsewhere when this terminal did isn't surely its own.
  const codex = await found("codex");
  assert.deepEqual(codex.map((one) => [/00-00-(\d\d)ccc/.exec(one.place)[1], one.sure]), [["02", false], ["01", false]]);
});

test("what was typed to call a skill is shown, not the skill", () => {
  const log = agentOf(terminal("more/hermes")).log();
  const say = (key, content, more = {}) => log.feed(JSON.stringify({ key, role: "user", content, at: 1, ...more }));
  say("1", '[IMPORTANT: The user has invoked the "work" skill, indicating they want it. The full skill content is loaded below.]\n\nLots\n\nThe user has provided the following instruction alongside the skill invocation: fix the title\n\n[Runtime note: x]');
  say("2", '[IMPORTANT: The user has invoked the "work" skill, indicating they want it. The full skill content is loaded below.]\n\nLots');
  say("3", "[a report for the model]", { kind: "process_complete", about: '{"display_text":"The build has ended"}' });
  say("4", "Go on", { kind: "internal_notification", about: '{"presentation":"user"}' });
  assert.deepEqual(log.entries.map((e) => [e.kind, e.text]), [["user", "/work fix the title"], ["user", "/work"], ["output", "The build has ended"], ["user", "Go on"]]);
});

// The same conversation, kept by each in its own way.
const TALK = { ASKED: "How many lines does notes.md have?", FIRST: "Let me count them.", THANKS: "Thanks, that is all.", WELCOME: "You are welcome." };
const NAMES = { opencode: "opencode", opencode2: "opencode", muse: "muse", pi: "pi", freehand: "freehand", hermes: "hermes", hermes_tui: "hermes", hermes_listed: "hermes", codex: "codex", cursor: "cursor", copilot: "copilot", grok: "grok", kimi: "kimi" };

test("a conversation reads the same, whichever agent kept it, and goes on as it grows", async () => {
  const chats = [];
  for (const { name } of known) {
    const chat = new Chat(world.focus = `more/${name}`);
    world.at = name;
    world.screens[chat.address] = `${TALK.ASKED}\n${TALK.FIRST}\nIt has 3 lines.`;
    chats.push(chat);
    await chat.refresh(cx);
    assert.equal(agentOf(terminal(chat.address)).key, NAMES[name], name);
    assert.deepEqual([chat.state, chat.trouble, chat.log?.model], ["ready", "", "made-up-1"], name);
    const blocks = chat.blocks().filter((b) => b.event !== "completed"), wrote = name !== "freehand"; // Its one tool is a shell.
    assert.deepEqual(blocks.map((b) => b.kind), ["user", "work", "assistant", "work", "assistant", ...(wrote ? ["changes"] : [])], name);
    assert.deepEqual([blocks[0].text, blocks[2].text, blocks[4].text.includes("| notes.md | 3 |")], [TALK.ASKED, TALK.FIRST, true], name);
    assert.equal(blocks[1].thoughts[0].text, "Counting is enough here.", name);
    const [ran] = blocks[3].items;
    assert.deepEqual([about(ran), String(ran.result?.text ?? ran.result).trim(), ran.error, blocks[3].items.length], ["wc -l notes.md", "3 notes.md", false, wrote ? 2 : 1], name);
    if (wrote) assert.deepEqual(blocks[5].files.map((f) => [f.path.split("/").pop(), f.added, f.removed]), [["count.txt", 1, 0]], name);
  }
  execFileSync("python3", [fileURLToPath(new URL("stage/agents.py", import.meta.url)), STAGE, "more"]);
  for (const chat of chats) {
    world.at = chat.address.slice(5); world.focus = chat.address;
    await chat.refresh(cx);
    assert.deepEqual(chat.log.entries.filter((e) => e.kind === "user" || e.kind === "assistant").map((e) => e.text).slice(-2), [TALK.THANKS, TALK.WELCOME], chat.address);
    assert.equal(chat.log.entries.filter((e) => e.kind === "user").length, 2, `${chat.address}: nothing twice, nothing that was taken back`);
  }
  const { blocks } = chats.find((chat) => chat.address === "more/copilot"), [first] = blocks.call(chats.find((chat) => chat.address === "more/copilot"));
  assert.equal(first.images.length, 1, "a picture that is kept apart from its message");
});

test("where nothing says which conversation is open, the words on the screen do", async () => {
  world.at = "cursor"; world.focus = "more/cursor";
  const chat = new Chat("more/cursor"), shown = world.screens["more/cursor"];
  world.screens["more/cursor"] = "Another conversation altogether.";
  await chat.refresh(cx);
  assert.equal(chat.state, "none");
  world.screens["more/cursor"] = shown;
  chat.lookedAt = 0;
  await chat.refresh(cx);
  assert.equal(chat.state, "ready");
});

test("an agent that tells Herdr nothing is there too, and its screen says how it is doing", async () => {
  world.kept = {}; world.focus = "t1";
  const one = () => everyone().find((a) => a.address === "more/freehand");
  assert.deepEqual([one().untold, one().status, one().program.name], [true, "idle", "Freehand"]);
  assert.ok(!everyone().some((a) => a.address === "more/kimi"), "one that would tell isn't there until it does");
  world.screens["more/freehand"] = "● Running…  5s · ↓ 6 tokens · esc to interrupt";
  await watch(everyone());
  assert.equal(one().status, "working");
  world.screens["more/freehand"] = "› Ask anything";
  await watch(everyone());
  assert.equal(one().status, "done", "it ended while nobody looked");
  const { foreground } = terminal("more/freehand"), { argv } = foreground;
  foreground.argv = [...argv, "login"];
  assert.equal(one(), undefined, "a program at a chore holds no conversation");
  foreground.argv = argv;
  const chat = new Chat(world.focus = "more/freehand");
  world.at = "freehand"; world.told = [];
  await chat.refresh(cx);
  assert.equal(one().status, "idle");
  world.screens["more/freehand"] = "esc to interrupt";
  await chat.refresh(cx);
  await chat.stop();
  assert.deepEqual([chat.status, world.told], ["working", [["keys", "more/freehand", "esc"]]]);
  terminal("more/cursor").title = "Waiting for you";
  await watch(everyone());
  assert.equal(everyone().find((a) => a.address === "more/cursor").status, "blocked");
  terminal("more/cursor").title = "Ready";
});

const OPENCODE = ["  ┃", "  ┃  △ Permission required", "  ┃    # Shell command", "  ┃", "  ┃  $ rm -rf build", "  ┃", "  ┃   Allow once   Allow always   Reject  ctrl+f fullscreen  ⇆ select  enter confirm", "  ┃"].join("\n");
const GROK = ["     ◆ Running the build", "  ┃", "  ┃  ›  Clean the build", "  ┃  │ rm -rf build", "  ┃  ←/→ widen/narrow scope · e edit pattern", "  ┃", "  ┃  1 (○) Always allow: rm", "  ┃  3 (●) Yes, proceed", "  ┃  4 (○) No, reject (type to add feedback)",
  "  ┃    (○) Yes, and don't ask again for anything", "  ┃", "  1/4:select  │  Ctrl+c:cancel"].join("\n");
const KIMI = ["  Thought for 1s", "─".repeat(60), "  question", "  ? Which drink?", "   → [1] Green tea", "         Light and grassy", "     [2] Coffee", "         Strong", "     [3] Other", "   ↑↓ select  1-3 / ↵ choose  esc cancel", "─".repeat(60)].join("\n");

test("the questions of agents that ask in their own way", () => {
  const by = (name) => agentOf(terminal(`more/${name}`));
  const shell = asked(OPENCODE, by("opencode"), "permission");
  assert.deepEqual([shell.text, shell.options.map((o) => o.text)], ["# Shell command\n$ rm -rf build", ["Allow once", "Allow always", "Reject"]]);
  const clean = asked(GROK, by("grok"), "permission");
  assert.deepEqual([clean.text, clean.options.map((o) => [o.key, o.text])], ["Clean the build\nrm -rf build", [["1", "Always allow: rm"], ["3", "Yes, proceed"], ["4", "No, reject (type to add feedback)"]]]);
  const drink = asked(KIMI, by("kimi"), "question");
  assert.deepEqual([drink.text, drink.options.map((o) => o.text), drink.pointed, drink.list], ["question\n? Which drink?", ["Green tea", "Coffee", "Other"], "1", true]);
  assert.equal(listOn("› Ask anything · / commands\n  ↑↓ history"), null);
});

test("what was picked is told apart from the words around it", () => {
  const talk = new Talk();
  const picked = ['{"answers":{"Which drink?":"Coffee","With?":["Milk","Sugar"]}}', 'User has answered your questions: "Which drink?"="Coffee", "With?"="Milk". Go on.', "Neither"].map((text, n) => {
    talk.asks(`q${n}`, { question: "Which drink?", options: ["Tea", "Coffee"] });
    talk.answered(`q${n}`, text);
    return talk.entries.at(-1).answer;
  });
  assert.deepEqual(picked, ["Coffee, Milk, Sugar", "Coffee, Milk", "Neither"]);
});

test("an answer goes in the way the agent takes it", async () => {
  world.at = "opencode"; world.focus = "more/opencode"; world.told = [];
  const chat = new Chat("more/opencode");
  world.screens["more/opencode"] = OPENCODE;
  await chat.refresh(cx);
  world.after = () => { world.screens["more/opencode"] = "△ Reject permission\nenter confirm"; };
  await chat.answer("3", cx);
  assert.deepEqual([world.told, chat.trouble], [[["keys", "more/opencode", "esc"], ["keys", "more/opencode", "enter"]], ""], "a no needs no reason");
  world.told = [];
  world.screens["more/opencode"] = OPENCODE;
  await chat.refresh(cx);
  world.after = () => { world.screens["more/opencode"] = ""; };
  await chat.answer("2", cx);
  assert.deepEqual(world.told, [["keys", "more/opencode", "right", "enter"]]);
  // A list without numbers: down to the choice, and enter only once the pointer is seen there.
  world.told = [];
  chat.question = null;
  world.screens["more/opencode"] = `△ Permission required\n${KIMI}`;
  await chat.refresh(cx);
  world.after = (_what, [, key]) => { world.screens["more/opencode"] = key === "enter" ? "" : `△ Permission required\n${KIMI.replace("→ [1]", "  [1]").replace("  [3]", "→ [3]")}`; };
  await chat.answer("3", cx);
  assert.deepEqual([world.told, chat.trouble], [[["keys", "more/opencode", "down", "down"], ["keys", "more/opencode", "enter"]], ""]);
  world.after = null; world.at = undefined; world.focus = "t1";
});

test("a record is read by whole lines, however it grows", async () => {
  const file = join(STAGE, "a record's.jsonl"), record = new Record(file, null);
  writeFileSync(file, "하나\n둘");
  assert.deepEqual(await record.more(), ["하나"]);
  assert.deepEqual(await record.more(), []);
  appendFileSync(file, "째\n셋\n");
  assert.deepEqual(await record.more(), ["둘째", "셋"]);
  writeFileSync(file, "새로\n");
  await record.more();
  assert.ok(record.anew);
  await assert.rejects(new Record(join(STAGE, "gone"), null).more());
});

test("of a long record the end is read, cut between lines and never inside a letter", async () => {
  for (const shift of [0, 1, 2]) {
    const file = join(STAGE, "long.jsonl"), lines = Array.from({ length: 90000 }, (_x, n) => `${n} 가나다라마바사아자차카타파하`);
    writeFileSync(file, "x".repeat(shift) + lines.join("\n") + "\n");
    const record = new Record(file, null), found = await record.more();
    assert.ok(record.cut && found.length > 50000);
    assert.deepEqual(found, lines.slice(-found.length));
    appendFileSync(file, "다음 줄이에요\n");
    assert.deepEqual(await record.more(), ["다음 줄이에요"]);
  }
});

test("a line too long to hand over is stepped over", async () => {
  const file = join(STAGE, "huge.jsonl"), record = new Record(file, null);
  writeFileSync(file, "a\n");
  assert.deepEqual(await record.more(), ["a"]);
  appendFileSync(file, "가".repeat(3_000_000) + "\nb\n");
  assert.deepEqual(await record.more(), ["b"]);
  appendFileSync(file, "c\n");
  assert.deepEqual(await record.more(), ["c"]);
});

test("a conversation as blocks: work folded between words, changed files at the end", async () => {
  const chat = new Chat("t1");
  await chat.refresh(cx);
  assert.equal(chat.state, "ready");
  assert.deepEqual(chat.blocks().map((b) => b.kind), ["user", "work", "assistant", "work", "assistant", "work", "assistant", "changes", "notice"]);
  assert.equal(chat.blocks(), chat.blocks(), "made once");
  const codex = new Chat("t3"), agy = new Chat("t6");
  await Promise.all([codex.refresh(cx), agy.refresh(cx)]);
  assert.deepEqual(codex.blocks().map((b) => b.kind), ["user", "work", "assistant", "work"]);
  assert.deepEqual(agy.blocks().map((b) => b.kind), ["user", "work", "assistant"]);
  const shell = new Chat("t5");
  await shell.refresh(cx);
  assert.equal(shell.state, "shell");
});

test("an answer is pressed only while its question still stands", async () => {
  const chat = new Chat("vps/t4"), screen = world.screens["vps/t4"];
  await chat.refresh(cx);
  assert.deepEqual(chat.question.options.map((o) => o.key), ["1", "2", "3"]);
  world.told = [];
  world.screens["vps/t4"] = screen.replace("migrate orders", "flush");
  await chat.answer("1", cx);
  assert.deepEqual(world.told, []);
  assert.ok(chat.trouble && chat.question.text.includes("flush"));
  world.after = () => { world.screens["vps/t4"] = ""; };
  await chat.answer("1", cx);
  assert.deepEqual([world.told, chat.trouble, chat.question], [[["keys", "vps/t4", "1"]], "", null]);
});

test("enter follows a digit only where that is what the agent waits for", async () => {
  const chat = new Chat("vps/t4"), screen = world.screens["vps/t4"] = stage.screens["vps/t4"];
  const agent = agents.find((a) => a.address === "vps/t4");
  await chat.refresh(cx);
  world.told = [];
  world.after = () => { agent.status = "working"; }; // It took the 1; its screen is drawn anew only later.
  await chat.answer("1", cx);
  assert.deepEqual(world.told, [["keys", "vps/t4", "1"]]);
  agent.status = "blocked";
  chat.question = null;
  await chat.refresh(cx);
  world.told = [];
  world.after = (_what, [, key]) => { world.screens["vps/t4"] = key === "enter" ? "" : screen.replace("❯ 1", "  1").replace("  2", "❯ 2"); };
  await chat.answer("2", cx);
  assert.deepEqual(world.told, [["keys", "vps/t4", "2"], ["keys", "vps/t4", "enter"]]);
  world.screens["vps/t4"] = screen; world.after = null;
  await chat.refresh(cx);
  await chat.answer("3", cx);
  assert.ok(chat.question && chat.trouble, "nothing moved: the question comes back, with a word on it");
});

test("the page turns with the agent, and words go to the one they were written for", async () => {
  world.focus = "t1"; world.told = [];
  const page = new Page(cx), { chat } = page;
  await until(() => chat.state === "ready");
  const shown = texts(page.render(cx));
  assert.ok(shown.includes("줄어든 만큼") && shown.includes("바뀐 파일 2개") && shown.includes("Opus 4.5"));
  page.input.set_value("half a thought");
  world.focus = "vps/t4";
  page.tick(cx);
  await until(() => page.chat.question);
  assert.equal(page.input.value(), "");
  const asked = page.render(cx);
  assert.ok(texts(asked).includes("Do you want to proceed?") && texts(asked).includes("Opus 4.5 · vps"));
  page.input.set_value("hello");
  page.send(cx);
  assert.deepEqual(world.told, [], "a blocked agent takes an answer, not a message");
  page.input.set_value("");
  const before = cx.notified;
  world.focus = "t1";
  page.tick(cx);
  assert.ok(cx.notified > before, "back at a page that was read before, it is drawn again");
  assert.deepEqual([page.chat, page.input.value()], [chat, "half a thought"]);
  press(page.render(cx), "send");
  await until(() => world.told.length);
  assert.deepEqual(world.told, [["send", "t1", "half a thought"]]);
  assert.ok(texts(page.render(cx)).includes("half a thought"));
});

test("what was refused comes back into the box", async () => {
  world.focus = "t1"; world.told = []; world.refuse = "it is busy";
  const page = new Page(cx);
  await until(() => page.chat.state === "ready");
  page.attach(["/pics/a shot.png"], cx);
  await cx.last;
  assert.ok(page.chat.trouble.includes("it is busy"));
  world.refuse = "";
  page.attach(["/pics/a shot.png"], cx);
  await cx.last;
  world.refuse = "it is busy";
  page.input.set_value("look at this");
  page.send(cx);
  await cx.last;
  assert.deepEqual(world.told.at(-1), ["send", "t1", "'/there/a shot.png' look at this"]);
  assert.deepEqual([page.input.value(), page.chat.files.length, page.chat.waiting.length], ["look at this", 1, 0]);
  world.refuse = "";
});

/** Lets agents be started beside another, and answer there. A copy of Claude Code's goes on in the record
 * that it was made from. */
let count = 0;
function side(t, { answer = "2.6초예요.", starts = () => true } = {}) {
  const kept = { focus: "t1", told: [], ran: [], refuse: "", after: null, start: null, run: world.run };
  const mine = [];
  Object.assign(world, kept, {
    start: (options, argv) => {
      const labels = Object.fromEntries(options.flatMap((one, n) => (one === "--label" ? [options[n + 1].split("=")] : [])));
      const on = options.includes("--on") ? `${options[options.indexOf("--on") + 1]}/` : "", address = `${on}s${++count}`, name = argv.slice(4), pid = 770000 + count;
      const runs = starts(name), at = Math.max(0, name.findIndex((one) => /^(claude|opencode2?|kimi|hermes)$/.test(one)));
      mine.push({ address, options, argv, name });
      terminals.push({ address, argv, title: "", status: null, report: null, records: {}, program: null, labels, state: "live", foreground: runs
        ? { pid, name: name[at], argv: name.slice(at), cwd: options[options.indexOf("--cwd") + 1] } : { pid, name: "bash", argv: ["/bin/bash", "-i"], cwd: "/" } });
      world.screens[address] = runs ? "❯" : "bash: no such program\n$";
      return { address };
    },
    after: (what, [address, text]) => {
      const one = mine.find((made) => made.address === address);
      if (what !== "send" || !one || one.name[0] !== "claude" || !answer) return;
      const home = join(STAGE, "home/.claude"), file = join(home, "projects/-work", `${address}.jsonl`);
      if (!one.asked) writeFileSync(file, one.name.includes("--resume") ? readFileSync(join(home, "projects/-work", `${one.name[2]}.jsonl`)) : "");
      writeFileSync(join(home, "sessions", `${terminal(address).foreground.pid}.json`), JSON.stringify({ sessionId: address }));
      one.asked = true;
      appendFileSync(file, [{ type: "user", message: { role: "user", content: text } }, { type: "assistant", message: { id: `${address}${text}`, role: "assistant", content: [{ type: "text", text: answer }] } }].map((e) => JSON.stringify(e) + "\n").join(""));
    },
  });
  t.after(() => { Object.assign(world, kept); for (const one of mine) { const at = terminals.findIndex((other) => other.address === one.address); if (at >= 0) terminals.splice(at, 1); } });
  return mine;
}
/** Lets the page look, as it does every moment, until something holds. */
const looks = (page, check) => until(() => { if (page.aside.chat) page.aside.chat.readAt = 0; page.tick(cx); return check(); });
const talk = (chat) => chat.blocks().filter((b) => b.kind === "user" || b.kind === "assistant").map((b) => b.text);

test("a question on the way is answered beside the conversation, in a copy of it", async (t) => {
  const made = side(t), page = new Page(cx);
  await until(() => page.chat.state === "ready");
  const { chat } = page, before = talk(chat);
  page.input.set_value("/btw 3G에서는?");
  page.send(cx);
  const beside = page.side();
  assert.deepEqual([page.input.value(), beside.opening, beside.waiting.map((one) => one.text), page.aside.chat === beside], ["", true, ["3G에서는?"], true]);
  await looks(page, () => talk(beside).length === 2);
  const [{ options, name, address }] = made, mark = beside.mark;
  assert.deepEqual(name, ["claude", "--resume", "11111111-1111-4111-8111-111111111111", "--fork-session"]);
  assert.deepEqual(options, ["run", "--bg", "--json", "--no-parent", "--no-notify", "--cwd", terminal("t1").foreground.cwd, "--label", "quiet.beside=t1", "--label", `quiet.mark=${mark}`]);
  const sent = world.told.filter(([what]) => what === "send");
  assert.ok(sent.length === 1 && sent[0][1] === address && sent[0][2].startsWith(`[btw ${mark}]\nThis is a side question`) && sent[0][2].endsWith(`\n[/btw ${mark}]\n\n3G에서는?`));
  assert.deepEqual(talk(beside), ["3G에서는?", "2.6초예요."]);
  page.aside.input.set_value("/btw 와이파이는?"); // It is there already.
  page.aside.send(cx);
  await looks(page, () => talk(beside).length === 4);
  assert.deepEqual(world.told.at(-1), ["send", address, "와이파이는?"]);
  page.input.set_value("/side 하나 더");
  page.send(cx);
  await looks(page, () => talk(beside).length === 6);
  assert.equal(made.length, 1);
  chat.lookedAt = 0; // The first one is looked for again, and is still itself.
  await chat.refresh(cx);
  assert.deepEqual([talk(chat), chat.place.split("/").pop()], [before, "11111111-1111-4111-8111-111111111111.jsonl"]);

  const shown = page.render(cx);
  assert.ok(all(shown).some((e) => e.$id === "beside") && texts(shown).includes("2.6초예요.") && texts(shown).includes("바뀐 파일 2개"));
  assert.equal(all(shown).filter((e) => e.$id === "call").length, 1);
  page.room = page.aside.room = { width: 600, height: 600 };
  assert.ok(!texts(page.render(cx)).includes("바뀐 파일 2개"), "where there is no room for both, the one that was opened shows");

  const again = new Page(cx); // Herdr was closed meanwhile.
  await looks(again, () => again.side()?.entries.length);
  assert.deepEqual([again.side().address, talk(again.side())], [address, talk(beside)]);
  press(again.render(cx), "shut");
  assert.deepEqual([world.ran, again.side(), again.aside.chat], [[["terminal.kill", { terminal: address }]], null, null], "it is gone at once, though Herdr still lists it");
  assert.ok(!all(again.render(cx)).some((e) => e.$id === "beside"));
});

test("where a conversation can't be copied, a fresh one is told what was said", async (t) => {
  const made = side(t, { answer: "", starts: (name) => !name.includes("--fork-session") }), page = new Page(cx);
  await until(() => page.chat.state === "ready");
  page.input.set_value("/btw");
  page.send(cx);
  await page.side().opened;
  assert.deepEqual([made.map((one) => one.name.length), world.told.filter(([what]) => what === "send")], [[4, 1], []], "nothing is asked yet");
  assert.deepEqual(world.ran, [["terminal.kill", { terminal: made[0].address }]]);
  page.aside.input.set_value("왜 그래?");
  page.aside.send(cx);
  await until(() => world.told.at(-1)[0] === "send");
  const [, address, text] = world.told.at(-1), { mark } = page.side();
  assert.equal(address, made[1].address);
  assert.ok(text.startsWith(`[btw ${mark}]\nThis is a side question about a conversation that goes on elsewhere`) && text.includes("## 나\n\n결제 화면이 너무 늦게 떠.") && text.includes("| 상품 목록 |") && text.endsWith(`[/btw ${mark}]\n\n왜 그래?`));
  assert.ok(text.length < 21000);
  terminal(address).foreground = { pid: 1, name: "bash", argv: ["/bin/bash"], cwd: "/" }; // It ended, and left its shell.
  page.aside.input.set_value("rm -rf x");
  page.aside.send(cx);
  await cx.last;
  assert.notEqual(world.told.at(-1)[2], "rm -rf x", "no question becomes a command");
  assert.ok(texts(page.render(cx)).includes(say("besideOver")));
});

test("a side chat that does not open says why and can be tried again", async (t) => {
  let works = false;
  const made = side(t, { starts: () => works }), page = new Page(cx);
  page.input.set_value("/btw too early");
  page.send(cx);
  assert.deepEqual([page.chat.trouble, page.input.value(), made.length], [say("besideFirst"), "/btw too early", 0]);
  await until(() => page.chat.state === "ready");
  page.send(cx);
  await until(() => page.side().trouble);
  assert.ok(page.side().trouble.includes("bash: no such program"));
  assert.deepEqual([page.aside.input.value(), page.side().waiting.length, made.length], ["too early", 0, 2]);
  works = true;
  page.aside.send(cx);
  await looks(page, () => talk(page.side()).length === 2);
  assert.deepEqual(talk(page.side()), ["too early", "2.6초예요."]);
});

test("what stands beside a conversation ends with it", async (t) => {
  const made = side(t), page = new Page(cx);
  await until(() => page.chat.state === "ready");
  await new Beside(page.chat).openUp(cx);
  const [{ address }] = made, first = terminal("t1");
  page.sweep();
  first.state = "exited";
  page.sweep();
  assert.deepEqual(world.ran, [], "it may come back in a moment");
  page.lost.set(address, Date.now() - 20000);
  page.sweep();
  first.state = "live";
  assert.deepEqual(world.ran, [["terminal.kill", { terminal: address }]]);
});

test("each agent's own way to copy a conversation", () => {
  const kind = (name) => agentOf({ argv: [name] }), id = "0199aaaa-bbbb-7ccc-8ddd-eeeeffff0000";
  const forks = [
    ["claude", `/h/.claude/projects/-w/${id}.jsonl`, ["--resume", id, "--fork-session"]], ["codex", `/h/.codex/sessions/2026/12/29/rollout-2026-12-29T10-00-00-${id}.jsonl`, ["fork", id]],
    ["grok", `/h/.grok/sessions/w/${id}/updates.jsonl`, ["--resume", id, "--fork-session"]], ["pi", "/h/a b.jsonl", ["--fork", "/h/a b.jsonl"]],
    ["opencode", "/h/opencode.db\tsession\t0\tses_1", ["--session", "ses_1", "--fork"]], ["agy", `/h/.gemini/antigravity-cli/brain/${id}/.system_generated/logs/transcript_full.jsonl`, ["--conversation", id]],
  ];
  for (const [name, place, args] of forks) assert.deepEqual(kind(name).fork(name, place, null), [name, ...args]);
  const { copies } = kind("agy"), place = forks.at(-1)[1];
  assert.ok(copies.shows(`Forked conversation.\nTo go back, use: /resume 0199aaaa-bbbb-\n7ccc-8ddd-eeeeffff0000`, place) && !copies.shows("> /fork", place));
  for (const name of ["kimi", "hermes", "muse", "freehand", "cursor-agent", "copilot"]) assert.equal(kind(name).fork, undefined, name);

  const folder = mkdtempSync(join(STAGE, "bin-")), program = join(folder, "opencode2"); // It really runs.
  writeFileSync(program, `#!/bin/sh\nif [ "$1" = api ]; then [ "$2 $3 $4" = "session.fork --param sessionID=ses_1" ] && echo '{"data":{"id":"ses_new","fork":{"sessionID":"ses_1"}}}'; else echo "$@"; fi\n`);
  chmodSync(program, 0o755);
  const go = (id) => { const [command, ...args] = kind("opencode2").fork("opencode2", `/h/opencode.db\tsession_v2\t1\t${id}`, null); return execFileSync("sh", ["-c", `${args[1]}; true`, ...args.slice(2)], { env: { PATH: `${folder}:${process.env.PATH}` } }).toString().trim() || command; };
  assert.deepEqual([go("ses_1"), go("ses_2")], ["--session ses_new", "sh"]);
});

test("an agent beside another starts in the user's own shell", async (t) => {
  const made = side(t), page = new Page(cx);
  await until(() => page.chat.state === "ready");
  await new Beside(page.chat).openUp(cx);
  const [command, ...args] = made[0].argv, home = mkdtempSync(join(STAGE, "home-"));
  writeFileSync(join(home, ".profile"), "claude() { printf '[%s]' \"$@\"; }\n"); // As an alias or a changed PATH would be.
  for (const shell of ["/bin/bash", "/bin/sh"]) {
    const out = execFileSync(command, [...args, "it's a $b"], { env: { PATH: process.env.PATH, HOME: home, SHELL: shell }, input: "exit\n", stdio: ["pipe", "pipe", "ignore"] }).toString();
    assert.ok(out.includes("[--resume][11111111-1111-4111-8111-111111111111][--fork-session][it's a $b]"), `${shell}: ${out}`);
  }
});

/** What the agents' own programs were asked, in the home of a machine: tests/stage/tells.py stands in for them. */
const inquired = (home = "home") => { try { return readFileSync(join(STAGE, home, "asked.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line)); } catch { return []; } };
const drawn = (chat, main = true) => rings({ ...Object.fromEntries(["muted", "blocked", "ansi1"].map((name) => [name, name])), foreground: "#112233" }, chat.gauge, main);
/** The rings of one, from the outer one in: how much of a turn each makes, and its color. */
const turns = (ring) => all(ring).filter((e) => e.$path).map(({ $path: { steps }, $color }) => {
  const [[x, top], ...on] = steps, [across, down] = on.at(-1).slice(-2), radius = on.at(-1)[0], at = Math.atan2(across - x, top + radius - down) / 2 / Math.PI;
  return [Math.round((at < 0 ? at + 1 : at) * 100), $color];
}).filter(([, color]) => ["muted", "blocked", "ansi1"].includes(color));

test("how full a conversation is and how much of its plan is used stand in two rings", async (t) => {
  const { exec } = world, heard = [], chat = new Chat("t1");
  t.after(() => { world.exec = exec; });
  world.exec = async (...a) => { const done = await exec(...a); heard.push(done.stdout); return done; };
  await chat.refresh(cx);
  assert.deepEqual([chat.gauge.told, chat.kind.guess(1000, false), chat.kind.guess(1000, true), chat.kind.guess(200001, true)], [null, null, 200000, 1000000]); // Nothing is drawn before it was asked.
  await until(() => chat.gauge.told);
  const [plan, context] = drawn(chat);
  assert.deepEqual([turns(plan), turns(context)], [[[61, "muted"], [32, "muted"]], [[42, "muted"]]]);
  assert.deepEqual(texts(plan), ["Max 요금제 쿼터", "방금 확인", "5시간 한도", "32% 사용", "2시간 10분 뒤에 초기화돼요", "주간 한도", "61% 사용", "3일 5시간 뒤에 초기화돼요", "Opus · 주간 한도", "12% 사용", "3일 5시간 뒤에 초기화돼요"]);
  assert.deepEqual(texts(context), ["컨텍스트", "42% 사용", "84k / 200k 토큰"]);
  // It is asked for what it knows, never for an answer, and who is signed in stays there.
  assert.deepEqual([...new Set(inquired().filter((one) => typeof one === "string" && !/\/|^initialized$/.test(one)))].sort(), ["get_context_usage", "get_usage", "initialize"]);
  assert.ok(heard.some((text) => text.includes("rate_limits")) && !heard.some((text) => text.includes("nobody@example.com")));

  const asked = inquired().length, over = () => all(drawn(chat)[0]).find((e) => e.$over).$over(true, cx);
  await chat.refresh(cx); over();
  await cx.sleep(20000);
  assert.equal(inquired().length, asked, "it is not asked again at once");
  chat.gauge.askedAt = chat.gauge.planAt -= 2 * 60000;
  assert.ok(texts(drawn(chat)[0]).includes("2분 전 확인"));
  await chat.refresh(cx);
  assert.equal(chat.gauge.going, false);
  over(); // Now it is looked at. How much the model holds is known by now.
  await until(() => !chat.gauge.going);
  assert.deepEqual(inquired().slice(asked + 1), ["initialize", "get_usage"]);

  // A limit whose time has come begins anew, and nobody has to say so.
  chat.gauge.plan.limits[0].resets = Date.now() - 1000;
  chat.gauge.askedAt = chat.gauge.planAt -= 60000;
  assert.deepEqual([turns(drawn(chat)[0]), texts(drawn(chat)[0]).slice(2, 5), chat.gauge.due()], [[[61, "muted"]], ["5시간 한도", "0% 사용", "주간 한도"], true]);

  // What stands beside it has its own length and the same plan, which is shown once.
  const aside = new Beside(chat);
  assert.equal(aside.gauge.first, chat.gauge);
  assert.equal(drawn(chat, false).length, 1);
  const page = new Page(cx);
  await until(() => page.chat?.gauge.told);
  assert.deepEqual(all(page.render(cx)).map((e) => e.$id).filter((id) => /-ring$/.test(id)), ["plan-ring", "context-ring"]);
});

test("what the record says of a plan is taken while it is new", async () => {
  const chat = new Chat("t3"), before = inquired().length;
  await chat.refresh(cx);
  await cx.sleep(20000);
  const [plan, context] = drawn(chat);
  assert.deepEqual([turns(plan), turns(context), inquired().length], [[[41, "muted"], [82, "blocked"]], [[69, "muted"]], before]);
  assert.match(texts(plan).slice(0, 5).join("|"), /^Plus 요금제 쿼터\|\d분 전 확인\|5시간 한도\|82% 사용\|(1시간|\d+분).* 뒤에 초기화돼요$/);
  assert.deepEqual(texts(context).at(-1), "187k / 272k 토큰");
  chat.log.limitsTimestamp -= 10 * 60000;
  assert.equal(chat.gauge.due(), true);
  await chat.gauge.ask(cx);
  assert.deepEqual([turns(drawn(chat)[0]), inquired().slice(before)], [[[41, "muted"], [84, "blocked"]], [["codex", "app-server"], "initialize", "initialized", "account/rateLimits/read"]]);
});

test("limits that are for other models are told, and left out of the ring", async () => {
  const chat = new Chat("t6");
  await chat.refresh(cx);
  await until(() => chat.gauge.told);
  const [plan, context] = drawn(chat);
  assert.deepEqual(turns(plan), [[61, "muted"], [26, "muted"]]);
  assert.deepEqual(texts(plan).filter((text) => /한도|%/.test(text)), ["Gemini · 5시간 한도", "26% 사용", "Gemini · 주간 한도", "61% 사용", "Claude and GPT · 주간 한도", "4% 사용"]); // One of them does not say what is left.
  assert.deepEqual([turns(context), texts(context).at(-1)], [[[5, "muted"]], `52k / 1M 토큰 · ${say("guessed")}`]);
  assert.equal(chat.kind.guess(1000, true, "claude-sonnet-4-5"), null); // Nobody says how much that one holds there.
});

test("no ring where there is no plan, or nothing to ask", async (t) => {
  const kind = (name) => agentOf({ argv: [name] }), at = { address: "t1", foreground: { pid: 90001 } }, home = join(STAGE, "home");
  const paid = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { env: { ANTHROPIC_API_KEY: "made up" } });
  t.after(() => { paid.kill(); rmSync(join(home, "plan.json"), { force: true }); });
  await cx.sleep(10000);
  assert.deepEqual((await kind("claude").tells({ ...at, foreground: { pid: paid.pid } }, null, false)).plan.limits, []);
  assert.deepEqual((await kind("muse").tells(at, null)).plan.limits.map((one) => [one.share, one.minutes, one.resets > Date.now()]), [[0.08, 300, true], [0.23, 10080, true]]);
  const kept = join(home, ".local/share/muse/model-catalog"), other = (text) => writeFileSync(join(home, "plan.json"), text);
  mkdirSync(kept, { recursive: true });
  writeFileSync(join(kept, "one.json"), JSON.stringify({ rows: [{ model_id: "other", context_limit: 5 }, { model_id: "made-up-1", context_limit: 262144 }] }, null, 1));
  assert.equal((await kind("muse").tells(at, "made-up-1")).size, 262144);
  other('{"id":2,"error":{"code":-32600,"message":"codex account authentication required to read rate limits"}}');
  assert.deepEqual([await kind("codex").tells(at), await kind("claude").tells(at, null, true), await kind("agy").tells(at)], [{ plan: null }, { size: null }, {}]);
  const before = inquired().length;
  writeFileSync(join(home, "older"), ""); // It might take the word for something to ask its model.
  assert.deepEqual([await kind("agy").tells(at), inquired().length], [{}, before]);
  rmSync(join(home, "older"));
  other('{"type":"control_response","response":{"subtype":"success","request_id":"last","response":{"subscription_type":null,"rate_limits_available":false,"rate_limits":null}}}');
  const chat = new Chat("t1");
  await chat.refresh(cx);
  await until(() => chat.gauge.askedAt && !chat.gauge.going);
  assert.deepEqual(drawn(chat).map((ring) => texts(ring)[0]), ["컨텍스트"]);
});

test("how full it is as the agents' own screens show it", () => {
  const read = (name, screen) => agentOf({ argv: [name] }).fills(screen);
  const shown = [
    ["kimi", "  /help: show commands\n  context: 45.2% (88.1k/195k)", { used: 88100, size: 195000 }], ["grok", "\n  ~/work      94.5k / 200k │ [Dashboard]\n\n", { used: 94500, size: 200000 }],
    ["pi", "> \n~/work (main)\n↑12k ↓3.1k R40k $0.020 21.4%/200k (auto)      made-up • medium", { share: 0.214, size: 200000 }],
    ["hermes", " ⚕ made-up-1 │ ~12.4K/1.05M │ [█░░░░░░░░░] 1% │ 4m\n────\n❯ \n────", { used: 12400, size: 1050000 }],
    ["opencode", "  ~/work        12,340 (6%)  ctrl+p commands    • OpenCode 1.19.6\n", { used: 12340, share: 0.06 }],
    ["freehand", "› \n made-up-1      context ━━━━━━━━───────   45%\n", { share: 0.45 }], ["agy", "> \n  Gemini 2.5 Pro · ctx 42%", { share: 0.42 }],
  ];
  for (const [name, screen, want] of shown) assert.deepEqual([name, read(name, screen), read(name, "It is 45% done (3 of 7).\n\n> ")], [name, want, null]);
  assert.deepEqual(["195k", "1.0M", "12,345", "x", null].map(plan.count), [195000, 1000000, 12345, null, null]);
  assert.deepEqual([0, 940, 84210, 999600, 1048576, 1500000].map(short), ["0", "940", "84k", "1M", "1M", "1.5M"]);
  assert.deepEqual([20000, 59 * 60000, 3600000, 7860000, 86400000, 277200000].map(lasts), ["1분", "59분", "1시간", "2시간 11분", "1일", "3일 5시간"]);
  assert.deepEqual(["max", "chatgpt_plus", "self_serve_business", "", null, "12%"].map(plan.planName), ["Max", "Plus", "Self Serve Business", "", "", ""]);
  assert.deepEqual([plan.whole(["Updating…", "{", ' "a": 1', "}"]), plan.whole(["No such command"]), plan.whole([])], [{ a: 1 }, null, null]);
});

/** The stage's terminals in their projects, as Herdr tells of them. */
function desk(t, { machines = [{ name: null, layout: "ready" }], known = async () => [] } = {}) {
  const before = { ...world };
  t.after(() => { for (const one of terminals) delete one.labels["herdr.pinned"]; Object.assign(world, before); });
  const mine = terminals.filter((one) => !one.address.startsWith("more/"));
  const name = { shop: "쇼핑몰", notes: "메모", orders: "주문 서버" };
  world.ran = []; world.told = []; world.named = {}; world.order = null;
  world.spaces = () => Object.entries(name).map(([id, called]) => {
    const tabs = [...new Set(mine.filter((one) => one.labels["herdr.space"] === id).map((one) => one.labels["herdr.tab"]))];
    return { id, name: called, folder: "", machine: id === "orders" ? "vps" : null, tabs: tabs.map((tab) => ({ id: tab, name: world.named[tab] ?? "1", named: tab in world.named })) };
  });
  world.panes = () => mine.map((one) => ({ pane: `pane-${one.address}`, terminal: one.address, tab: one.labels["herdr.tab"], cwd: one.foreground.cwd, name: null, focused: false, program: one.program ?? { key: "shell", name: "zsh", shell: true } }));
  world.agents = () => agents.map((a) => ({ ...a, tab_name: world.named[a.tab] ?? "1", pinned: Boolean(terminal(a.address).labels["herdr.pinned"]), focused: false }));
  world.machines = () => machines;
  world.knownAgents = known;
  world.setAgentOrder = (order) => { world.order = order; };
  world.closeOverlay = () => { world.ran.push("shut"); };
}
/** A menu on one of them. */
function menu(address, more = {}) {
  world.props = () => ({ overlay: "o", terminal: address, tab: terminal(address).labels["herdr.tab"], ...more });
  world.ran = [];
  return new Menu(cx);
}
const lines = (view) => all(view.render(cx)).filter((e) => e.$click).map((e) => e.$id);

test("a right click offers what fits the one that it is on", (t) => {
  desk(t);
  const first = ["rename", "pin", "again", "view"], last = ["copy-chat", "copy-folder", "close"];
  assert.deepEqual(lines(menu("t1")), [...first, ...last]);
  assert.deepEqual(lines(menu("t3")), [...first, "stop", ...last]); // It works.
  assert.deepEqual(lines(menu("t5")), [...first, "copy-folder", "close"]); // A terminal without an agent.
  world.layout = () => ({ id: "root", children: [{ id: "view", active: "terminals" }] });
  assert.ok(texts(menu("t1").render(cx)).includes(say("openChat")));
  assert.ok(!lines(menu("t5")).includes("view"));
  assert.deepEqual(lines(menu("t1", { tab: "gone" })), []);
});

test("a name goes where Herdr's own lists show it, and a pin to the terminal", (t) => {
  desk(t);
  const name = (address, text) => { const view = menu(address); press(view.render(cx), "rename"); view.input.set_value(text); press(view.render(cx), "save"); return world.ran; };
  assert.deepEqual(name("t1", " 결제 "), ["shut", ["tab.rename", { id: "shop-a", name: "결제" }]]);
  assert.deepEqual(name("t1", "결제 화면 빠르게 하기"), ["shut"]); // As it is called anyway.
  world.named["shop-a"] = "결제";
  assert.deepEqual(name("t1", ""), ["shut", ["tab.rename", { id: "shop-a", name: "" }]]);
  const panes = world.panes;
  world.panes = () => [...panes(), { ...panes()[0], pane: "beside", terminal: null }];
  assert.deepEqual(name("t1", "x"), ["shut", ["pane.rename", { pane: "pane-t1", name: "x" }]]);
  press(menu("t1").render(cx), "pin");
  assert.deepEqual(world.ran, ["shut", ["terminal.pin", { terminal: "t1", pinned: true }]]);
  terminal("t1").labels["herdr.pinned"] = "1";
  press(menu("t1").render(cx), "pin");
  assert.deepEqual(world.ran[1], ["terminal.pin", { terminal: "t1", pinned: false }]);
});

test("closing asks first where something would end", (t) => {
  desk(t);
  press(menu("t1").render(cx), "close"); // Nothing runs, and its project has others.
  assert.deepEqual(world.ran, ["shut", ["tab.close", { id: "shop-a", confirmed: true }]]);
  const view = menu("t3");
  press(view.render(cx), "close");
  assert.deepEqual(world.ran, []);
  assert.ok(texts(view.render(cx)).includes(say("endsWork")) && texts(view.render(cx)).includes(say("logStaysOn", say("thisMac"))));
  view.key({ key: "enter" }, cx);
  assert.deepEqual(world.ran[1], ["tab.close", { id: "shop-b", confirmed: true }]);
  const last = menu("vps/t4");
  press(last.render(cx), "close");
  assert.ok(texts(last.render(cx)).includes(say("endsSpace", "주문 서버")));
  press(last.render(cx), "cancel");
  assert.deepEqual(world.ran, ["shut"]);
  // In a tab with others only its own pane closes.
  const panes = world.panes;
  world.panes = () => [...panes(), { ...panes()[0], pane: "beside", terminal: null }];
  press(menu("t1").render(cx), "close");
  assert.deepEqual(world.ran[1], ["pane.close", { pane: "pane-t1" }]);
});

test("a conversation is copied as what was said, and stopped or started again in its place", async (t) => {
  desk(t, { known: async () => [{ key: "claude", name: "Claude Code", run: ["claude"], installed: true }, { key: "codex", name: "Codex", run: ["codex", "--no-daemon"], installed: false }] });
  const view = menu("t1");
  press(view.render(cx), "copy-chat");
  await until(() => view.step === "told");
  assert.ok(cx.copied.startsWith("# 결제 화면 빠르게 하기\n\n## 나\n\n") && cx.copied.includes("\n## Claude Code\n\n") && cx.copied.includes("| 상품 목록 |"));
  assert.ok(!cx.copied.includes("tool_use") && texts(view.render(cx)).includes(say("copied")));
  await until(() => world.ran.includes("shut"));
  press(menu("t3").render(cx), "stop");
  await cx.last;
  assert.deepEqual([world.told, world.ran], [[["interrupt", "t3"]], ["shut"]]);
  press(menu("t1").render(cx), "again");
  await cx.last;
  assert.deepEqual(world.ran.at(-1), ["tab.new", { space: "shop", folder: terminal("t1").foreground.cwd, argv: ["claude"] }]);
  press(menu("t3").render(cx), "again"); // Not installed there: the list opens, at the same place.
  await cx.last;
  assert.deepEqual(world.ran.at(-1).props, { part: "start", space: "shop", folder: terminal("t3").foreground.cwd });
  press(menu("t5").render(cx), "again");
  assert.deepEqual(world.ran.slice(1), [["tab.new", { space: "shop", folder: terminal("t5").foreground.cwd }], ["layout.select", { stack: "view", child: "terminals" }]]);
});

test("a new one starts on the machine that was picked, and none holds up the others", async (t) => {
  const claude = { key: "claude", name: "Claude Code", run: ["claude"], installed: true };
  const known = ({ on }) => (on === "slow" ? new Promise(() => {}) : on === "vps" ? Promise.reject(new Error("no")) : Promise.resolve([claude, { ...claude, key: "pi", installed: false }]));
  desk(t, { known, machines: [{ name: null, layout: "ready" }, { name: "off", layout: "unavailable" }, { name: "slow", layout: "ready" }, { name: "vps", layout: "ready" }] });
  world.props = () => ({ overlay: "o", space: "notes" });
  const view = new Start(cx), shown = () => lines(view);
  await until(() => shown().includes("start-claude"));
  assert.deepEqual(shown(), ["node-", "node-slow", "node-vps", "place", "start-terminal", "start-claude", "start-muse"]); // The one that is off can't be picked, and says so.
  assert.ok(texts(view.render(cx)).includes(say("offline")));
  press(view.render(cx), "start-claude");
  assert.deepEqual(world.ran, ["shut", ["tab.new", { space: "notes", argv: ["claude"] }]]);
  press(view.render(cx), "node-slow");
  assert.deepEqual([shown().at(-1), texts(view.render(cx)).includes(say("looking"))], ["start-terminal", true]);
  await until(() => texts(view.render(cx)).includes(say("slow", "slow")));
  world.ran = [];
  press(view.render(cx), "start-terminal"); // Without a project there, in the home folder.
  assert.deepEqual(world.ran.slice(1), [["space.new", { machine: "slow", folder: "" }], ["layout.select", { stack: "view", child: "terminals" }]]);
  press(view.render(cx), "node-vps");
  await until(() => texts(view.render(cx)).includes(say("notLooked")));
  assert.ok(texts(view.render(cx)).includes("주문 서버") && shown().includes("again"));
  // Another folder is typed there, and has to be one.
  press(view.render(cx), "place"); press(view.render(cx), "place-other");
  view.input.set_value("~/nowhere"); view.input.$on.submit({}, cx);
  await until(() => view.wrong);
  assert.ok(texts(view.render(cx)).includes(say("noFolder")));
  view.input.set_value("~/srv"); view.input.$on.submit({}, cx);
  await until(() => !view.typing);
  view.key({ key: "down" }, cx); world.ran = []; view.key({ key: "enter" }, cx);
  assert.deepEqual(world.ran[1], ["space.new", { machine: "vps", folder: join(STAGE, "machines/vps/srv") }]);
});

test("what is pinned stands on top, once", (t) => {
  desk(t);
  for (const address of ["t6", "t5", "vps/t4"]) terminal(address).labels["herdr.pinned"] = "1";
  world.focus = "t1";
  const view = new Side(cx).render(cx), rows = all(view).map((e) => e.$id).filter((id) => /^(chat|tab|project)-/.test(id));
  assert.deepEqual(rows, ["tab-shop-c", "chat-t6", "chat-vps/t4", "project-shop", "chat-t1", "chat-t3", "project-notes", "chat-t2"]);
  assert.deepEqual(world.order, ["t6", "vps/t4", "t1", "t3", "t2"]);
  const down = (id) => { all(view).find((e) => e.$id === id).$down.right(); return world.ran.at(-1).props; };
  assert.deepEqual(down("chat-t6"), { part: "menu", terminal: "t6", tab: "notes-b" });
  assert.deepEqual(down("tab-shop-c"), { part: "menu", terminal: "t5", tab: "shop-c" });
  assert.deepEqual(down("project-notes"), { tab: "space", target: { id: "notes" } });
});

test("sizes of pictures", () => {
  const png = readFileSync(join(STAGE, "home/work/shop/docs/load-time.png"));
  assert.deepEqual(sizeOf(png), [1240, 520, "png"]);
  assert.equal(sizeOf(Buffer.from("no picture")), null);
  assert.deepEqual(fit({ width: 1240, height: 520 }, 620, 420), [620, 260]);
});

test("every word is there in both languages, and every icon", () => {
  const folder = fileURLToPath(new URL("../mods/quiet/", import.meta.url));
  const code = readdirSync(folder, { recursive: true }).map(String).filter((n) => n.endsWith(".js")).map((n) => readFileSync(folder + n, "utf8")).join("\n");
  const words = readFileSync(folder + "words.js", "utf8");
  const keys = (from, to) => [...words.slice(words.indexOf(from), words.indexOf(to)).matchAll(/(?:^\s*|[{,]\s*)(\w+): "/gm)].map((m) => m[1]).sort();
  const ko = keys("const KO", "const EN"), en = keys("const EN", "const words");
  assert.deepEqual(ko, en);
  for (const [, key] of code.matchAll(/\bsay\("(\w+)"/g)) assert.ok(ko.includes(key), `say("${key}")`);
  const icons = readdirSync(folder + "icons");
  for (const [, name] of code.matchAll(/\bicon\("([\w-]+)"/g)) assert.ok(icons.includes(`${name}.svg`), name);
});
