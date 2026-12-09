// Tests of the worker's side (slice 10 §3): the start message, the lock, `started` on `connect`, `ready`; shutdown
// during startup, the parent's disconnect and SIGTERM each run the closers and exit; `fatal` redacted; what it runs
// sent with `ready`, `reloaded` and `reload_failed`, and `ready` listing what loaded.

import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../../src/context/index.ts";
import { hostKind, str } from "../../../src/contracts/index.ts";
import { createPlugins, type PluginScript } from "../../../src/node/plugins/index.ts";
import type { FromWorker, Runs } from "../../../src/node/workers/control.ts";
import { type Exit, WorkerProcess } from "../../../src/node/workers/process.ts";
import type { WorkerBehaviour } from "../fixtures/workers/control.ts";
import { tempRoot, writePlugin } from "../plugins/support.ts";
import { until } from "./support.ts";

const ENTRY = fileURLToPath(new URL("../fixtures/workers/worker.ts", import.meta.url));

const PLUGINS = fileURLToPath(new URL("../fixtures/workers/plugins/", import.meta.url));

const Session = hostKind("session", { id: str() });

/** A worker plugin whose script throws at its evaluation. */
const BROKEN = { "worker.ts": 'throw new Error("evaluation failed");\n' };

/** The worker scripts of the fixture plugins and of `more` (by directory: each file's source), as the server ships them. */
async function scriptsOf(
	more: Readonly<Record<string, Readonly<Record<string, string>>>> = {},
): Promise<readonly PluginScript[]> {
	const root = await tempRoot();
	await cp(PLUGINS, root, { recursive: true });
	for (const [dir, files] of Object.entries(more)) await writePlugin(root, dir, files);
	const kinds = { worker: { platform: "node", hostPackages: ["@earendil-works/chord"] } } as const;
	const plugins = createPlugins({ roots: [root], kinds, onError: () => {} }, context);
	const scripts = await plugins.scripts("worker", context);
	plugins.close();
	return scripts;
}

/** Each built script's digest and directory by plugin name: what a worker that loaded every one of `scripts` runs. */
function runsOf(scripts: readonly PluginScript[]): Runs {
	return new Map(
		scripts.flatMap(({ plugin, built }) =>
			built.kind === "script" ? [[plugin.name, { digest: built.digest, dir: plugin.dir }] as const] : [],
		),
	);
}

/** What the `ready` among `control` says loaded: its report's added and failed plugins, and what it runs. */
function loadedIn(control: readonly FromWorker[]) {
	const ready = control.find((message): message is Extract<FromWorker, { kind: "ready" }> => message.kind === "ready");
	return {
		added: ready?.report.plugins.added,
		failed: ready?.report.failed.map(({ plugin }) => plugin),
		runs: [...(ready?.runs.keys() ?? [])],
	};
}

/** The fixture worker forked and started with `behaviour` and `scripts`; its control messages and exit collected. */
function started(behaviour: WorkerBehaviour, scripts: readonly PluginScript[] = []) {
	const control: FromWorker[] = [];
	let exit: Exit | undefined;
	const child = new WorkerProcess(
		{
			entry: ENTRY,
			execArgv: ["--conditions=source", "--experimental-strip-types", "--no-warnings"],
			onOutput: () => {},
		},
		{
			control: (message) => control.push(message),
			linkLost: () => {},
			linkClosed: () => {},
			exited: (value) => {
				exit = value;
			},
		},
	);
	child.send({
		kind: "start",
		address: Session({ id: "S1" }),
		start: behaviour,
		scripts,
		lock: `chord-test-main:${process.pid}:${Date.now()}:${Math.random()}`,
	});
	return { child, control, exited: () => exit };
}

describe("the worker's side", () => {
	it("sends started when the app connects, then ready with its load report and idle state", async () => {
		const { child, control } = started({});
		await until(() => control.some(({ kind }) => kind === "ready"));
		expect(control.map(({ kind }) => kind)).toEqual(["started", "ready"]);
		expect(control[1]).toMatchObject({ idle: true, report: { plugins: { added: [] }, failed: [] } });
		// Shut down, not killed: a SIGKILL would leave its lock's socket file on macOS and the BSDs.
		child.send({ kind: "shutdown" });
		await child.exited;
	});

	it("shuts down during its startup: aborts it, runs the closers registered so far in reverse order, exits 0", async () => {
		const dir = await mkdtemp(join(tmpdir(), "chord-main-"));
		const { child, control, exited } = started({ hang: true, log: join(dir, "log") });
		await until(() => control.some(({ kind }) => kind === "started"));
		child.send({ kind: "shutdown" });
		await until(() => exited() !== undefined);
		expect(exited()).toEqual({ code: 0, signal: null });
		expect(await readFile(join(dir, "log"), "utf8")).toBe("store\nhost\n");
		await rm(dir, { recursive: true, force: true });
	});

	it("shuts down on SIGTERM and on the parent's disconnect", async () => {
		// Both started at once: each start forks and loads a worker (ERNDL-1412: in series they took the most time).
		const term = started({});
		const gone = started({});
		await until(() => [term, gone].every(({ control }) => control.some(({ kind }) => kind === "ready")));
		process.kill(term.child.pid, "SIGTERM");
		gone.child.link.close();
		await until(() => term.exited() !== undefined && gone.exited() !== undefined);
		expect([term.exited(), gone.exited()]).toEqual([
			{ code: 0, signal: null },
			{ code: 0, signal: null },
		]);
	});

	// ERNDL-1296 (ERNDL-1196): the server decides what a rollout ships from what the worker says it runs.
	it("sends what it runs with ready and reloaded", async () => {
		const scripts = await scriptsOf();
		const { child, control } = started({}, scripts);
		await until(() => control.some(({ kind }) => kind === "ready"));
		expect(control.find(({ kind }) => kind === "ready")).toMatchObject({ runs: runsOf(scripts) });
		child.send({ kind: "reload", scripts: [] });
		await until(() => control.some(({ kind }) => kind === "reloaded"));
		expect(control.find(({ kind }) => kind === "reloaded")).toMatchObject({ runs: new Map() });
		child.send({ kind: "shutdown" });
		await child.exited;
	});

	it("a reload that threw answers reload_failed with what it ran before", async () => {
		const scripts = await scriptsOf();
		const { child, control } = started({ rejectReload: true }, scripts);
		await until(() => control.some(({ kind }) => kind === "ready"));
		child.send({ kind: "reload", scripts: [] });
		await until(() => control.some(({ kind }) => kind === "reload_failed"));
		expect(control.find(({ kind }) => kind === "reload_failed")).toMatchObject({
			error: { message: "reload rejected" },
			runs: runsOf(scripts),
		});
		child.send({ kind: "shutdown" });
		await child.exited;
	});

	// ERNDL-1296 round 1 (Astra 3): `ready` listed every shipped plugin as added, whatever loaded.
	it("ready lists no plugin when the app never called plugins.load", async () => {
		const { child, control } = started({ noLoad: true }, await scriptsOf({ broken: BROKEN }));
		await until(() => control.some(({ kind }) => kind === "ready"));
		expect(loadedIn(control)).toEqual({ added: [], failed: [], runs: [] });
		child.send({ kind: "shutdown" });
		await child.exited;
	});

	it("ready lists what loaded and what failed when the app goes on after a required plugin's PluginError", async () => {
		const required = (await scriptsOf({ broken: BROKEN })).map(({ plugin, built }) => ({
			plugin: { ...plugin, required: true },
			built,
		}));
		const { child, control } = started({ catchLoad: true }, required);
		await until(() => control.some(({ kind }) => kind === "ready"));
		expect(loadedIn(control)).toEqual({ added: ["notes"], failed: ["broken"], runs: ["notes"] });
		child.send({ kind: "shutdown" });
		await child.exited;
	});

	it("sends fatal with the redacted error and exits 1", async () => {
		const { control, exited } = started({ fatal: "no secret-key-42 here" });
		await until(() => exited() !== undefined);
		expect(control).toEqual([{ kind: "fatal", error: { message: "no [redacted] here" } }]);
		expect(exited()?.code).toBe(1);
	});
});
