// The supervisor (`src/supervisor.ts`) through `test/quick-supervisor.ts` (its waits 5 ms): only a listening message
// with its port marks a start served, so a start that says `listening` without one and exits is a failed first start;
// a `start.json` it can't write or remove is said in its log and supervision goes on (the crashed server started
// again), never an unhandled rejection that ends it; it starts a restart's helper with the environment and folder
// asked, and answers `invalid`, running on, when it can't; two stops are one, so the server's close is never cut off.
// The other supervision cases are in `command.test.ts`.

import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { ASK_MS, askSupervisor, type SupervisorRequest } from "../src/local-socket.ts";
import { eventually } from "./until.ts";

const run = promisify(execFile);

const SUPERVISOR = fileURLToPath(new URL("./quick-supervisor.ts", import.meta.url));

/** Each step's bound: the supervisor ends at once or after a crash and one quick restart. */
const RUN_MS = 60_000;

/**
 * Supervises a server running `script` (node `-e`) on a data folder of the case's own until the supervisor ends: its
 * exit code and its log. `script` sees `ONCE`, a path in the case's folder, to tell its first start from the next.
 */
async function supervised(t: TestContext, script: string, prepare?: (data: string) => Promise<void>) {
	const root = await mkdtemp(join(tmpdir(), "pi-roam-supervisor-"));
	t.after(() => rm(root, { recursive: true, force: true }));
	const data = join(root, "data");
	await mkdir(data, { mode: 0o700 });
	await prepare?.(data);
	const once = JSON.stringify(join(root, "once"));
	const body = `const fs = require("node:fs"); const ONCE = ${once}; ${script}`;
	const code = await run(process.execPath, ["--conditions=source", SUPERVISOR, data, "-e", body], {
		timeout: RUN_MS,
	}).then(
		() => 0,
		(error: { readonly code?: number }) => error.code ?? -1,
	);
	return { code, log: await readFile(join(data, "logs", "server.log"), "utf8") };
}

/** A first start that sends `message` and exits 1, and a second that exits 0 (a stop). */
const firstSends = (message: string) =>
	`if (fs.existsSync(ONCE)) process.exit(0); fs.writeFileSync(ONCE, ""); process.send(${message}, () => process.exit(1));`;

describe("the supervisor", () => {
	// Astra, code review: a start that said `listening` with no port counted as served and was started again.
	it("counts a start served only by a listening message with its port", async (t) => {
		const { code, log } = await supervised(t, firstSends('{ kind: "listening" }'));
		assert.equal(code, 1, `a failed first start ends supervision with its code: ${log}`);
		assert.equal(log.match(/the server starts/g)?.length, 1, "started once");
	});

	// Astra, code review: a `start.json` that is a folder made the listening start's removal an unhandled rejection.
	it("says a start.json it can't remove in its log and keeps supervising", async (t) => {
		const { code, log } = await supervised(t, firstSends('{ kind: "listening", port: 1234 }'), (data) =>
			mkdir(join(data, "start.json")),
		);
		assert.match(log, /could not update start\.json/);
		assert.equal(log.match(/the server starts/g)?.length, 2, `the crashed server started again: ${log}`);
		assert.equal(code, 0, "the second start's stop ends supervision");
	});

	it("starts a restart's helper with the environment and folder asked, and answers `invalid`, running on, when it can't", async (t) => {
		const root = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-supervisor-")));
		t.after(() => rm(root, { recursive: true, force: true }));
		const data = join(root, "data");
		await mkdir(data, { mode: 0o700 });
		const server =
			'setInterval(() => {}, 1000); process.on("SIGTERM", () => process.exit(0)); process.send({ kind: "listening", port: 1 });';
		const child = spawn(process.execPath, ["--conditions=source", SUPERVISOR, data, "-e", server], {
			stdio: "ignore",
			timeout: RUN_MS,
		});
		const ended = new Promise<number | null>((resolve) => child.once("exit", resolve));
		const ask = (request: SupervisorRequest) => askSupervisor(data, request, ASK_MS);
		const log = () => readFile(join(data, "logs", "server.log"), "utf8").catch(() => "");
		await eventually(log, (text) => text.includes("the server starts"));

		const said = 'console.log("helper", process.env.ASKED, Object.keys(process.env).includes("HOME"), process.cwd())';
		const helper = { command: [process.execPath, "-e", said], env: { ASKED: "yes" }, cwd: root };
		const invalid = { kind: "answered", answer: { kind: "invalid" } };
		assert.deepEqual(await ask({ kind: "hand-over", helper: { ...helper, command: [] } }), invalid);
		assert.deepEqual(await ask({ kind: "hand-over", helper: { ...helper, cwd: join(root, "gone") } }), invalid);
		const handed = await ask({ kind: "hand-over", helper });
		assert.ok(handed.kind === "answered" && handed.answer.kind === "handed-over", JSON.stringify(handed));
		await eventually(log, (text) => text.includes(`helper yes false ${root}`));

		const status = await ask({ kind: "status" });
		assert.ok(status.kind === "answered" && status.answer.kind === "supervising");
		assert.deepEqual(status.answer.command, ["-e", server], "what it runs, for the restart to listen as before");
		await ask({ kind: "stop" });
		assert.equal(await ended, 0);
	});

	// Astra, code review: a second stop's `SIGTERM` ended a server that was closing.
	it(
		"sends its server one SIGTERM however often it is asked to stop",
		{
			// Every signal ends a process at once there: no handler runs.
			skip: process.platform === "win32",
		},
		async (t) => {
			const root = await mkdtemp(join(tmpdir(), "pi-roam-supervisor-"));
			t.after(() => rm(root, { recursive: true, force: true }));
			const [data, closed] = [join(root, "data"), join(root, "closed")];
			await mkdir(data, { mode: 0o700 });
			// Its handler runs once, as Pi Roam's server's; its close goes on until the test lets it end.
			const server = `const fs = require("node:fs"); process.once("SIGTERM", () => { console.log("closing");
			setInterval(() => fs.existsSync(${JSON.stringify(closed)}) && (console.log("closed"), process.exit(0)), 5); });
			setInterval(() => {}, 1000); process.send({ kind: "listening", port: 1 }); console.log("ready");`;
			const child = spawn(process.execPath, ["--conditions=source", SUPERVISOR, data, "-e", server], {
				stdio: "ignore",
				timeout: RUN_MS,
			});
			const ended = new Promise<number | null>((resolve) => child.once("exit", resolve));
			const log = () => readFile(join(data, "logs", "server.log"), "utf8").catch(() => "");
			await eventually(log, (text) => text.includes("ready"));
			await askSupervisor(data, { kind: "stop" }, ASK_MS);
			await eventually(log, (text) => text.includes("closing"));
			await askSupervisor(data, { kind: "stop" }, ASK_MS);
			await writeFile(closed, "");
			assert.equal(await ended, 0);
			assert.match(await log(), /^closed$/m, "its close ended by itself");
		},
	);
});
