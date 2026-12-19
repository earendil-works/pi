// The environments plugin on a session's worker (target §6, §7), its facet built as a worker builds it, its part given
// real references held as the session's worker (on a server with the things plugin, `kindServer`): it registers This
// device and its `MachineEnvs` entry, and gives one interface-wide part for `pi.environments.machine`. The part's `env`
// answers a Node environment in the location's folder on This device held with Work (a command runs there), the entry
// of another machine kind's for its things, and none for a machine whose published grant lacks Work, one whose
// reference lost Work since (the reference decides at the call), a machine not held (This device's old id after it was
// made again among them), or a kind with no entry on this worker; its prompt names the machine and folder of the
// request's own environment (a move between resolving it and rendering the prompt mixes nothing), says when no machine
// is available (also with none held, when the part gives only the prompt), keeps the line shown last while the
// conversation's machine still loads (a cold worker), and nothing for another part's environment. `MachineEnvs` keeps
// the first entry of a kind by plugin name and reports the second. Its starter (`MachineProcesses`) starts a program
// where an environment the part gave runs: on This device held with Work, through another kind's entry for its things,
// and refuses an environment the part did not give and one whose machine lost Work since; its fetcher
// (`MachineFetches`) sends a request from where such an environment runs, under the same rules. This device's modes on
// the worker: Node without a daemon (no `listFiles`, programs on Node), Node's files with the daemon's commands and
// `listFiles`, and wholly the daemon under `PI_ROAM_LOCAL_PI_ENV=1`, every folder on one connection, closed with the
// worker; with a daemon, programs start through it, and every mode's programs end with the worker. On Windows This
// device never runs on Node (a start without a daemon is refused, `local-mode.ts`), so the cases of the mode without
// one run elsewhere. A machine's commands run in its shell for commands, which the prompt names: its reference's
// (`shell`), else the one the server answers (`MachineProfiles.execution`, a stand-in here), asked at every
// environment while the reference has none, nothing named where the server answers none.

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type P4Principal,
	type PluginFacet,
	type ThingId,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { OneThing } from "@earendil-works/p4/v1/server";
import { ids, type KindServer, kindServer, type TestedPlugin, testPlugin, within } from "@earendil-works/p4/v1/testing";
import {
	type ConversationId,
	DaemonCommandsExecutionEnv,
	type ExecutionEnv,
	LocalExecutionEnv,
	NodeExecutionEnv,
	piEnvDaemons,
	RemoteExecutionEnv,
} from "@earendil-works/p4/v1/worker";
import {
	type HarnessLocation,
	type HarnessPart,
	InterfaceHarnessParts,
	type InterfaceHeld,
	type OpenHarness,
	SessionHarness,
	type SessionObjects,
	ThingHarnessParts,
} from "@earendil-works/p4/v1/worker/harness";
import { serveHarnessParts } from "../../../test/harness-parts.ts";
import { profilesServer } from "../../../test/profiles-server.ts";
import { talked } from "../../../test/program.ts";
import { BOX_ENVS, BOXES, type BoxEnv, boxEnvs, TestBox } from "../../../test/test-machine.ts";
import { BY, workerObjects } from "../../../test/things/kind-server.ts";
import { MachineV1, type TerminalProfile, ThisDevice } from "../contract.ts";
import { MachineEnvs, MachineFetches, MachineProcesses, type MachineProcessOptions } from "../contract.worker.ts";
import environmentsServer from "../server.ts";

/** The environments plugin's root. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The things plugin's worker facet: it serves the harness parts' registries, which the worker facet contributes to. */

/** The session. */
const S1 = ids.session("s1");

/** The session's worker. */
const WORKER: P4Principal = { kind: "worker", session: S1 };

/** A held machine as a test names it: its thing, its kind, and the grant as published (the reference's by default). */
type Holding = {
	readonly thing: ThingId;
	readonly Kind: typeof ThisDevice | typeof TestBox;
	readonly granted?: string[];
};

let n: KindServer<typeof ThisDevice>;
let s1: WorkspaceId;
let device: ThingId;
const workers: TestedPlugin<P4Principal>[] = [];

/**
 * What the server's `MachineProfiles` answers the worker, for every machine: `execution` answers `shell` (none by
 * default, as for a machine that can't list its shells), counted in `asked`.
 */
const served: { shell: TerminalProfile | null; asked: number } = { shell: null, asked: 0 };

/** The stand-in server the worker is linked to: `MachineProfiles` as `served` says. */
const PROFILES = profilesServer(() => {
	served.asked++;
	return served.shell;
});

beforeEach(async () => {
	served.shell = null;
	served.asked = 0;
	n = await kindServer({ name: "pi.environments", root: ROOT, server: environmentsServer }, ThisDevice, context, [
		BOXES,
	]);
	s1 = await n.workspace(S1);
	device = await oneThing();
});

afterEach(async () => {
	await Promise.all(workers.splice(0).map((worker) => worker.close(context)));
	await n.close();
});

/** This device's thing now, other than `except`. */
async function oneThing(except = ""): Promise<ThingId> {
	const one = await n.host.get(OneThing, { kind: ThisDevice.name }, context);
	const found = await until(one.thing, (thing) => thing !== "" && thing !== except, within("This device", context));
	one.release();
	return found;
}

/**
 * The environments plugin's worker facet on s1's worker, with `stubs` beside the harness plugin's registries and its
 * `SessionHarness` (`harness`: none open by default, as before it opens), linked to the stand-in server.
 */
async function worker(
	stubs: readonly PluginFacet<P4Principal>[] = [],
	harness: PluginFacet<P4Principal> = harnessAt(undefined),
): Promise<TestedPlugin<P4Principal>> {
	const built = await testPlugin(
		ROOT,
		{ kind: "worker", session: S1, stubs: [harness, ...stubs], server: [PROFILES] },
		context,
	);
	workers.push(built);
	return built;
}

/** The interface-wide part for `pi.environments.machine` the worker contributes. */
async function machinePartOf(built: TestedPlugin<P4Principal>) {
	const parts = await until(
		await built.host.registry(InterfaceHarnessParts, context),
		(table) => table.has(MachineV1.name),
		within("the machine part", context),
	);
	const entries = parts.get(MachineV1.name)!;
	assert.equal(entries.length, 1);
	return entries[0]!.value.part;
}

/**
 * Runs `fn` with s1's agent holding `holdings` in s1 (real references, as the session's worker): the machine part
 * given for them (a conversation's location is what Durable asks the part's `env` with).
 */
async function giving<T>(
	built: TestedPlugin<P4Principal>,
	holdings: readonly Holding[],
	fn: (part: HarnessPart, ctx: Ctx<P4Principal>, held: readonly InterfaceHeld<typeof MachineV1>[]) => Promise<T>,
): Promise<T> {
	const part = await machinePartOf(built);
	return n.host.root(
		async (ctx) => {
			const held: InterfaceHeld<typeof MachineV1>[] = [];
			for (const { thing, Kind, granted } of holdings) {
				const ref = await ctx.get(Kind.contract, { workspace: s1, thing });
				held.push({
					// Held as the machine interface: one of its things.
					thing: ids.thing(thing, MachineV1),
					workspace: s1,
					depth: 1,
					kind: Kind.name,
					implements: MachineV1.name,
					// The kind's real object, as the holding hands it to an interface part (typed as the interface).
					ref: ref as unknown as InterfaceHeld<typeof MachineV1>["ref"],
					granted: granted === undefined ? ref.granted : new Set(granted),
				});
			}
			// The registry keeps any interface's part; this one is the machine interface's.
			return fn(part(held as unknown as Parameters<typeof part>[0], await workerObjects(s1, ctx)), ctx, held);
		},
		context,
		{ principal: WORKER },
	);
}

/**
 * The prompt section of `part`, rendered for a request in `conversation` with `env`, the sections `shown` in effect.
 *
 */
function rendered(
	part: HarnessPart,
	conversation: number,
	env: ExecutionEnv | undefined,
	shown: Readonly<Record<string, string>> = {},
) {
	const [section, ...more] = part.prompt ?? [];
	assert.ok(section !== undefined && more.length === 0, "one section");
	assert.equal(section.key, "machine");
	// The section reads only the request's environment and the shown sections of Durable's prompt input.
	return section.render({ conversationId: conversation as ConversationId, env, shown } as never, context);
}

/**
 * The harness plugin's kinds' parts' registries and its `SessionHarness`: with `location`, an open harness whose every
 * conversation works there; none open without.
 */
function harnessAt(location: HarnessLocation | undefined): PluginFacet<P4Principal> {
	return {
		name: "pi.harness",
		facet: defineFacet((host, self) => {
			serveHarnessParts(host);
			host.serve(SessionHarness, { compose: (table) => table[0]?.value });
			// Only `location` is read: where a conversation works.
			if (location !== undefined)
				self.contribute(SessionHarness, { location: async () => location } as unknown as OpenHarness);
		}),
	};
}

/** At `folder` on `machine`. */
const at = (machine: ThingId, folder: string): HarnessLocation => ({ machine, folder: ids.folder(folder) });

/** A box held with Work, as a stand-in reference: its `shell`, and its `state` (live by default). */
function heldBox(shell: TerminalProfile | null, state: "loading" | "live" = "live") {
	return {
		thing: ids.thing("box", MachineV1),
		workspace: ids.workspace("s1"),
		depth: 0,
		kind: TestBox.name,
		implements: MachineV1.name,
		granted: new Set(["work"]),
		ref: {
			name: { value: "box" },
			shell: { value: shell },
			state: { value: { kind: state } },
			granted: new Set(["work"]),
		},
	};
}

/** PowerShell 7, a box's shell. */
const PWSH: TerminalProfile = { id: "C:\\pwsh.exe", name: "PowerShell", language: "pwsh" };

/** The prompt's line for a box at `/srv` whose commands run in PowerShell 7. */
const PWSH_LINE = "Tools run on box, in /srv. The bash tool runs commands in PowerShell: write them in PowerShell 7.";

/** Starts programs where `env` runs, through `built`'s starter. */
async function starting(built: TestedPlugin<P4Principal>, env: ExecutionEnv | undefined, ctx: Ctx<P4Principal>) {
	assert.ok(env !== undefined, "an environment to start in");
	const starter = (await built.host.registry(MachineProcesses, context)).value;
	return (options: MachineProcessOptions) => starter.start(env, options, ctx);
}

describe("the worker facet", () => {
	it("registers This device, its environment, and one part for the machine interface", async () => {
		const built = await worker();
		const kinds = (await built.host.registry(ThingHarnessParts, context)).value;
		assert.ok(kinds.has(ThisDevice.name), "This device registered on the worker");
		assert.equal(kinds.get(ThisDevice.name)!.value.part, undefined);
		const envs = (await built.host.registry(MachineEnvs, context)).value;
		assert.deepEqual([...envs.keys()], [ThisDevice.name]);
		assert.equal(typeof (await machinePartOf(built)), "function");
	});

	it("keeps the first environment of a kind by plugin name and reports the second", async () => {
		const duplicate: PluginFacet<P4Principal> = {
			name: "zz-duplicate",
			facet: defineFacet((_host, self) => {
				self.contribute(MachineEnvs, [
					{
						kind: ThisDevice.name,
						env: async () => ({}) as ExecutionEnv,
						process: () => Promise.reject(new Error("test: the duplicate starts nothing")),
						fetch: () => Promise.reject(new Error("test: the duplicate sends nothing")),
						uploads: () => Promise.reject(new Error("test: the duplicate has no uploads")),
					},
				]);
			}),
		};
		const built = await worker([duplicate]);
		await giving(built, [{ thing: device, Kind: ThisDevice }], async (part, ctx) => {
			const env = await part.env!(at(device, "/tmp"), ctx);
			assert.equal(env?.cwd, "/tmp");
		});
		assert.ok(JSON.stringify(built.errors).includes("zz-duplicate"), JSON.stringify(built.errors));
	});
});

describe("the environment", () => {
	it("is This device's environment in the folder on This device held with Work: a command runs there", async () => {
		const built = await worker();
		await giving(built, [{ thing: device, Kind: ThisDevice }], async (part, ctx) => {
			const env = await part.env!(at(device, "/tmp"), ctx);
			assert.equal(env?.cwd, "/tmp");
			const output: string[] = [];
			const ran = await env!.exec("pwd", { onOutput: (text) => output.push(text) }, ctx);
			assert.ok(ran.ok && ran.value.exitCode === 0);
			assert.equal(output.join("").trim(), await realpath("/tmp"));
		});
	});

	it("is another kind's entry for its things, none for a kind with no entry on this worker", async () => {
		const buildBox = await n.things.make(
			{ kind: TestBox.name, name: "build-box", workspace: n.pi, input: {}, by: BY },
			context,
		);
		const holdings = [
			{ thing: device, Kind: ThisDevice },
			{ thing: buildBox, Kind: TestBox },
		];
		await giving(await worker([BOX_ENVS]), holdings, async (part, ctx) => {
			const env = (await part.env!(at(buildBox, "/w"), ctx)) as unknown as BoxEnv;
			assert.deepEqual(env, { box: buildBox, cwd: "/w" });
		});
		await giving(await worker(), holdings, async (part, ctx) => {
			assert.equal(await part.env!(at(buildBox, "/w"), ctx), undefined);
		});
	});

	it("is none on a machine whose published grant lacks Work, or one not held", async () => {
		const built = await worker();
		await giving(built, [{ thing: device, Kind: ThisDevice, granted: [] }], async (part, ctx) => {
			assert.equal(await part.env!(at(device, "/tmp"), ctx), undefined);
			assert.equal(await part.env!(at(ids.thing("elsewhere"), "/tmp"), ctx), undefined);
		});
	});

	it("is not given while nothing is held: the part gives only the prompt, saying no machine is available", async () => {
		await giving(await worker(), [], async (part) => {
			assert.deepEqual(Object.keys(part), ["prompt"]);
			assert.equal(await rendered(part, 1, undefined), "No machine is available here: commands cannot run.");
		});
	});

	it("is none once the reference lost the device (hidden), though the published grant has Work: the reference decides", async () => {
		await giving(
			await worker(),
			[{ thing: device, Kind: ThisDevice, granted: ["work"] }],
			async (part, ctx, held) => {
				assert.equal((await part.env!(at(device, "/tmp"), ctx))?.cwd, "/tmp");
				// Hidden in the session: no longer available there (the agents' None row on it would do it too).
				await n.things.setSwitch({ workspace: s1, item: { kind: "thing", thing: device }, shown: false }, context);
				await until(held[0]!.ref.state, (state) => state.kind !== "live", within("Work taken back", ctx));
				assert.equal(await part.env!(at(device, "/tmp"), ctx), undefined, "no environment once Work is taken back");
			},
		);
	});

	it("hands the machine's shell to its environment and names it, read from its reference: the server not asked", async () => {
		const part = await machinePartOf(await worker([BOX_ENVS]));
		// The machine part reads no object of the session.
		const given = part([heldBox(PWSH)] as unknown as Parameters<typeof part>[0], {} as SessionObjects);
		const env = await given.env!(at(ids.thing("box"), "/srv"), context);
		assert.equal((env as unknown as BoxEnv).profile, PWSH.id);
		assert.equal(await rendered(given, 1, env), PWSH_LINE);
		assert.equal(served.asked, 0);
	});

	it("asks the server for the machine's shell at every environment while its reference has none", async () => {
		const part = await machinePartOf(await worker([BOX_ENVS]));
		const given = part([heldBox(null)] as unknown as Parameters<typeof part>[0], {} as SessionObjects);
		served.shell = PWSH;
		const env = await given.env!(at(ids.thing("box"), "/srv"), context);
		assert.equal((env as unknown as BoxEnv).profile, PWSH.id, "commands run in the shell the server answered");
		assert.equal(await rendered(given, 1, env), PWSH_LINE);
		await given.env!(at(ids.thing("box"), "/srv"), context);
		assert.equal(served.asked, 2, "asked again: the worker keeps nothing of an answer");
		// A machine that can't list its shells: its daemon's default, named nowhere.
		served.shell = null;
		const plain = await given.env!(at(ids.thing("box"), "/srv"), context);
		assert.equal((plain as unknown as BoxEnv).profile, undefined);
		assert.equal(await rendered(given, 1, plain), "Tools run on box, in /srv.");
	});

	// Astra, round 1 (`astra-grant.case.ts`): the current grant was never consulted at the call.
	it("checks the reference's current Work for every environment it gives", async () => {
		const part = await machinePartOf(await worker([BOX_ENVS]));
		let checks = 0;
		const work = new Set(["work"]);
		const allowed = {
			thing: ids.thing("box", MachineV1),
			workspace: ids.workspace("s1"),
			depth: 0,
			kind: TestBox.name,
			implements: MachineV1.name,
			granted: work,
			// A reference counting reads of its current grant.
			ref: {
				name: { value: "box" },
				shell: { value: null },
				state: { value: { kind: "live" } },
				get granted() {
					checks++;
					return work;
				},
			},
		};
		// The machine part reads no object of the session.
		const given = part([allowed] as unknown as Parameters<typeof part>[0], {} as SessionObjects);
		checks = 0;
		assert.equal((await given.env!(at(ids.thing("box"), "/allowed"), context))?.cwd, "/allowed");
		assert.ok(checks > 0, "the reference's current Work read at the call");
	});
});

describe("programs", () => {
	it("start where an environment the part gave runs on This device held with Work: in its folder, piped both ways", async () => {
		const built = await worker();
		await giving(built, [{ thing: device, Kind: ThisDevice }], async (part, ctx) => {
			const start = await starting(built, await part.env!(at(device, "/tmp"), ctx), ctx);
			assert.deepEqual(await talked(start), { output: `${await realpath("/tmp")}\nhi there\n`, code: 0 });
		});
	});

	it("start through another kind's entry for its things, in the location's folder", async () => {
		const buildBox = await n.things.make(
			{ kind: TestBox.name, name: "build-box", workspace: n.pi, input: {}, by: BY },
			context,
		);
		const starts: BoxEnv[] = [];
		const built = await worker([boxEnvs(starts)]);
		await giving(built, [{ thing: buildBox, Kind: TestBox }], async (part, ctx) => {
			const start = await starting(built, await part.env!(at(buildBox, "/srv"), ctx), ctx);
			assert.equal(await (await start({ argv: ["true"], onStdout: () => {} })).exited, 0);
		});
		assert.deepEqual(starts, [{ box: buildBox, cwd: "/srv" }]);
	});

	it("refuse an environment the part did not give", async () => {
		const built = await worker();
		await giving(built, [{ thing: device, Kind: ThisDevice }], async (_part, ctx) => {
			const start = await starting(built, new NodeExecutionEnv({ cwd: "/tmp" }), ctx);
			await assert.rejects(start({ argv: ["true"], onStdout: () => {} }), /only where a machine's environment runs/);
		});
	});

	it("refuse once the machine's reference lost Work (hidden), though the environment was given", async () => {
		const built = await worker();
		await giving(built, [{ thing: device, Kind: ThisDevice }], async (part, ctx, held) => {
			const start = await starting(built, await part.env!(at(device, "/tmp"), ctx), ctx);
			await n.things.setSwitch({ workspace: s1, item: { kind: "thing", thing: device }, shown: false }, context);
			await until(held[0]!.ref.state, (state) => state.kind !== "live", within("Work taken back", ctx));
			await assert.rejects(start({ argv: ["true"], onStdout: () => {} }), /no longer lets the agents work/);
		});
	});
});

/** Sends requests from where `env` runs, through `built`'s fetcher. */
async function fetching(built: TestedPlugin<P4Principal>, env: ExecutionEnv | undefined, ctx: Ctx<P4Principal>) {
	assert.ok(env !== undefined, "an environment to send from");
	return (await built.host.registry(MachineFetches, context)).value.fetch(env, ctx);
}

describe("requests", () => {
	let server: Server;
	let url: string;

	beforeEach(async () => {
		server = createServer((_request, response) => response.end("from here"));
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
	});

	afterEach(() => new Promise<void>((resolve) => server.close(() => resolve())));

	it("leave from This device held with Work, where an environment the part gave runs", async () => {
		const built = await worker();
		await giving(built, [{ thing: device, Kind: ThisDevice }], async (part, ctx) => {
			const send = await fetching(built, await part.env!(at(device, "/tmp"), ctx), ctx);
			assert.equal(await (await send(url)).text(), "from here");
		});
	});

	it("go through another kind's entry for its things", async () => {
		const buildBox = await n.things.make(
			{ kind: TestBox.name, name: "build-box", workspace: n.pi, input: {}, by: BY },
			context,
		);
		const built = await worker([boxEnvs()]);
		await giving(built, [{ thing: buildBox, Kind: TestBox }], async (part, ctx) => {
			const send = await fetching(built, await part.env!(at(buildBox, "/srv"), ctx), ctx);
			assert.equal(await (await send(url)).text(), "from here");
		});
	});

	it("are refused from an environment the part did not give", async () => {
		const built = await worker();
		await giving(built, [{ thing: device, Kind: ThisDevice }], async (_part, ctx) => {
			const send = await fetching(built, new NodeExecutionEnv({ cwd: "/tmp" }), ctx);
			await assert.rejects(send(url), /only from where a machine's environment runs/);
		});
	});

	it("are refused once the machine's reference lost Work (hidden), though the environment was given", async () => {
		const built = await worker();
		await giving(built, [{ thing: device, Kind: ThisDevice }], async (part, ctx, held) => {
			const send = await fetching(built, await part.env!(at(device, "/tmp"), ctx), ctx);
			assert.equal(await (await send(url)).text(), "from here");
			await n.things.setSwitch({ workspace: s1, item: { kind: "thing", thing: device }, shown: false }, context);
			await until(held[0]!.ref.state, (state) => state.kind !== "live", within("Work taken back", ctx));
			await assert.rejects(send(url), /no longer lets the agents work/, "a request after Work went is refused");
		});
	});
});

describe("where tools run", () => {
	it("names the machine and folder of the request's own environment, not the first held", async () => {
		const buildBox = await n.things.make(
			{ kind: TestBox.name, name: "build-box", workspace: n.pi, input: {}, by: BY },
			context,
		);
		const holdings = [
			{ thing: device, Kind: ThisDevice },
			{ thing: buildBox, Kind: TestBox },
		];
		await giving(await worker([BOX_ENVS]), holdings, async (part, ctx) => {
			const local = await part.env!(at(device, "/home/leo"), ctx);
			const remote = await part.env!(at(buildBox, "/srv"), ctx);
			assert.equal(await rendered(part, 1, local), "Tools run on This device, in /home/leo.");
			assert.equal(await rendered(part, 2, remote), "Tools run on build-box, in /srv.");
		});
	});

	// Astra, round 1 (`astra-prompt-move.case.ts`): a move between the request's environment and its prompt printed
	// another machine's name with the first folder.
	it("one request snapshot: a move between resolving the environment and rendering the prompt mixes nothing", async () => {
		const buildBox = await n.things.make(
			{ kind: TestBox.name, name: "build-box", workspace: n.pi, input: {}, by: BY },
			context,
		);
		const locations = new Map([[1, at(device, "/local-project")]]);
		const holdings = [
			{ thing: device, Kind: ThisDevice },
			{ thing: buildBox, Kind: TestBox },
		];
		await giving(await worker([BOX_ENVS]), holdings, async (part, ctx) => {
			const requestEnv = await part.env!(locations.get(1)!, ctx);
			locations.set(1, at(buildBox, "/remote-project"));
			assert.equal(await rendered(part, 1, requestEnv), "Tools run on This device, in /local-project.");
		});
	});

	it("keeps the line shown last while the conversation's machine still loads (a cold worker): no line dropped", async () => {
		const box = ids.thing("box", MachineV1);
		const part = await machinePartOf(await worker([BOX_ENVS], harnessAt(at(box, "/srv"))));
		const held = (state: "loading" | "live") => heldBox(null, state);
		const shown = { machine: "<machine>\nTools run on box, in /srv.\n</machine>" };
		// The machine part reads no object of the session.
		const loading = part([held("loading")] as unknown as Parameters<typeof part>[0], {} as SessionObjects);
		assert.equal(await loading.env!(at(box, "/srv"), context), undefined, "no environment while it loads");
		assert.equal(await rendered(loading, 1, undefined, shown), "Tools run on box, in /srv.");
		assert.equal(await rendered(loading, 1, undefined), "No machine is available here: commands cannot run.");
		// Live, and none given (another location): no machine, whatever was shown.
		const live = part([held("live")] as unknown as Parameters<typeof part>[0], {} as SessionObjects);
		assert.equal(await rendered(live, 1, undefined, shown), "No machine is available here: commands cannot run.");
	});

	it("says no machine is available without an environment, and nothing for another part's environment", async () => {
		await giving(await worker(), [{ thing: device, Kind: ThisDevice }], async (part) => {
			assert.equal(await rendered(part, 1, undefined), "No machine is available here: commands cannot run.");
			assert.equal(await rendered(part, 1, { cwd: "/x" } as ExecutionEnv), undefined);
		});
	});
});

describe("This device's modes on the worker", () => {
	/** Whether this machine runs Windows, where This device never runs on Node (the file's head). */
	const WINDOWS = process.platform === "win32";

	/** The parent process of a shell `env` runs a command in: this process (Node), or the worker's daemon. */
	async function parentOf(env: ExecutionEnv, ctx: Ctx<P4Principal>): Promise<number> {
		const output: string[] = [];
		const ran = await env.exec("echo $PPID", { onOutput: (text) => output.push(text) }, ctx);
		assert.ok(ran.ok && ran.value.exitCode === 0);
		return Number(output.join("").trim());
	}

	/** The parent process of a program started where `env` runs: this process (Node), or the worker's daemon. */
	async function programParent(built: TestedPlugin<P4Principal>, env: ExecutionEnv, ctx: Ctx<P4Principal>) {
		const start = await starting(built, env, ctx);
		let output = "";
		const program = await start({
			argv: ["sh", "-c", "echo $PPID"],
			onStdout: (bytes) => {
				output += new TextDecoder().decode(bytes);
			},
		});
		assert.equal(await program.exited, 0);
		return Number(output.trim());
	}

	/** A program started where `env` runs that runs until it is killed. */
	async function lasting(built: TestedPlugin<P4Principal>, env: ExecutionEnv, ctx: Ctx<P4Principal>) {
		return (await starting(built, env, ctx))({ argv: ["sleep", "1000"], onStdout: () => {} });
	}

	/** The variables a case sets, put back after it. */
	const variables = {
		PI_ROAM_LOCAL_PI_ENV: process.env.PI_ROAM_LOCAL_PI_ENV,
		PI_ROAM_PI_ENV_DAEMONS: process.env.PI_ROAM_PI_ENV_DAEMONS,
	};
	let empty: string | undefined;

	afterEach(async () => {
		for (const [name, value] of Object.entries(variables)) {
			if (value === undefined) delete process.env[name];
			else process.env[name] = value;
		}
		if (empty !== undefined) await rm(empty, { recursive: true, force: true });
		empty = undefined;
	});

	it(
		"is Node without a daemon (PI_ROAM_PI_ENV_DAEMONS on a directory without one): no listFiles, programs on Node",
		{ skip: WINDOWS },
		async () => {
			empty = await realpath(await mkdtemp(join(tmpdir(), "p4-no-daemons-")));
			process.env.PI_ROAM_PI_ENV_DAEMONS = empty;
			delete process.env.PI_ROAM_LOCAL_PI_ENV;
			const built = await worker();
			await giving(built, [{ thing: device, Kind: ThisDevice }], async (part, ctx) => {
				const env = await part.env!(at(device, "/tmp"), ctx);
				assert.equal(env?.listFiles, undefined, "no listFiles on the worker without a daemon");
				assert.ok(env instanceof NodeExecutionEnv && !(env instanceof LocalExecutionEnv), "Node on the worker");
				assert.equal(await parentOf(env, ctx), process.pid);
				assert.equal(await programParent(built, env, ctx), process.pid, "a program starts on Node");
			});
		},
	);

	it("ends the programs started on Node with the worker", { skip: WINDOWS }, async () => {
		empty = await realpath(await mkdtemp(join(tmpdir(), "p4-no-daemons-")));
		process.env.PI_ROAM_PI_ENV_DAEMONS = empty;
		delete process.env.PI_ROAM_LOCAL_PI_ENV;
		const built = await worker();
		const program = await giving(built, [{ thing: device, Kind: ThisDevice }], async (part, ctx) =>
			lasting(built, (await part.env!(at(device, "/tmp"), ctx))!, ctx),
		);
		workers.splice(workers.indexOf(built), 1);
		await built.close(context);
		await assert.rejects(program.exited, /lost with its machine.s programs/);
	});

	it("is Node with the daemon's listFiles without the flag: commands and programs run through the daemon", async () => {
		assert.ok(piEnvDaemons().local !== undefined, "no pi-env daemon: run `npm run build:daemon` in packages/env");
		delete process.env.PI_ROAM_LOCAL_PI_ENV;
		const built = await worker();
		await giving(built, [{ thing: device, Kind: ThisDevice }], async (part, ctx) => {
			const env = await part.env!(at(device, "/tmp"), ctx);
			assert.ok(env instanceof DaemonCommandsExecutionEnv, "Node's files with the daemon's commands on the worker");
			assert.notEqual(await parentOf(env, ctx), process.pid, "a command runs under the daemon");
			assert.ok((await env.listFiles!("/tmp", { maxEntries: 1 }, ctx)).ok, "listed through the daemon");
			assert.notEqual(await programParent(built, env, ctx), process.pid, "a program starts through the daemon");
		});
	});

	it("is wholly the daemon under PI_ROAM_LOCAL_PI_ENV=1, in the folder, programs too; its connection and programs end with the worker", async () => {
		assert.ok(piEnvDaemons().local !== undefined, "no pi-env daemon: run `npm run build:daemon` in packages/env");
		process.env.PI_ROAM_LOCAL_PI_ENV = "1";
		const built = await worker();
		const { env, program } = await giving(built, [{ thing: device, Kind: ThisDevice }], async (part, ctx) => {
			const given = await part.env!(at(device, "/tmp"), ctx);
			assert.ok(given instanceof RemoteExecutionEnv, "the remote path");
			assert.equal(given.cwd, "/tmp");
			assert.notEqual(await parentOf(given, ctx), process.pid, "a command runs under the daemon");
			assert.deepEqual(await talked(await starting(built, given, ctx)), {
				output: `${await realpath("/tmp")}\nhi there\n`,
				code: 0,
			});
			return { env: given, program: await lasting(built, given, ctx) };
		});
		workers.splice(workers.indexOf(built), 1);
		await built.close(context);
		await assert.rejects(program.exited, "the program ended with the daemon connection");
		const ran = await env.exec("true", {}, context).then(
			(result) => result.ok,
			() => false,
		);
		assert.equal(ran, false, "the worker's daemon connection is closed");
	});

	it("serves every folder from one daemon connection under PI_ROAM_LOCAL_PI_ENV=1", async () => {
		assert.ok(piEnvDaemons().local !== undefined, "no pi-env daemon: run `npm run build:daemon` in packages/env");
		process.env.PI_ROAM_LOCAL_PI_ENV = "1";
		const built = await worker();
		await giving(built, [{ thing: device, Kind: ThisDevice }], async (part, ctx) => {
			const first = await part.env!(at(device, "/tmp"), ctx);
			const second = await part.env!(at(device, "/"), ctx);
			assert.ok(first !== undefined && second !== undefined && first !== second);
			assert.equal(await parentOf(first, ctx), await parentOf(second, ctx), "one daemon for both folders");
		});
	});
});
