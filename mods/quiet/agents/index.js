// The agents whose conversations can be shown. Each file says how to know the agent, where it keeps
// the record of a conversation, and what the lines in it mean.
//
//   known     what its program is called
//   find      where the record is: [{ place, sure }], the likeliest first. Asked for `any`, it need not
//             be sure: the one that is looked for can be told by what was said in it
//   open      how it is read as it grows (from a file by lines, unless it says otherwise)
//   log       what turns its lines into a conversation
//   title     what the conversation is called, from the terminal's title, where that says more
//   question  reads the choices on its screen, where they are not a list with numbers
//   state     how it is doing, from its screen and title, for one that doesn't tell Herdr. `stop` are
//             the keys that stop such a one
//   tells     asks its own program how much of the plan is used and how much the model holds:
//             { plan: { name, limits }, size }, each left out where it isn't known. No plan is null
//   noted     what the record says of the plan, and since when. `usual` is the model where it says none
//   fills     how full the conversation is, as its screen shows it: { used, size, share }. The record's
//             own count is in the log, as `context`
//   guess     how much the model holds where nothing says so
//   run       how it is started, for one that Herdr has no way to start
//   fork      how it is started on a copy of a conversation, given its name, that one's record and the
//             machine: the words of a command, or a line for PowerShell. An agent has none when it can't,
//             or won't while the first one is open.
//             `copies` is for one that makes the copy only once it runs: what to type for it, and what
//             its screen shows then
import { Record } from "../source.js";
import agy from "./antigravity.js";
import claude from "./claude.js";
import codex from "./codex.js";
import copilot from "./copilot.js";
import cursor from "./cursor.js";
import freehand from "./freehand.js";
import grok from "./grok.js";
import hermes from "./hermes.js";
import kimi from "./kimi.js";
import muse from "./muse.js";
import opencode from "./opencode.js";
import pi from "./pi.js";

const AGENTS = [claude, codex, agy, opencode, muse, pi, freehand, hermes, cursor, copilot, grok, kimi];
/** How an agent is drawn in a list, for those that Herdr doesn't know by itself. */
export const programOf = ({ key, name }) => ({ key, name, icon: key === "freehand" ? null : `icons/${key}.svg`, tint: true });
export const starters = AGENTS.filter((agent) => agent.run).map((agent) => ({ ...programOf(agent), run: agent.run }));
const BRIEF = 150 * 1024;

/** A program's own name: `C:\\bin\\codex.CMD` is codex. */
const bare = (path) => String(path ?? "").split(/[\\/]/).pop().toLowerCase().replace(/\.(exe|cmd|bat|ps1)$/, "");

/** What was started, and with what. A script stands after what runs it. */
function startedAs(terminal) {
  let argv = terminal?.foreground?.argv ?? terminal?.argv ?? [];
  if (/^(pwsh|powershell)$/.test(bare(argv[0])) && argv.at(-1).startsWith("& ")) argv = [...argv.at(-1).matchAll(/'((?:[^']|'')*)'/g)].map((one) => one[1].replaceAll("''", "'")); // As Herdr starts one on Windows.
  const script = /^(python[\d.]*|node|bun|deno|ruby|uv)$/.test(bare(argv[0])) ? argv.findIndex((one, n) => n > 0 && !one.startsWith("-")) : 0;
  return argv.slice(Math.max(0, script));
}

/** What a program is called: as it says itself, as its process is named, as Herdr knows it. */
function namesOf(terminal) {
  const names = [terminal?.report?.app, terminal?.foreground?.name, terminal?.program?.key, startedAs(terminal)[0]];
  return names.filter(Boolean).map(bare);
}

/** What to type to start one more of an agent that runs in a terminal: opencode2, if it is that one. Some
 * call themselves something else once they run, and say so in `program`. */
export function nameOf(terminal, agent) {
  const name = bare(startedAs(terminal)[0]);
  return agent.program ?? (agent.known.test(name) ? name : agent.run?.[0] ?? agent.key);
}

const CHORE = /^(acp|agents?|attach|auth|completion|config|console|cron|dashboard|db|debug|desktop|doctor|exec|export|gateway|github|help|import|insights|install|kanban|login|logout|logs|ls|mcp|memory|models?|pairing|plugins?|profiles?|providers?|run|serve|server|sessions?|setup|skills?|stats|status|tools?|trace|uninstall|update|upgrade|version|web|webhooks?|whoami)$/;

/** Whether an agent's program does something else now than hold a conversation: `hermes update`. */
export const atChore = (terminal) => CHORE.test(startedAs(terminal)[1] ?? "");

/** @returns {any} */
export function agentOf(terminal) {
  const names = namesOf(terminal);
  return AGENTS.find((agent) => names.some((name) => agent.known.test(name))) ?? null;
}

/** The reader for a record. A brief one reads only its end, to see which conversation it is. */
export const open = (agent, place, on, brief = false) => (agent.open ? agent.open(place, on, brief) : new Record(place, on, ...(brief ? [BRIEF] : [])));
