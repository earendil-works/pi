// The environments and sessions tests' second machine kind: `test.box`, implementing `pi.environments.machine` from
// a plugin of its own, made by people, with an Edit tick of its own (giving its `label`, no member of the interface),
// as an SSH host would; its server facet (`BOXES`), a worker facet contributing a stand-in environment and programs for
// it to `MachineEnvs` (`BOX_ENVS`; `boxEnvs` records the programs' starts), what the machine part hands on unchanged,
// and a server facet with a counted, steered stand-in connector (`connectedBoxes`, `BoxConnects`, its hosts' requests
// recorded), as a machine kind with connections has, for the keeper's tests and those of requests sent from a machine.

import {
	constant,
	contribute,
	defineFacet,
	editor,
	obj,
	type P4Principal,
	type PluginFacet,
	plugin,
	str,
	type Writable,
} from "@earendil-works/p4/v1";
import {
	type MachineFetch,
	type MachineId,
	MachineV1,
	MachineV2,
	plainFetch,
} from "@earendil-works/p4/v1/environments";
import { thingServer } from "@earendil-works/p4/v1/server";
import {
	type MachineConnection,
	type MachineConnector,
	type MachineHost,
	MachineHosts,
	type MachineTerminalProfiles,
	machineGone,
	machineShell,
	machineStatus,
} from "@earendil-works/p4/v1/server/environments";
import { ids } from "@earendil-works/p4/v1/testing";
import type { ExecutionEnv } from "@earendil-works/p4/v1/worker";
import { MachineEnvs } from "@earendil-works/p4/v1/worker/environments";

const testNames = plugin("test");

const label = (key: string) => ({ namespace: "test", key, params: [] });

/** A box: a machine kind of another plugin, with its own Edit tick (Editor), made by people. */
const TestBoxV1 = testNames.thing("box", {
	implements: MachineV1,
	version: 1,
	make: { atLeast: editor, for: "people" },
	state: { label: str() },
	ticks: { edit: { label: label("edit"), for: "people", gives: ["label"], atLeast: editor } },
	input: obj({}),
});

/** A box, version 2: implements the machine interface's version 2 (`shell`). */
export const TestBox = TestBoxV1.evolve((e) => e, { implements: MachineV2 });

/**
 * The box plugin's server facet: a box is ready, its label constant; reached, its host places every folder as asked
 * (`boxHost`), so a location on a box can be written.
 */
export const BOXES: PluginFacet<P4Principal> = {
	name: "test-boxes",
	facet: defineFacet((host) => {
		thingServer(host, TestBox, {
			// No shell chosen: the environments plugin's choices may not be served beside this facet.
			implement: () => ({
				status: constant("ready" as const),
				shell: constant(null),
				label: () => constant("a box"),
			}),
		});
		contribute(host, testNames.id("box-hosts"), (self) => {
			self.contribute(
				MachineHosts,
				self.writable<MachineConnector>({
					kind: TestBox.name,
					connect: async (machine) => ({ host: boxHost(machine), close: () => {} }),
				}),
			);
		});
	}),
};

/**
 * A box's host: a stand-in environment naming the box, which places a folder as it is asked (every full path is one of
 * its folders, spelled as asked: `canonicalPath` and `fileInfo`, what `placedFolder` reads); no other member of
 * `ExecutionEnv` is called. Its requests go through `fetch` (by default the plain fetch: a box is on this machine).
 */
function boxHost(
	machine: MachineId,
	fetch: MachineFetch = plainFetch,
	profiles?: MachineTerminalProfiles,
): MachineHost {
	const env = {
		box: machine,
		canonicalPath: async (path: string) => ({ ok: true, value: path }),
		fileInfo: async () => ({ ok: true, value: { kind: "directory" } }),
		createDir: async () => ({ ok: true, value: undefined }),
	};
	return {
		env: env as unknown as ExecutionEnv,
		home: BOX_HOME,
		hidden: [],
		platform: "posix",
		uploads: BOX_UPLOADS,
		fetch,
		...(profiles === undefined ? {} : { profiles }),
	};
}

/** What a box's environment is in these tests: a stand-in naming where it was asked for. */
export type BoxEnv = { readonly box: string; readonly cwd: string; readonly profile?: string };

/** A box's program: a stand-in that ran and ended at once. */
const BOX_PROCESS = { write: () => {}, closeStdin: () => {}, close: () => {}, exited: Promise.resolve(0) };

/**
 * The box plugin's worker facet: the box kind's environment, a stand-in naming the thing and the folder, and its
 * programs, each start recorded in `starts` (where it was asked to run).
 */
export function boxEnvs(starts: BoxEnv[] = []): PluginFacet<P4Principal> {
	return {
		name: "test-boxes",
		facet: defineFacet((_host, self) => {
			self.contribute(MachineEnvs, [
				{
					kind: TestBox.name,
					// A stand-in: the machine part only hands it on, so no member of `ExecutionEnv` is ever called.
					env: async (thing, _workspace, { folder }, profile) =>
						({
							box: thing,
							cwd: folder,
							...(profile === undefined ? {} : { profile }),
						}) as BoxEnv as unknown as ExecutionEnv,
					process: async (thing, _workspace, { folder }) => {
						starts.push({ box: thing, cwd: folder });
						return BOX_PROCESS;
					},
					// A box is on this machine: its requests are the plain fetch's.
					fetch: (_thing, _workspace, input, init) => plainFetch(input, init),
					uploads: async () => BOX_UPLOADS,
				},
			]);
		}),
	};
}

/** The box plugin's worker facet, its starts not looked at. */
export const BOX_ENVS = boxEnvs();

/** Every box's home folder (`MachineHost.home`). */
export const BOX_HOME = ids.folder("/home/box");

/** Every box's uploads folder (`MachineHost.uploads`). */
export const BOX_UPLOADS = "/home/box/uploads";

/** One connection a box's connector made: its machine, its host, and how often the keeper closed it. */
export type BoxConnection = { readonly machine: string; readonly host: MachineHost; closes: number };

/**
 * The box kind's stand-in connector, counted and steered: every connect is recorded (`made`, with how often each was
 * closed), a gate (`hold`) keeps connects waiting until released, `failing` makes them reject, `throwing` makes the
 * connector throw before it answers a promise and `atConnect` runs code in it before then. The connector
 * `connectedBoxes` contributes is `contributed`'s value, which a test replaces.
 */
export class BoxConnects {
	/** Every connection made, in order. */
	readonly made: BoxConnection[] = [];
	/** Every request a box's host sent (its fetch: the plain fetch, a box is on this machine), as `<method> <path>`. */
	readonly fetched: string[] = [];
	/** How many connects were asked for. */
	connects = 0;
	/** Whether connects reject now. */
	failing = false;
	/** Whether the connector throws at once now, as one whose `connect` is no async function may. */
	throwing = false;
	/** Plugin code the connector runs at once in its next connect, before it answers a promise (then forgotten). */
	atConnect: (() => void) | undefined;
	/** The shells a box's host lists (`MachineHost.profiles`), for the connections made while it is set: none without. */
	profiles: MachineTerminalProfiles | undefined;
	/** The connector the box plugin contributes, while it is loaded. */
	contributed: Writable<MachineConnector> | undefined;
	#gate: PromiseWithResolvers<void> | undefined;

	/** Keeps the next connects waiting until the returned release is called. */
	hold(): () => void {
		const gate = Promise.withResolvers<void>();
		this.#gate = gate;
		return () => {
			if (this.#gate === gate) this.#gate = undefined;
			gate.resolve();
		};
	}

	/** A connector for the box kind over this record: a new object per call, as a reloaded plugin contributes one. */
	connector(): MachineConnector {
		return {
			kind: TestBox.name,
			connect: (machine) => {
				this.connects++;
				const atConnect = this.atConnect;
				this.atConnect = undefined;
				atConnect?.();
				if (this.throwing) throw new Error("test: the box's connector is not configured");
				return this.#connect(machine);
			},
		};
	}

	async #connect(machine: MachineId): Promise<MachineConnection> {
		const failing = this.failing;
		await this.#gate?.promise;
		if (failing) throw new Error("test: the box can't be reached");
		const host = boxHost(
			machine,
			(input, init) => {
				const url = new URL(input instanceof Request ? input.url : input);
				this.fetched.push(`${init?.method ?? "GET"} ${url.pathname}`);
				return plainFetch(input, init);
			},
			this.profiles,
		);
		const connection: BoxConnection = { machine, host, closes: 0 };
		this.made.push(connection);
		return {
			host,
			close: () => {
				connection.closes++;
			},
		};
	}
}

/**
 * The box plugin's server facet with a connector (`boxes`'s, as `boxes.contributed`): a box's status is the keeper's,
 * its `deleted` calls `machineGone`.
 */
export function connectedBoxes(boxes: BoxConnects): PluginFacet<P4Principal> {
	return {
		name: "test-boxes",
		facet: defineFacet((host) => {
			thingServer(host, TestBox, {
				implement: ({ thing, self }) => ({
					status: machineStatus(self, thing),
					shell: machineShell(self, thing),
					label: () => constant("a box"),
				}),
				deleted: (machine, ctx) => machineGone(machine, ctx),
			});
			contribute(host, testNames.id("box-hosts"), (self) => {
				boxes.contributed = self.writable(boxes.connector());
				self.contribute(MachineHosts, boxes.contributed);
			});
		}),
	};
}
