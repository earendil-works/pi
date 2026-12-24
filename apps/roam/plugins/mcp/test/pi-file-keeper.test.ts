// The keeper of this Pi's mcp.json (`pi-file.ts`) on a test host with the mcp, secrets and environments plugins,
// against fake MCP servers, its file's states published by the test (a config reader's stand-in: `ServerRuntime.config`
// for `mcp.json`, every other file absent): a kept HTTP server connects after its first make; on a fresh Pi a stdio
// entry waits for This device while an HTTP one applies, and applies once This device is made, with no edit of the
// file; an address changed and changed back (A → B → A) whose B write meets the newer state at its commit is refused
// there, the sign-in at A kept; a change of a server whose stored data is missing is reported not applied.

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type FolderPath,
	type FollowObserver,
	type JsonValue,
	type PiRoamPrincipal,
	type PluginFacet,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type ConfigReport, type ConfigState, ServerRuntime, thingIdFor } from "@earendil-works/pi-roam/v1/server";
import {
	builtInPlugin,
	type KindServer,
	kindServer,
	pluginFacet,
	serveConfigFiles,
	standInConfig,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { eventually } from "../../../test/until.ts";
import { McpServerKind, type McpStatus } from "../contract.ts";
import { McpFile } from "../own.server.ts";
import { mcpPlugin } from "../plugin.ts";
import mcpServer from "../server.ts";
import { McpStore } from "../store.ts";
import { type HttpMcp, httpMcp } from "./http-server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The fake server as a program. */
const PROGRAM = fileURLToPath(new URL("./stdio-server.ts", import.meta.url));

/** The file's states as the test publishes them, its keeper's reports, and how a case steers the fence. */
const FILE = {
	state: undefined as ConfigState<unknown, unknown> | undefined,
	observers: new Set<FollowObserver<unknown>>(),
	reports: [] as ConfigReport[],
	/** Asked at each fence check of the file (`current`) before it answers: a case's hook. */
	onCurrent: undefined as ((generation: number) => void) | undefined,
};

/** Publishes the file's next state: this Pi's layer with `servers` as its `mcpServers`, the admin's absent. */
function publish(servers: Readonly<Record<string, JsonValue>>): number {
	const generation = (FILE.state?.generation ?? 0) + 1;
	FILE.state = {
		name: McpFile.name,
		generation,
		layers: { admin: { kind: "absent" }, pi: { kind: "read", value: { mcpServers: servers }, sources: [] } },
		problems: [],
	};
	// A state is JSON: what the reader gives every follower.
	for (const observer of FILE.observers)
		observer.advance(
			{ kind: "value", value: FILE.state, ops: [["r", FILE.state as unknown as JsonValue]], retired: false },
			context,
		);
	return generation;
}

/** The keeper's last report of generation `generation`, once its `name` record passes `done`. */
function reported(generation: number, name: string, done: (status: string | undefined) => boolean) {
	return eventually(
		() => FILE.reports.findLast((report) => report.generation === generation),
		(report) => report !== undefined && done(report.entries.find(({ at }) => at === `/mcpServers/${name}`)?.status),
	);
}

let k: KindServer<typeof McpServerKind> | undefined;
let dir: string;
let home: FolderPath;
let http: HttpMcp;

beforeEach(async () => {
	dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-mcp-keeper-")));
	home = dir as FolderPath;
	FILE.state = undefined;
	FILE.observers.clear();
	FILE.reports.length = 0;
	FILE.onCurrent = undefined;
	publish({});
	http = await httpMcp();
});

afterEach(async () => {
	try {
		await k?.close();
	} finally {
		k = undefined;
		await http.close();
		await rm(dir, { recursive: true, force: true });
	}
});

/** The base's runtime: the machine, folders, and the config reader with this case's `mcp.json` (see `FILE`). */
function runtime(): PluginFacet<PiRoamPrincipal> {
	const base = standInConfig();
	const config = {
		...base,
		attach: (file: { readonly name: string }) =>
			file.name !== McpFile.name
				? base.attach(file as never)
				: async (observer: FollowObserver<unknown>) => {
						FILE.observers.add(observer);
						return { value: FILE.state, detach: () => void FILE.observers.delete(observer) };
					},
		current: (name: string, generation: number) => {
			if (name !== McpFile.name) return base.current(name, generation);
			FILE.onCurrent?.(generation);
			return generation === FILE.state!.generation;
		},
		report: (name: string, report: ConfigReport) => {
			if (name !== McpFile.name) return base.report(name, report);
			if (report.generation !== FILE.state!.generation) return false;
			FILE.reports.push(report);
			return true;
		},
	};
	return {
		name: "pi.server",
		facet: defineFacet((host) => {
			serveConfigFiles(host);
			host.serve(ServerRuntime, {
				compose: () =>
					({
						machine: { user: "ann", hostname: "test" },
						config,
						dataDir: dir,
						stateDir: dir,
						home,
						// Read when used: This device's connection holds its thing through this host's root.
						get host() {
							return k?.host;
						},
					}) as unknown as ServerRuntime,
			});
		}),
	};
}

/** The environments plugin's server facet as a host loads it. */
const environments = () => pluginFacet(builtInPlugin("environments"), "server", context);

/**
 * Starts the test host; with `fresh`, the environments plugin loaded without its code (a fresh Pi whose This device
 * isn't made yet: no kind registered, nothing seeded) until a reload gives it.
 */
async function start(fresh = false): Promise<KindServer<typeof McpServerKind>> {
	const real = await environments();
	k = await kindServer({ name: mcpPlugin.name, root: ROOT, server: mcpServer }, McpServerKind, context, [
		runtime(),
		await pluginFacet(builtInPlugin("secrets"), "server", context),
		fresh ? { name: real.name, facet: defineFacet(() => {}) } : real,
	]);
	return k;
}

/** The kept server of `name`. */
const idOf = (name: string) => thingIdFor(k!.pi, McpServerKind, name);

describe("this Pi's mcp.json, kept", () => {
	it("connects a kept HTTP server after its first make", async () => {
		const k = await start();
		const g = publish({ web: { url: http.url } });
		await reported(g, "web", (status) => status === "applied");
		const ann = await k.person("Ann");
		const status = await k.holding(ann, k.pi, idOf("web"), async (ref, ctx) =>
			until(withTicks(ref, "read")!.status, (now: McpStatus) => now.kind === "connected", within("connected", ctx)),
		);
		assert.equal(status.kind, "connected");
		assert.ok(http.connects() > 0, "the server was reached");
	});

	it("A → B → A: B's write meeting the newer state at its commit is refused, the sign-in at A kept", async () => {
		const k = await start();
		const A = `${http.url}?a`;
		const B = `${http.url}?b`;
		const g1 = publish({ web: { url: A } });
		await reported(g1, "web", (status) => status === "applied");
		const thing = idOf("web");
		const store = await k.host.get(McpStore, {}, context);
		assert.equal(await store.setToken({ server: thing as never, token: "t1", url: A, clientId: "" }, context), true);
		let g3: number | undefined;
		let checks = 0;
		// The second fence check of B's generation is `McpStore.setTransport`'s, at its commit (the first is the pass's
		// guard before it publishes): the file goes back to A right then.
		FILE.onCurrent = (generation) => {
			if (generation !== g2 || ++checks !== 2) return;
			FILE.onCurrent = undefined;
			g3 = publish({ web: { url: A } });
		};
		const g2 = publish({ web: { url: B } });
		await eventually(
			() => g3,
			(now) => now !== undefined,
		);
		await reported(g3!, "web", (status) => status === "applied");
		const stored = await store.servers.get(thing as never, context);
		assert.deepEqual([stored?.transport, stored?.token], [{ kind: "http", url: A }, "t1"], "B never written");
		assert.equal(
			FILE.reports.some((report) => report.generation === g2),
			false,
			"B's pass reports nothing",
		);
	});

	it("reports a change of a server whose stored data is missing as not applied", async () => {
		const k = await start();
		const g1 = publish({ web: { url: `${http.url}?a` } });
		await reported(g1, "web", (status) => status === "applied");
		await (await k.host.get(McpStore, {}, context)).clear({ server: idOf("web") as never }, context);
		const g2 = publish({ web: { url: `${http.url}?b` } });
		const report = await reported(g2, "web", (status) => status !== undefined);
		assert.equal(
			report!.entries.find(({ at }) => at === "/mcpServers/web")?.status,
			"not-applied",
			"a missing document is no success",
		);
		assert.equal(
			await (await k.host.get(McpStore, {}, context)).servers.get(idOf("web") as never, context),
			undefined,
		);
	});

	it("on a fresh Pi a stdio entry waits for This device while an HTTP one applies; This device made, it applies", async () => {
		const k = await start(true);
		const g = publish({
			web: { url: http.url },
			tool: { command: process.execPath, args: [PROGRAM], cwd: home },
		});
		const waiting = await reported(g, "tool", (status) => status === "waiting");
		assert.equal(waiting!.entries.find(({ at }) => at === "/mcpServers/web")?.status, "applied");
		assert.match(waiting!.entries.find(({ at }) => at === "/mcpServers/tool")!.text, /This device isn't set up yet/);
		// The environments plugin's code arrives: This device is made, a wake of the keeper with no edit of the file.
		const real = await environments();
		await k.world.reload(real.name, context, real.facet);
		await reported(g, "tool", (status) => status === "applied");
		const stored = await (await k.host.get(McpStore, {}, context)).servers.get(idOf("tool") as never, context);
		assert.equal(stored?.transport?.kind, "stdio");
	});
});
