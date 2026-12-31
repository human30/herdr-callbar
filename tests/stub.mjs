// Stands in for what Herdr gives a mod, so that the mods' own code runs without it: elements are plain
// records, and what the mod asks of Herdr is asked of globalThis.world.
import { register } from "node:module";

const kit = `
const element = (name = "") => {
  const node = { $name: name, $kids: [], $id: "", $click: null, $over: null, $down: {}, $text: "", $path: null, $color: null };
  const self = new Proxy(node, { get(_t, name) {
    if (name in node || typeof name === "symbol") return node[name];
    return (...args) => {
      if (name === "child" || name === "children") for (const kid of name === "child" ? args : args[0]) {
        if (kid === null || typeof kid !== "object" && typeof kid !== "string") throw new Error("child(value) expects an element or a string"); // As the real one does.
        node.$kids.push(kid);
      }
      else if (name === "trigger" || name === "content") node.$kids.push(args[0]);
      else if (name === "id") node.$id = args[0];
      else if (name === "on_click") node.$click = args[0];
      else if (name === "on_hover") node.$over = args[0];
      else if (name === "on_mouse_down") node.$down[args[0]] = args[1];
      else if (name === "when") { if (args[0]) args[1](self); }
      return self;
    };
  } });
  return self;
};
export const HoverCard = { new: (id) => element("card").id(id) };
export const PathBuilder = { stroke: (width) => { const path = { width, steps: [] }; const self = { move_to(...a) { path.steps.push(a); return self; }, arc_to(...a) { path.steps.push(a); return self; }, build: () => path }; return self; } };
globalThis.window = { paint_path: (path, color) => { const el = element("arc"); el.$path = path; el.$color = color; return el; } };
export const div = () => element(), h_flex = div, v_flex = div;
export const svg = (path) => element(path), image = svg;
export class View {}
export const TextView = { markdown: (id, text) => element("markdown").id(id).child(text) };
export const Textarea = { new: () => element("textarea") }, Input = { new: () => element("input") };
export const TextareaState = { new: () => ({ $on: {}, $value: "", on(name, body) { this.$on[name] = body; }, value() { return this.$value; }, set_value(v) { this.$value = v; }, set_selected_range() {}, focus() {} }) }, InputState = TextareaState;
export const ScrollHandle = { new: () => ({ scroll_to_item() {}, content_size: () => ({ height: 0 }), viewport_size: () => ({ height: 0 }), offset: () => ({ y: 0 }) }) };
`;
const names = "agents spaces panes terminals focused layout theme settings run exec hc home appHome checking props window nextCommand openOverlay closeOverlay pickFiles pickFolder setAgentOrder knownAgents machines placement shared setShared";
const herdr = names.split(" ").map((n) => `export const ${n} = (...a) => globalThis.world.${n}(...a);`).join("\n");
const hooks = `
const made = ${JSON.stringify({ "gpui-kit": kit, "gpui-base": kit, herdr })};
export async function resolve(name, context, next) {
  return name in made ? { url: "stub:" + name, shortCircuit: true } : next(name, context);
}
export async function load(url, context, next) {
  return url.startsWith("stub:") ? { format: "module", source: made[url.slice(5)], shortCircuit: true }
    : url.includes("/mods/") ? next(url, { ...context, format: "module" }) : next(url, context);
}`;
register("data:text/javascript," + encodeURIComponent(hooks));
