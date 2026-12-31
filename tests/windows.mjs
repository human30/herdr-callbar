// Finds and reads the records of made-up agents as on a machine with Windows. See test_windows.py.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { chmodSync, closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, symlinkSync, writeFileSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import "./stub.mjs";

const { STAGE, POWERSHELL, PYTHON, MORE } = process.env;
const known = JSON.parse(readFileSync(STAGE, "utf8")), here = process.platform === "win32";
// Only Windows has its list of processes. What it says is asked in another way elsewhere.
const PROCESSES = here ? "" : `function Get-CimInstance { Get-Process | ForEach-Object { [pscustomobject]@{ ProcessId = $_.Id; ParentProcessId = $_.Parent.Id; CreationDate = $_.StartTime; CommandLine = $_.CommandLine; Name = $_.ProcessName } } }\n`;
const terminals = known.map((one) => ({ address: `pc/${one.name}`, argv: one.argv, title: "", report: null, status: null, records: {}, program: null, labels: {},
  foreground: { pid: one.pid, name: one.argv[0], argv: one.argv, cwd: one.cwd } }));
const screens = {};
const world = globalThis.world = {
  at: known[0], ran: [], sh: null, path: process.env.PATH, terminals: () => terminals, agents: () => [], spaces: () => [], panes: () => [], focused: () => ({}), theme: () => ({}), settings: () => ({}), props: () => ({}), machines: () => [], shared: () => null,
  home: () => "", appHome: () => dirname(STAGE), layout: () => ({}), checking: () => false, knownAgents: async () => [],
  exec: (command, args) => new Promise((done, fail) => {
    world.ran.push(command);
    if (command === "sh" && world.sh !== null) { done({ code: world.sh, stdout: "", stderr: "" }); return; }
    if (command !== "powershell.exe") { fail(new Error(`cannot start ${command}: program not found`)); return; }
    const { home } = world.at, env = { ...process.env, PATH: world.path, USERPROFILE: home, LOCALAPPDATA: join(home, "AppData/Local"), APPDATA: join(home, "AppData/Roaming"), TEMP: join(home, "AppData/Local/Temp"), TMP: join(home, "AppData/Local/Temp"), TMPDIR: join(home, "AppData/Local/Temp") };
    delete env.Path;
    for (const name of Object.keys(env)) if (/^(ANTHROPIC|CLAUDE|CODEX)_/.test(name)) delete env[name];
    const child = spawn(POWERSHELL, [...args.slice(0, -1), PROCESSES + args.at(-1)], { env, stdio: ["ignore", "pipe", "pipe"] });
    const out = [], bad = [];
    child.stdout.on("data", (d) => out.push(d)); child.stderr.on("data", (d) => bad.push(d));
    child.on("close", (code) => done({ code, stdout: Buffer.concat(out).toString(), stderr: Buffer.concat(bad).toString() }));
  }),
  hc: async (args) => ({ code: 0, stdout: JSON.stringify({ text: screens[args.at(-1)] ?? "" }), stderr: "" }),
};
const cx = { notify() {}, spawn(body) { cx.last = Promise.resolve(body(cx)); return cx.last; } };
const mod = (name) => import(new URL(`../mods/quiet/${name}`, import.meta.url));
const { shell, onWindows, same, Record, Rows } = await mod("source.js");
const { powerLine } = await mod("windows.js");
const { agentOf, atChore, open } = await mod("agents/index.js");
const { Chat } = await mod("chat.js");
const { look } = await mod("pictures.js");
const { about } = await mod("changes.js");
const { startable } = await mod("start.js");
const terminal = (name) => terminals.find((one) => one.address === `pc/${name}`);
const at = (name) => { world.at = known.find((one) => one.name === name); return world.at; };

test("a machine is asked with sh first, and with PowerShell from then on where there is none", async () => {
  const hello = { sh: "echo", power: "say ('안녕 ' + $a[0]); say $a[1]" };
  const done = await shell(hello, ["it's ‘so’", '{"a":"\\"}\n%PATH% $x'], "pc");
  assert.deepEqual([done.code, done.stdout, onWindows("pc")], [0, "안녕 it's ‘so’\n{\"a\":\"\\\"}\n%PATH% $x\n", true], done.stderr);
  await shell(hello, ["", ""], "pc");
  assert.deepEqual(world.ran, ["sh", "powershell.exe", "powershell.exe"]);
  world.sh = 97; // The one that comes with Git says where it is.
  assert.equal((await shell(hello, ["", ""], "git")).stdout, "안녕 \n\n");
  world.sh = 0;
  await shell(hello, [], "linux");
  assert.deepEqual(["git", "linux", null].map(onWindows), [true, false, false]);
  world.sh = null;
});

test("names and folders as Windows writes them", () => {
  const named = (argv, more = {}) => agentOf({ foreground: { argv, name: argv[0] }, ...more })?.key ?? null;
  assert.equal(named(["C:\\Users\\me\\.local\\bin\\claude.exe"]), "claude");
  assert.equal(named(["C:\\Program Files\\nodejs\\node.exe", "C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\opencode-ai\\bin\\opencode"]), "opencode");
  assert.equal(named(["C:\\Program Files\\PowerShell\\7\\pwsh.exe", "-NoExit", "-Command", "& 'kimi-code' 'it''s'"]), "kimi");
  assert.equal(named(["C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"]), null);
  assert.equal(atChore({ foreground: { argv: ["pwsh", "-NoExit", "-Command", "& 'hermes' 'update'"] } }), true);
  assert.ok(same("C:\\Work\\한글", "c:/work/한글/") && same("\\\\?\\C:\\a", "C:\\a") && !same("/Work", "/work") && !same("", "C:\\a"));
  assert.equal(about({ name: "shell", input: { command: ["powershell.exe", "-NoProfile", "-Command", "Get-ChildItem"] } }), "Get-ChildItem");
});

test("the whole conversation shows, whichever agent kept it, and goes on as it grows", async () => {
  const [ASKED, FIRST, THANKS, WELCOME] = ["How many lines does notes.md have?", "Let me count them.", "Thanks, that is all.", "You are welcome."];
  const chats = [];
  for (const { name } of known) {
    at(name);
    const chat = new Chat(`pc/${name}`);
    screens[chat.address] = `${ASKED}\n${FIRST}\nIt has 3 lines.`;
    chats.push(chat);
    await chat.refresh(cx);
    assert.deepEqual([chat.state, chat.trouble], ["ready", ""], name);
    const blocks = chat.blocks().filter((b) => b.kind === "user" || b.kind === "assistant");
    assert.deepEqual([blocks[0].text, blocks[1].text, blocks.at(-1).text.includes("| notes.md | 3 |"), blocks.length], [ASKED, FIRST, true, 3], name);
    const ran = chat.blocks().flatMap((b) => b.items ?? []).find((item) => about(item) === "wc -l notes.md");
    if (name !== "agy") assert.equal(String(ran?.result?.text ?? ran?.result).trim(), "3 notes.md", name);
  }
  execFileSync(PYTHON, [MORE, "more", STAGE]);
  for (const chat of chats) {
    at(chat.address.slice(3));
    await chat.refresh(cx);
    assert.deepEqual([chat.trouble, ...chat.log.entries.filter((e) => e.kind === "user" || e.kind === "assistant").map((e) => e.text).slice(-2)], ["", THANKS, WELCOME], chat.address);
  }
});

test("which one is open is known where an agent says so, and left to the screen where not", async () => {
  const sure = {};
  for (const { name } of known) { at(name); sure[name] = (await agentOf(terminal(name)).find(terminal(name))).map((one) => one.sure); }
  for (const name of ["claude", "copilot", "grok", "kimi", "hermes_listed", "pi", "freehand"]) assert.deepEqual(sure[name], [true], name);
  assert.deepEqual([sure.codex, sure.agy, sure.muse, sure.cursor], [[true, false], [false, false], [false], [false]]);
  // Without the note on its process, Claude Code's come by the folder.
  const one = terminal("claude"), { pid } = one.foreground;
  at("claude"); one.foreground.pid = 99999999;
  assert.deepEqual((await agentOf(one).find(one)).map((found) => [found.place.split("/").pop().slice(0, 8), found.sure]), [["01cccccc", false]]);
  one.foreground.pid = pid;
});

test("an agent is started on a copy of a conversation, and the copy is found by what was said in it", async () => {
  const folder = join(at("claude").home, "started here"), told = join(folder, "told.py"), run = (line, path = world.path) => {
    const env = { ...process.env, PATH: path, PYTHONUTF8: "1" };
    delete env.Path;
    return execFileSync(POWERSHELL, ["-NoLogo", "-NoProfile", "-Command", `[Console]::OutputEncoding = [Text.Encoding]::UTF8; ${line}`], { env }).toString().trim();
  };
  mkdirSync(folder);
  writeFileSync(told, "import json, sys\nprint(json.dumps(sys.argv[1:], ensure_ascii=False))\n");
  assert.deepEqual(JSON.parse(run(powerLine([PYTHON, told, "--fork", "C:/a b/it's ‘so’.jsonl", "$x;y"]))), ["--fork", "C:/a b/it's ‘so’.jsonl", "$x;y"]);

  const kind = agentOf(terminal("opencode")), place = "C:/opencode.db\tsession_v2\t1\tses_1";
  writeFileSync(join(folder, "opencode2.ps1"), "if ($args[0] -eq 'api') { '{~data~:{~id~:~ses_new~}}'.Replace('~', [string][char]34); [Console]::Error.WriteLine($args -join ' ') } else { $args -join ' ' }\n");
  assert.equal(run(`Set-ExecutionPolicy Bypass -Scope Process -ErrorAction SilentlyContinue; ${kind.fork("opencode2", place, "pc")}`, folder + delimiter + world.path), "--session ses_new");
  for (const name of ["agy", "opencode", "opencode2"]) {
    at(name);
    assert.ok((await agentOf(terminal(name)).find(terminal(name), true)).length > 0, name);
  }
});

test("a record is read from where it was left, a long one from its end", async () => {
  const file = join(at("claude").home, "긴 record.jsonl"), line = (n) => `{"n":${n},"text":"${"가".repeat(400)}"}`;
  writeFileSync(file, [...Array(400).keys()].map(line).join("\n") + "\n{\"half\":");
  const whole = new Record(file, "pc"), end = new Record(file, "pc", 5000);
  assert.deepEqual([(await whole.more()).length, whole.cut], [400, false]);
  const last = await end.more();
  assert.deepEqual([last.length, JSON.parse(last[0]).n, end.cut], [4, 396, true]);
  writeFileSync(file, "true}\n", { flag: "a" });
  assert.deepEqual([await whole.more(), await end.more(), whole.anew], [['{"half":true}'], ['{"half":true}'], false]);
  writeFileSync(file, "{}\n");
  assert.deepEqual([await whole.more(), whole.anew], [["{}"], true]);
  await assert.rejects(new Record(`${file}.none`, "pc").more(), /gone/);
  // Which one is the latest is known while the agent still has it open.
  const folder = join(world.at.home, "logs"), wait = () => new Promise((done) => setTimeout(done, 1100));
  mkdirSync(folder);
  const held = openSync(join(folder, "held"), "a");
  await wait();
  writeFileSync(join(folder, "left"), "{}");
  await wait();
  writeSync(held, "{}\n");
  const latest = await shell({ sh: "", power: "newest (Get-ChildItem -LiteralPath $a[0]) 2 | ForEach-Object { say $_.Name }" }, [folder], "pc");
  closeSync(held);
  assert.equal(latest.stdout, "held\nleft\n");
});

test("each way to ask a database gives the same", async (t) => {
  const { home } = at("opencode"), base = join(home, ".local/share/opencode/opencode.db"), usual = world.path;
  const only = (name, program) => {
    if (here) return dirname(program);
    const folder = mkdtempSync(join(tmpdir(), "quiet-only-"));
    symlinkSync(program, join(folder, name));
    return folder;
  };
  const system = here ? [join(process.env.SystemRoot, "System32"), process.env.SystemRoot].join(delimiter) : "/nowhere";
  const ask = async (path) => {
    world.path = path;
    const rows = new Rows(base, "pc", () => "select '{\"head\":1,\"at\":1,\"from\":1,\"rows\":2,\"text\":\"' || title || '한\\\"글\\n\"}' from session where id = 'ses_1' union all select '{\"key\":\"1\"}'");
    try { return await rows.more(); } finally { world.path = usual; }
  };
  const want = ['{"head":1,"at":1,"from":1,"rows":2,"text":"Lines in the notes한\\"글\\n"}', '{"key":"1"}'];
  await t.test("Python", async () => assert.deepEqual(await ask(only("python", PYTHON) + delimiter + system), want));
  await t.test("node", async () => assert.deepEqual(await ask(only("node", process.execPath) + delimiter + system), want));
  await t.test("what Windows has itself", { skip: !here && !process.env.OWN_SQLITE }, async () => assert.deepEqual(await ask(system), want));
});

test("an agent's own program tells how much of its plan is used", async () => {
  const folder = join(at("claude").home, "programs"), usual = world.path, tells = fileURLToPath(new URL("stage/tells.py", import.meta.url)), names = ["claude", "codex", "agy", "muse"];
  mkdirSync(folder);
  for (const name of names) {
    writeFileSync(join(folder, name), `#!/bin/sh\nexec '${PYTHON}' '${tells}' ${name} "$@"\n`); // npm lays such a one beside the other on Windows as well.
    chmodSync(join(folder, name), 0o755);
    if (here) writeFileSync(join(folder, `${name}.cmd`), `@"${PYTHON}" "${tells}" ${name} %*\r\n`);
  }
  const kept = join(at("muse").home, ".local/share/muse/model-catalog");
  mkdirSync(kept, { recursive: true });
  writeFileSync(join(kept, "one.json"), JSON.stringify({ rows: [{ model_id: "other", context_limit: 5 }, { model_id: "made-up-1", context_limit: 262144 }] }, null, 1));
  const said = {};
  world.path = folder + delimiter + usual;
  try {
    for (const name of names) {
      at(name);
      const { size = null, plan } = await agentOf(terminal(name)).tells(terminal(name), "made-up-1", false);
      said[name] = [size, plan?.name, ...(plan?.limits ?? []).map((one) => `${one.of} ${one.minutes} ${Math.round(one.share * 100)}`)];
    }
  } finally { world.path = usual; }
  world.path = folder + delimiter + usual;
  writeFileSync(join(at("agy").home, "older"), "");
  try { assert.deepEqual(await agentOf(terminal("agy")).tells(terminal("agy"), null), {}); } finally { world.path = usual; }
  assert.deepEqual(said, { claude: [200000, "Max", " 300 32", " 10080 61", "Opus 10080 12"], codex: [null, "Plus", " 300 84", " 10080 41"],
    agy: [null, "", "Gemini 300 26", "Gemini 10080 61", "Claude and GPT 10080 4"], muse: [262144, "", " 300 8", " 10080 23"] });
});

test("a picture comes over, and a typed folder and what is installed are found", async () => {
  const { home, cwd } = at("claude"), png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  mkdirSync(join(home, "그림"), { recursive: true });
  writeFileSync(join(home, "그림", "a b.png"), png);
  writeFileSync(join(cwd, "here.png"), png);
  for (const path of ["~/그림/a b.png", "here.png", join(home, "그림", "a b.png"), ...(here ? [`/${join(home, "그림", "a b.png").replaceAll("\\", "/")}`] : [])]) {
    look({ path }, "pc", cwd, path, cx);
    await cx.last;
    assert.equal(look({ path }, "pc", cwd, path, cx).width, 1, path);
  }
  look({ path: "none.png" }, "pc", cwd, 1, cx);
  await cx.last;
  assert.equal(look({ path: "none.png" }, "pc", cwd, 1, cx), "failed");
  assert.deepEqual(await startable("pc"), []);
});
