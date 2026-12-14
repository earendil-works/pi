// The process a kill test forks (codemode-park-kill.test.ts): it opens the SQLite session at argv[2] and runs the
// script of the park chat, then tells the test where it is and waits there to be killed with SIGKILL.
// - `first`: submits the script and reports `parked` once the code mode call is parked on its first gated call;
// - `replay`: answers that call, and reports `replaying` from inside the woken code mode call's attempt, which never
//   goes on.
// Each message carries the effects this process ran and its pid. Run with `node --conditions=source`.
import { openNodeSqliteStorage } from "../../src/storage/sqlite/node.ts";
import { answer, context, DONE, openPark, parkChat, script, untilParked } from "../codemode-park-support.ts";

const [path, phase] = process.argv.slice(2) as [string, "first" | "replay"];

const KILL_SCRIPT = `const p = await tools.fast({ label: "p" });
const a = await tools.gated({ label: "a" });
const b = await tools.gated({ label: "b" });
return [p, a, b];`;

const chat = parkChat();
const report = (state: string) =>
	process.send!({ state, pid: process.pid, effects: Object.fromEntries(chat.counters.effects) });
chat.setup.faux.setResponses([script(KILL_SCRIPT), DONE]);
if (phase === "replay") {
	chat.hooks.beforeAttempt = async () => {
		report("replaying");
		await new Promise(() => {});
	};
}
const { harness, root } = await openPark(chat, await openNodeSqliteStorage(path));
if (phase === "first") {
	await root.submit({ type: "input", content: "go" }, context);
	await untilParked(harness, 1);
	report("parked");
} else await answer(harness, "a");
