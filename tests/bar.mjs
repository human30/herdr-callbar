// Runs the bar's own code without Herdr: its modules are stood in for, its elements are plain
// records. Reads one JSON command per line and answers with what the bar shows.
import { register } from "node:module";
import { createInterface } from "node:readline";

const stub = `
const element = () => {
  const node = { $kids: [], $id: "", $click: null, $calls: {} };
  return new Proxy(node, { get(_t, name, self) {
    if (name in node || typeof name === "symbol") return node[name];
    return (...args) => {
      if (name === "child") node.$kids.push(args[0]);
      else if (name === "children") node.$kids.push(...args[0]);
      else if (name === "id") node.$id = args[0];
      else if (name === "on_click") node.$click = args[0];
      else if (name === "when") { if (args[0]) args[1](self); }
      else node.$calls[name] = args;
      return self;
    };
  } });
};
export const div = element, h_flex = element, v_flex = element;
export const svg = (path) => element().id(path), image = svg;
export class View {}
`;
const herdr = `
const w = globalThis.world;
export const agents = () => w.agents, spaces = () => w.spaces, theme = () => w.theme;
export const run = (...a) => { w.ran.push(a); }, home = () => "/home/someone", checking = () => false;
export const exec = async (...a) => { w.execs.push(a); return w.exec; };
export const props = () => w.props, shared = (k) => w.shared[k], setShared = (k, v) => { w.shared[k] = v; };
export const nextCommand = () => new Promise((done) => { w.command = done; });
export const openOverlay = (s) => { w.ran.push(["overlay", s]); return "o1"; }, closeOverlay = () => {}, placement = () => w.placement ?? null;
`;
const hooks = `
const made = ${JSON.stringify({ "gpui-kit": stub, "gpui-base": stub, herdr })};
export async function resolve(name, context, next) {
  return name in made ? { url: "stub:" + name, shortCircuit: true } : next(name, context);
}
export async function load(url, context, next) {
  return url.startsWith("stub:") ? { format: "module", source: made[url.slice(5)], shortCircuit: true }
    : url.includes("/mods/") ? next(url, { ...context, format: "module" }) : next(url, context);
}`;
register("data:text/javascript," + encodeURIComponent(hooks));

const program = (key, name) => ({ key, name, icon: `icons/${key}.svg`, tint: false });
const agent = (address, key, name, space, focused) => ({
  address, program: program(key, name), pane_name: null, space, space_name: space.toUpperCase(), status: "idle", focused });
const world = globalThis.world = {
  agents: [agent("t1", "claude", "Claude Code", "api", true), agent("vps/t2", "codex", "Codex", "web", false)],
  spaces: [{ id: "api", machine: null }, { id: "web", machine: "vps" }],
  theme: new Proxy({}, { get: (_t, name) => `#${String(name)}` }),
  shared: {}, ran: [], execs: [], props: {}, exec: { code: 0, stdout: "{}", stderr: "" }, command: null,
};
const cx = {
  notify() {}, sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
  spawn(body) { Promise.resolve(body(cx)).catch((error) => { console.error(error); process.exit(1); }); },
  timer: { every(ms, body) { setInterval(() => body(cx), ms); } },
};
const { default: Callbar } = await import(new URL("../mods/callbar/main.js", import.meta.url));
let bar = new Callbar();
bar.init({}, cx);

const text = (node) => typeof node === "object" ? node.$kids.flatMap(text) : [String(node)];
const find = (node, id) => typeof node !== "object" ? null
  : node.$id === id ? node : node.$kids.map((kid) => find(kid, id)).find(Boolean) ?? null;

for await (const line of createInterface({ input: process.stdin })) {
  const { do: what, id, set } = JSON.parse(line);
  if (set) Object.assign(world, set);
  if (what === "click") find(bar.render(cx), id).$click({}, cx);
  if (what === "command") world.command(id);
  if (what === "focus") world.agents.forEach((a) => { a.focused = a.address === id; });
  if (what === "reload") { bar = new Callbar(); bar.init({}, cx); }
  const shown = bar.render(cx);
  console.log(JSON.stringify({ text: text(shown), status: bar.state.status, ran: world.ran, execs: world.execs, shared: world.shared }));
}
process.exit(0);
