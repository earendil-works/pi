// A parked script survives real process deaths on SQLite (spec §7.6, "Parking"): a forked process parks it and is
// killed with SIGKILL, a second one answers and is killed inside the woken call's replay, and this process finishes it.
import { type ChildProcess, fork } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { openNodeSqliteStorage } from "../src/storage/sqlite/node.ts";
import {
	answer,
	context,
	DONE,
	nestedByLabel,
	openPark,
	parkChat,
	scriptResult,
	scriptTask,
	untilParked,
} from "./codemode-park-support.ts";

const FIXTURE = fileURLToPath(new URL("./fixtures/codemode-park-process.ts", import.meta.url));

type Report = { state: string; pid: number; effects: Record<string, number> };

const children = new Set<ChildProcess>();
const directories = new Set<string>();
afterEach(async () => {
	// Only the processes this test forked.
	for (const child of children) child.kill("SIGKILL");
	children.clear();
	for (const directory of directories) await rm(directory, { recursive: true, force: true });
	directories.clear();
});

/** Fork the fixture in `phase`, wait for its report, and kill it with SIGKILL; resolves once it exited. */
async function runAndKill(path: string, phase: "first" | "replay"): Promise<Report> {
	const child = fork(FIXTURE, [path, phase], {
		execArgv: ["--conditions=source", "--disable-warning=ExperimentalWarning"],
		stdio: ["ignore", "inherit", "inherit", "ipc"],
	});
	children.add(child);
	const exited = new Promise<NodeJS.Signals | null>((resolve) =>
		child.once("exit", (_code, signal) => resolve(signal)),
	);
	const report = await new Promise<Report>((resolve, reject) => {
		child.once("message", (message) => resolve(message as Report));
		child.once("exit", (code) => reject(new Error(`the ${phase} process exited with ${code} before it reported`)));
	});
	child.kill("SIGKILL");
	expect(await exited).toBe("SIGKILL");
	children.delete(child);
	return report;
}

describe("a parked script and SIGKILL", () => {
	it("is parked by one process, woken by another killed in its replay, and finished by a third, each effect once", async () => {
		const directory = await mkdtemp(join(tmpdir(), "pi-durable-codemode-kill-"));
		directories.add(directory);
		const path = join(directory, "session.sqlite");

		const parked = await runAndKill(path, "first");
		expect(parked).toMatchObject({ state: "parked", effects: { p: 1 } });
		const replaying = await runAndKill(path, "replay");
		// The answered call ran in the second process, which died before the script got its result.
		expect(replaying).toMatchObject({ state: "replaying", effects: { a: 1 } });

		const chat = parkChat();
		chat.setup.faux.setResponses([DONE]);
		const { harness } = await openPark(chat, await openNodeSqliteStorage(path));
		const task = await scriptTask(harness);
		// Cut off once, while it ran in the second process: counted once.
		expect((await harness.getTask(task, context))?.restarts).toBe(1);
		await untilParked(harness, 1);
		expect(await answer(harness, "b")).toBe("delivered");
		await harness.waitForTask(task, context);
		expect(await scriptResult(harness)).toEqual({ text: '["fast p","gated a","gated b"]', isError: false });
		// Here only `b` ran: `p` and `a` came from their stored results.
		expect(Object.fromEntries(chat.counters.effects)).toEqual({ b: 1 });
		expect([...(await nestedByLabel(harness)).keys()].sort()).toEqual(["fast:p", "gated:a", "gated:b"]);
		await harness.close(context);
	});
});
