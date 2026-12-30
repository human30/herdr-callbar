// Some agents don't tell Herdr how they are doing. How those are doing is read from their screens, and
// shared between the parts of this layout.
import { hc, setShared, shared, terminals } from "herdr";
import { agentOf } from "./agents/index.js";

/** @type {() => Record<string, { status: string, since: number | null }>} */
const states = () => /** @type {any} */ (shared("quiet.states")) ?? {};

export const stateOf = (address) => states()[address] ?? { status: "idle", since: null };

/** Notes how one is doing, and says whether that is news. What ended unseen is done until it is seen. */
export function note(address, status, seen) {
  const all = states(), before = all[address]?.status ?? "idle";
  if (status === "idle" && !seen && before !== "idle") status = "done";
  if (status === before && all[address]) return false;
  setShared("quiet.states", { ...all, [address]: { status, since: Date.now() } });
  return status !== before;
}

let looking = false;

/** Looks at the ones that nobody looks at now. */
export async function watch(everyone) {
  const mute = everyone.filter((one) => one.untold && !one.focused);
  if (looking || !mute.length) return;
  looking = true;
  try {
    for (const { address } of mute) {
      const terminal = terminals().find((one) => one.address === address), agent = agentOf(terminal);
      const done = await hc(["read", "--json", "--lines", "0", "--", address]);
      if (agent && done.code === 0) note(address, agent.state(JSON.parse(done.stdout).text ?? "", terminal.title ?? ""), false);
    }
  } catch { /* It is looked at again soon. */ } finally { looking = false; }
}
