// The file servers' report from a session's worker (`file-report.ts`). On a stand-in server (plugin tier): the worker
// reports once the server answers that its report is missing, and again each time the server says so, whatever else
// changed. From a real session's worker (`testHarness`) on Pi Roam's real server on a copy of the built-in plugins
// (`kindE2E`): the server shows the worker's status once it runs (`known` once it knew its locations) and `null` once
// it stopped; after a reload of the plugin on the server (a real edit and apply), which restarts the board and loses the
// report, the status shows again.

import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	allow,
	arr,
	bool,
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	method,
	obj,
	type PiRoamPrincipal,
	plugin,
	type Reference,
	Server,
	until,
} from "@earendil-works/pi-roam/v1";
import {
	ids,
	TEST_MODEL_PROVIDER,
	type TestedPlugin,
	type TestHarness,
	testHarness,
	testPlugin,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { MachineProcesses } from "@earendil-works/pi-roam/v1/worker/environments";
import { HeldThings, SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { type KindE2E, kindE2E, restarted } from "../../../test/things/kind-e2e.ts";
import { eventually } from "../../../test/until.ts";
import { FileStatus, McpFileReport, McpFileStatus } from "../file-status.ts";

/** The test's plugin on the stand-in server. */
const standInPlugin = plugin("mcp-test");

/** Where the stand-in keeps what the test sets (`missing`) and what the worker reported. */
const Board = standInPlugin.local("board", {
	version: 1,
	params: {},
	members: {
		missing: bool(),
		setMissing: method(bool()),
		report: method(FileStatus),
		reports: method(obj({}), arr(FileStatus)),
	},
});

/** The test's switch on the stand-in server: `missing` set, the reports read. */
const Switch = standInPlugin.remote("switch", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	methods: { setMissing: method(bool()), reports: method(obj({}), arr(FileStatus)) },
});

/** A stand-in server: `McpFileReport` for the session's worker, its `missing` set through `Switch`, its reports kept. */
const standIn = defineFacet((host) => {
	host.serve(Board, (_params, self) => {
		const missing = self.writable(true);
		const reports: FileStatus[] = [];
		return {
			missing: self.derive([missing], ([value]) => value),
			setMissing: async (value) => {
				missing.set(value);
				return null;
			},
			report: async (status) => {
				reports.push(status);
				return null;
			},
			reports: async () => [...reports],
		};
	});
	host.serve(Switch, (_params, _principal, self) => {
		const board = self.get(Board, {});
		return {
			setMissing: (value, ctx) => board.setMissing(value, ctx),
			reports: (args, ctx) => board.reports(args, ctx),
		};
	});
	host.serve(
		McpFileReport,
		(_params, _principal, _admitted, self) => {
			const board = self.get(Board, {});
			return { missing: board.missing, report: ({ status }, ctx) => board.report(status, ctx) };
		},
		{ admit: () => constant(allow({})) },
	);
});

/** The registries the worker facet reads, as before a harness opens: none open, nothing held, no machine. */
const harnessStubs = defineFacet((host) => {
	host.serve(SessionHarness, { compose: (table) => table[0]?.value });
	host.serve(HeldThings, { compose: (table) => table[0]?.value });
	host.serve(MachineProcesses, { compose: (table) => table[0]?.value });
});

/** The mcp plugin's folder. */
const MCP = fileURLToPath(new URL("../", import.meta.url));

/** The reports the stand-in received so far. */
function reports(t: TestedPlugin<PiRoamPrincipal>): Promise<readonly FileStatus[]> {
	return t.root(async (ctx) => (await ctx.get(Switch, {})).reports({}, ctx), context);
}

/** Sets the stand-in's `missing`. */
function setMissing(t: TestedPlugin<PiRoamPrincipal>, value: boolean): Promise<unknown> {
	return t.root(async (ctx) => (await ctx.get(Switch, {})).setMissing(value, ctx), context);
}

describe("the worker's report (stand-in server)", () => {
	let t: TestedPlugin<PiRoamPrincipal>;

	beforeEach(async () => {
		t = await testPlugin(
			MCP,
			{
				kind: "worker",
				session: ids.session("s1"),
				server: [{ name: "mcp-test", facet: standIn }],
				stubs: [{ name: "mcp-test-harness", facet: harnessStubs }],
			},
			context,
		);
	});

	afterEach(() => t.close(context));

	it("reports once the server says its report is missing, and again each time it says so", async () => {
		const first = await eventually(
			() => reports(t),
			(now) => now.at(-1)?.kind === "known",
		);
		await setMissing(t, false);
		await setMissing(t, true);
		const again = await eventually(
			() => reports(t),
			(now) => now.length > first.length,
		);
		assert.deepEqual(again.at(-1), { kind: "known", thing: null, places: [] });
	});
});

/**
 * Measured alone: 10 s and 23 s (a copy of the plugins, a server, a worker; the second an apply's build too); its setup
 * alone took over 120 s beside other suites.
 */
const BUILDS = { timeout: 600_000 };

let e: KindE2E;
let h: TestHarness;

/** The session's status as the server shows it, held as the server. */
function status(): Promise<Reference<typeof McpFileStatus>> {
	return e.t.host.get(McpFileStatus, { session: h.session }, context);
}

/** Waits until `ref` shows a known status. */
function known(ref: Reference<typeof McpFileStatus>): Promise<unknown> {
	return until(ref.status, (now) => now?.kind === "known", within("a known status", context));
}

describe("the report from a real worker", () => {
	beforeEach(async () => {
		e = await kindE2E(["mcp"], context, [TEST_MODEL_PROVIDER]);
		h = await testHarness(e.t, { plugins: [join(e.root, "mcp")] }, context);
	}, BUILDS);

	afterEach(async () => {
		try {
			await h?.close(context);
		} finally {
			await e?.close();
		}
	}, BUILDS);

	it("shows the running worker's status, and null once it stopped", BUILDS, async () => {
		const ref = await status();
		await known(ref);
		await h.close(context);
		await until(ref.status, (now) => now === null, within("no status", context));
	});

	it("reports again after a reload of the plugin on the server lost the report", BUILDS, async () => {
		const ref = await status();
		await known(ref);
		// Every status the holder is told from here: the restarted board's `null`, then the worker's report again.
		const told: string[] = [];
		const watch = await ref.status.watch(context);
		watch.start(async (call) => {
			if (call.kind === "value") told.push(call.value === null ? "null" : call.value.kind);
		});
		try {
			const applied = await e.reload("mcp");
			assert.equal(restarted(applied, "pi.mcp.file-board").restarted, 1, "the board restarted");
			await eventually(
				() => told.slice(told.indexOf("null") + 1),
				(after) => told.includes("null") && after.at(-1) === "known",
			);
			assert.equal(ref.state.value.kind, "live");
		} finally {
			await watch.stop();
		}
	});
});
