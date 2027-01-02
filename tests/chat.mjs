// What a conversation does when its agent is replaced, and what the box does when a message is refused.
// Nothing here is real: no record is read from the disk and no program is started.
import assert from "node:assert/strict";
import test from "node:test";
import "./stub.mjs";

const says = (role, text) => JSON.stringify({ type: role, uuid: text, message: { role, id: text, content: [{ type: "text", text }], ...(role === "assistant" ? { model: "claude-opus-4-5" } : {}) } }) + "\n";
const program = (key, name, pid) => ({ program: { key, name }, foreground: { pid, name: key, argv: [key], cwd: "/work" } });
const terminal = { address: "t1", title: "", status: { state: "idle" } };
const world = globalThis.world = {
  records: {}, // What stands in each file.
  open: {}, // The file that a program writes to, by its pid.
  broken: false,
  terminals: () => [terminal],
  agents: () => [{ address: "t1", program: terminal.program, status: "idle", focused: true }],
  exec: async (_command, [, script, , ...args]) => {
    const done = (stdout) => ({ code: 0, stdout, stderr: "" });
    if (!script.includes('tail -c +')) { // It looks for the record, or asks for the plan.
      if (world.broken) throw new Error("no such machine");
      const place = world.open[args[0]];
      if (script.includes("CODEX_HOME")) return done(`own\n${place ?? ""}\n`);
      return done(place ? `! ${place}\n` : "");
    }
    const text = world.records[args[0]], at = Math.max(0, Number(args[1]));
    return done(`${at} ${Buffer.byteLength(text)}\n${Buffer.from(text).subarray(at)}`);
  },
  hc: (args) => (args[0] === "send" ? new Promise((answer) => { world.sending = answer; }) : Promise.resolve({ code: 0, stdout: '{"text":""}', stderr: "" })),
  theme: () => new Proxy({}, { get: () => "#112233" }), settings: () => ({}), window: () => ({ platform: "macos", visible: true }),
  shared: () => undefined, setShared() {}, checking: () => false, panes: () => [], spaces: () => [],
};
const cx = { notify() {}, sleep: () => Promise.resolve(), spawn: (body) => (cx.last = Promise.resolve(body(cx))) };
const { Chat } = await import("../mods/quiet/chat.js");
const { Column } = await import("../mods/quiet/column.js");
const { colors } = await import("../mods/quiet/look.js");
const { rings } = await import("../mods/quiet/gauge.js");
const { agentOf } = await import("../mods/quiet/agents/index.js");

const told = (chat) => chat.blocks().map((one) => one.text);
/** A conversation that was read to its end. */
async function read() {
  Object.assign(terminal, program("claude", "Claude Code", 1));
  world.records = { "/old.jsonl": says("user", "Old question") + says("assistant", "Old answer"), "/new.jsonl": says("user", "New question") };
  world.open = { 1: "/old.jsonl" };
  world.broken = false;
  const chat = new Chat("t1");
  await chat.refresh(cx);
  assert.deepEqual([chat.state, told(chat)], ["ready", ["Old question", "Old answer"]]);
  return chat;
}
const isEmpty = (chat) => assert.deepEqual([chat.state, chat.record, chat.place, chat.log, chat.blocks(), chat.open.size, chat.paints.size, chat.gauge.shown], ["none", null, null, null, [], 0, 0, null]);

test("a program that was started anew doesn't show what the one before it said", async () => {
  const chat = await read(), column = new Column(cx);
  column.turn(chat);
  chat.open.add("plan"); chat.paints.set("code", {});
  chat.gauge.shown = { share: 0.9 };
  chat.gauge.plan = { name: "Max", limits: [{ share: 0.5, minutes: 300, resets: null, of: "", only: null }] };
  chat.gauge.planAt = Date.now();
  terminal.foreground = { ...terminal.foreground, pid: 2 };
  await chat.refresh(cx);
  isEmpty(chat);
  column.draw(colors(), cx, 800); // The plan is still known, and is drawn without a record.
  await chat.refresh(cx);
  isEmpty(chat);
  world.open[2] = "/new.jsonl";
  await chat.refresh(cx);
  assert.deepEqual([chat.state, told(chat)], ["ready", ["New question"]]);
});

const plan = (name) => ({ plan: { name, limits: [{ share: 0.5, minutes: 300, resets: null, of: "", only: null }] } });
const ringed = (chat) => rings(colors(), chat.gauge, true).map((ring) => ring.$id);

test("the plan of one agent isn't shown for another", async (t) => {
  const [claude, codex] = ["claude", "codex"].map((name) => agentOf({ argv: [name] })), kept = [claude.tells, codex.tells];
  t.after(() => { [claude.tells, codex.tells] = kept; });
  const answers = [];
  claude.tells = codex.tells = () => new Promise((done) => { answers.push(done); });
  const chat = await read(); // It asks at once.
  answers[0](plan("Max"));
  await new Promise(setImmediate);
  assert.deepEqual(ringed(chat), ["plan-ring-t1"]);
  const late = chat.gauge.ask(cx);

  // Claude Code is started anew, so it is still its plan. Then it is Codex, which has no record either.
  terminal.foreground = { ...terminal.foreground, pid: 2 };
  await chat.refresh(cx);
  isEmpty(chat);
  assert.deepEqual([chat.gauge.plan.name, chat.gauge.going], ["Max", true]);
  Object.assign(terminal, program("codex", "Codex", 3));
  let notified = 0;
  await chat.refresh({ ...cx, notify() { notified++; } });
  isEmpty(chat);
  assert.deepEqual([chat.gauge.plan, chat.gauge.planAt, chat.gauge.going, ringed(chat), notified], [null, 0, false, [], 1]);

  chat.kind = claude; // As it is while the record of Codex is looked for.
  await chat.gauge.ask(cx);
  assert.equal(answers.length, 2, "Claude Code isn't asked for the plan of Codex");
  chat.kind = null;

  // What Claude Code says now comes too late, and doesn't end the wait for Codex.
  world.open[3] = "/new.jsonl";
  await chat.refresh(cx);
  assert.deepEqual([chat.state, answers.length, chat.gauge.going], ["ready", 3, true]);
  answers[1](plan("Max"));
  await late;
  assert.deepEqual([chat.gauge.plan, chat.gauge.going], [null, true]);
  answers[2](plan("Plus"));
  await new Promise(setImmediate);
  assert.deepEqual([chat.gauge.plan.name, chat.gauge.going], ["Plus", false]);
});

test("another agent in the same terminal has no conversation yet", async () => {
  const chat = await read();
  Object.assign(terminal, program("codex", "Codex", 1));
  world.open = {};
  await chat.refresh(cx);
  isEmpty(chat);
});

test("a program that goes on with the same conversation keeps it as it was read", async () => {
  const chat = await read(), { log } = chat;
  chat.open.add("plan");
  terminal.foreground = { ...terminal.foreground, pid: 2 };
  world.open = { 2: "/old.jsonl" };
  await chat.refresh(cx);
  assert.deepEqual([chat.state, chat.log === log, chat.open.size, chat.pid], ["ready", true, 1, 2]);
});

test("the same program keeps its conversation while its record can't be told", async () => {
  const chat = await read();
  world.open = {};
  chat.lookedAt = 0;
  await chat.refresh(cx);
  assert.deepEqual([chat.state, told(chat)], ["ready", ["Old question", "Old answer"]]);
});

test("where the new program's record can't be looked for, the old one isn't shown either", async () => {
  const chat = await read();
  terminal.foreground = { ...terminal.foreground, pid: 2 };
  world.broken = true;
  await chat.refresh(cx);
  isEmpty(chat);
  assert.match(chat.trouble, /no such machine/);
});

test("what was sent to a new program is found in its record", async () => {
  const chat = await read();
  chat.waiting = [{ text: "New question", files: [], at: Date.now(), sent: Date.now(), after: 1 }];
  terminal.foreground = { ...terminal.foreground, pid: 2 };
  await chat.refresh(cx);
  assert.equal(chat.waiting.length, 1);
  world.open[2] = "/new.jsonl";
  await chat.refresh(cx);
  assert.deepEqual(chat.waiting, []);
});

const busy = { code: 1, stdout: "", stderr: '{"error":{"message":"it is busy"}}' };
const file = (name) => ({ name, path: `/there/${name}` });
/** A box whose message is on its way. */
async function sending(text, files) {
  const chat = await read(), column = new Column(cx);
  column.turn(chat);
  column.input.set_value(text);
  chat.files = files;
  world.sending = null;
  column.send(cx);
  await new Promise(setImmediate);
  assert.deepEqual([column.input.value(), chat.files], ["", []]);
  const answer = async (done) => { world.sending(done); await cx.last; };
  return { chat, column, refuse: () => answer(busy), take: () => answer({ code: 0, stdout: "{}", stderr: "" }) };
}
const names = (chat) => chat.files.map((one) => one.name);

test("a message that is refused late takes nothing from the next one", async () => {
  const { chat, column, refuse } = await sending("First", [file("a.png"), file("b.png")]);
  chat.files.push({ ...file("b.png") }, file("c.png"));
  column.input.set_value("Second");
  await refuse();
  assert.deepEqual([column.input.value(), names(chat)], ["First\n\nSecond", ["a.png", "b.png", "c.png"]]);
  assert.match(chat.trouble, /it is busy/);
});

test("a message that is refused comes back as it was, and once", async () => {
  const { chat, column, refuse } = await sending("First", [file("a.png")]);
  await refuse();
  assert.deepEqual([column.input.value(), names(chat)], ["First", ["a.png"]]);
  const again = await sending("First", []);
  again.column.input.set_value("First");
  await again.refuse();
  assert.equal(again.column.input.value(), "First");
});

/** Two messages, one behind the other, and something newer in the box. */
async function two() {
  const { chat, column } = await sending("First", [file("a.png"), file("same.png")]);
  chat.files = [file("b.png"), file("same.png")];
  column.input.set_value("Second");
  const refuse = async () => { world.sending(busy); await new Promise(setImmediate); };
  column.send(cx);
  chat.files.push(file("c.png"));
  column.input.set_value("Draft");
  return { chat, column, refuse };
}

test("messages that are refused one after the other come back in the order they were written", async () => {
  const { chat, column, refuse } = await two();
  await refuse();
  assert.deepEqual([column.input.value(), names(chat)], ["First\n\nDraft", ["a.png", "same.png", "c.png"]]);
  await refuse();
  assert.deepEqual([column.input.value(), names(chat)], ["First\n\nSecond\n\nDraft", ["a.png", "same.png", "b.png", "c.png"]]);
  // All of it goes out as one, and comes back as one.
  column.send(cx);
  await new Promise(setImmediate);
  column.input.set_value("Newer");
  await refuse();
  assert.deepEqual([column.input.value(), names(chat)], ["First\n\nSecond\n\nDraft\n\nNewer", ["a.png", "same.png", "b.png", "c.png"]]);
});

test("the order stays when another conversation is shown, or the first message is changed, in between", async () => {
  const away = await two();
  await away.refuse();
  away.column.turn(new Chat("t2"));
  await away.refuse();
  away.column.turn(away.chat);
  assert.equal(away.column.input.value(), "First\n\nSecond\n\nDraft");
  const changed = await two();
  await changed.refuse();
  changed.column.input.set_value("First of all\n\nDraft");
  await changed.refuse();
  assert.equal(changed.column.input.value(), "First of all\n\nDraft\n\nSecond");
});

test("files that are refused without words leave the next words alone", async () => {
  const { chat, column, refuse } = await sending("", [file("a.png")]);
  column.input.set_value("Second");
  await refuse();
  assert.deepEqual([column.input.value(), names(chat)], ["Second", ["a.png"]]);
});

test("a message that is refused while another conversation is shown waits with its own draft", async () => {
  const { chat, column, refuse } = await sending("First", [file("a.png")]);
  column.input.set_value("Second");
  column.turn(new Chat("t2"));
  column.input.set_value("Elsewhere");
  await refuse();
  assert.equal(column.input.value(), "Elsewhere");
  column.turn(chat);
  assert.deepEqual([column.input.value(), names(chat)], ["First\n\nSecond", ["a.png"]]);
});

test("what was sent takes nothing with it that came later", async () => {
  const { chat, column, take } = await sending("First", [file("a.png")]);
  chat.files.push(file("b.png"));
  column.input.set_value("Second");
  await take();
  assert.deepEqual([column.input.value(), names(chat)], ["Second", ["b.png"]]);
});
