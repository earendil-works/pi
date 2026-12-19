// The machine rule (`contract.server.ts`, target §14): Use is asked of a person, Work of an agent, nothing of the
// server; a person let in only by a kind's own tick (an SSH host's Edit) may not use the machine, nor an agent let in
// otherwise; the server always may; a refusal says why in the message the person or agent reads. The registries of
// machine connections carry a host's `home` from version 2, its `fetch` from 3, its `uploads` from 4 and its
// `profiles` from 5: a connector or a keeper built against an older version is never bound as one that has them.

import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import {
	type Caller,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type HostError,
	type P4Principal,
	type PluginFacet,
	plugin,
	until,
} from "@earendil-works/p4/v1";
import { ids, refused, within } from "@earendil-works/p4/v1/testing";
import {
	checkMachine,
	MachineConnections,
	type MachineHost,
	MachineHosts,
	machineAvailable,
	machineTick,
} from "../contract.server.ts";
import { serveHosts } from "../hosts.ts";

const LEO: Caller = { kind: "person", person: ids.person("leo") };
const AGENT: Caller = { kind: "agent", session: ids.session("s1") };
const SERVER: Caller = { kind: "server" };

/** A machine's id. */
const M1 = ids.thing("m1");

/** Asserts `fn` refuses as `forbidden` with message `key`. */
const refuses = (fn: () => void, key: string) => refused(Promise.resolve().then(fn), "forbidden", key);

describe("the tick the machine rule asks", () => {
	it("is Use of a person, Work of an agent, none of the server", () => {
		assert.deepEqual([machineTick(LEO), machineTick(AGENT), machineTick(SERVER)], ["use", "work", undefined]);
	});
});

describe("whether a caller may use a machine", () => {
	it("a person needs Use: a kind's own tick alone, or no answer, is not enough", () => {
		assert.equal(machineAvailable(LEO, { ticks: ["use"] }), true);
		assert.equal(machineAvailable(LEO, { ticks: ["edit", "use"] }), true);
		assert.equal(machineAvailable(LEO, { ticks: ["edit"] }), false);
		assert.equal(machineAvailable(LEO, undefined), false);
	});

	it("an agent needs Work", () => {
		assert.equal(machineAvailable(AGENT, { ticks: ["work"] }), true);
		assert.equal(machineAvailable(AGENT, { ticks: ["use"] }), false);
		assert.equal(machineAvailable(AGENT, undefined), false);
	});

	it("the server always may", () => {
		assert.equal(machineAvailable(SERVER, undefined), true);
	});
});

describe("refusing a machine", () => {
	it("passes a caller who may, and refuses with why: not here, no Use, no Work", async () => {
		checkMachine(M1, LEO, { ticks: ["use"] });
		checkMachine(M1, SERVER, undefined);
		await refuses(() => checkMachine(M1, LEO, undefined), "notHere");
		await refuses(() => checkMachine(M1, LEO, { ticks: ["edit"] }), "noUse");
		await refuses(() => checkMachine(M1, AGENT, { ticks: ["use"] }), "noWork");
		await refuses(() => checkMachine(M1, AGENT, undefined), "notHere");
	});
});

describe("the registries' versions", () => {
	/** A host with `facets` loaded; what it reported. */
	async function hostWith(t: TestContext, facets: readonly PluginFacet<P4Principal>[]) {
		const errors: HostError[] = [];
		const host = createHost<P4Principal>({ onError: (error) => errors.push(error) });
		t.after(() => host.close(context));
		await host.load(facets, context);
		return { host, errors };
	}

	/** A host as a connector of version 1 had it: no `home` (nor version 3's `fetch`, version 4's `uploads`). */
	type HostV1 = Omit<MachineHost, "home" | "fetch" | "uploads">;

	// Astra, round 1: a connector built against version 1 was composed as one whose host has a home.
	it("leaves a connector of version 1 (its host without `home`) out of `MachineHosts`, reported", async (t) => {
		const OldHosts = plugin("pi.environments").registry<
			{ kind: string; connect(): Promise<{ host: HostV1; close(): void }> },
			unknown
		>("hosts", { version: 1 });
		const kind = ids.kind("test.old-box");
		const old = defineFacet((_host, self) =>
			self.contribute(OldHosts, {
				kind,
				connect: async () => ({
					host: { env: {} as MachineHost["env"], hidden: [], platform: "posix" },
					close: () => {},
				}),
			}),
		);
		const { host, errors } = await hostWith(t, [
			{ name: "pi.environments", facet: defineFacet(serveHosts) },
			{ name: "test.old-box", facet: old },
		]);
		assert.equal((await host.registry(MachineHosts, context)).value.get(kind), undefined, "no version 1 connector");
		assert.ok(errors.some((error) => error.kind === "contribution_refused"));
	});

	it("leaves a connector of version 2 (its host without `fetch`) out of `MachineHosts`, reported", async (t) => {
		const OldHosts = plugin("pi.environments").registry<
			{ kind: string; connect(): Promise<{ host: Omit<MachineHost, "fetch" | "uploads">; close(): void }> },
			unknown
		>("hosts", { version: 2 });
		const kind = ids.kind("test.old-box");
		const old = defineFacet((_host, self) =>
			self.contribute(OldHosts, {
				kind,
				connect: async () => ({
					host: { env: {} as MachineHost["env"], home: ids.folder("/home/box"), hidden: [], platform: "posix" },
					close: () => {},
				}),
			}),
		);
		const { host, errors } = await hostWith(t, [
			{ name: "pi.environments", facet: defineFacet(serveHosts) },
			{ name: "test.old-box", facet: old },
		]);
		assert.equal((await host.registry(MachineHosts, context)).value.get(kind), undefined, "no version 2 connector");
		assert.ok(errors.some((error) => error.kind === "contribution_refused"));
	});

	it("leaves a connector of version 4 (its host without `profiles`) out of `MachineHosts`, reported", async (t) => {
		const OldHosts = plugin("pi.environments").registry<
			{ kind: string; connect(): Promise<{ host: Omit<MachineHost, "profiles">; close(): void }> },
			unknown
		>("hosts", { version: 4 });
		const kind = ids.kind("test.old-box");
		const old = defineFacet((_host, self) =>
			self.contribute(OldHosts, {
				kind,
				connect: async () => ({
					host: {
						env: {} as MachineHost["env"],
						home: ids.folder("/home/box"),
						hidden: [],
						platform: "posix",
						fetch: () => Promise.reject(new Error("no fetch")),
						uploads: "/home/box/uploads",
					},
					close: () => {},
				}),
			}),
		);
		const { host, errors } = await hostWith(t, [
			{ name: "pi.environments", facet: defineFacet(serveHosts) },
			{ name: "test.old-box", facet: old },
		]);
		assert.equal((await host.registry(MachineHosts, context)).value.get(kind), undefined, "no version 4 connector");
		assert.ok(errors.some((error) => error.kind === "contribution_refused"));
	});

	it("leaves a connector of version 3 (its host without `uploads`) out of `MachineHosts`, reported", async (t) => {
		const OldHosts = plugin("pi.environments").registry<
			{ kind: string; connect(): Promise<{ host: Omit<MachineHost, "uploads">; close(): void }> },
			unknown
		>("hosts", { version: 3 });
		const kind = ids.kind("test.old-box");
		const old = defineFacet((_host, self) =>
			self.contribute(OldHosts, {
				kind,
				connect: async () => ({
					host: {
						env: {} as MachineHost["env"],
						home: ids.folder("/home/box"),
						hidden: [],
						platform: "posix",
						fetch: () => Promise.reject(new Error("no fetch")),
					},
					close: () => {},
				}),
			}),
		);
		const { host, errors } = await hostWith(t, [
			{ name: "pi.environments", facet: defineFacet(serveHosts) },
			{ name: "test.old-box", facet: old },
		]);
		assert.equal((await host.registry(MachineHosts, context)).value.get(kind), undefined, "no version 3 connector");
		assert.ok(errors.some((error) => error.kind === "contribution_refused"));
	});

	it("keeps a reader of `MachineConnections` waiting on a keeper of version 4 (no host's `profiles`), never bound", async (t) => {
		const OldConnections = plugin("pi.environments").registry<unknown, unknown>("connections", { version: 4 });
		const Probe = plugin("test.keeper-reader").local("probe", { version: 1, params: {}, members: {} });
		const { host } = await hostWith(t, [
			{
				name: "pi.environments",
				facet: defineFacet((facet) =>
					facet.serve(OldConnections, {
						compose: () => ({ status: () => "ready", reach: async () => undefined }),
					}),
				),
			},
			{
				name: "test.keeper-reader",
				facet: defineFacet((facet) =>
					facet.serve(Probe, (_params, self) => {
						self.registry(MachineConnections);
						return {};
					}),
				),
			},
		]);
		const probe = host.hold(Probe, {}, context);
		await until(
			probe.state,
			(state) => state.kind === "failed" && state.cause.kind === "waiting",
			within("the reader waiting on version 4", context),
		);
		probe.release();
	});

	it("keeps a reader of `MachineConnections` waiting on a keeper of version 3 (no host's `uploads`), never bound", async (t) => {
		const OldConnections = plugin("pi.environments").registry<unknown, unknown>("connections", { version: 3 });
		const Probe = plugin("test.keeper-reader").local("probe", { version: 1, params: {}, members: {} });
		const { host } = await hostWith(t, [
			{
				name: "pi.environments",
				facet: defineFacet((facet) =>
					facet.serve(OldConnections, {
						compose: () => ({ status: () => "ready", reach: async () => undefined }),
					}),
				),
			},
			{
				name: "test.keeper-reader",
				facet: defineFacet((facet) =>
					facet.serve(Probe, (_params, self) => {
						self.registry(MachineConnections);
						return {};
					}),
				),
			},
		]);
		const probe = host.hold(Probe, {}, context);
		await until(
			probe.state,
			(state) => state.kind === "failed" && state.cause.kind === "waiting",
			within("the reader waiting on version 3", context),
		);
		probe.release();
	});

	it("keeps a reader of `MachineConnections` waiting on a keeper of version 2 (no host's `fetch`), never bound", async (t) => {
		const OldConnections = plugin("pi.environments").registry<unknown, unknown>("connections", { version: 2 });
		const Probe = plugin("test.keeper-reader").local("probe", { version: 1, params: {}, members: {} });
		const { host } = await hostWith(t, [
			{
				name: "pi.environments",
				facet: defineFacet((facet) =>
					facet.serve(OldConnections, {
						compose: () => ({ status: () => "ready", reach: async () => undefined }),
					}),
				),
			},
			{
				name: "test.keeper-reader",
				facet: defineFacet((facet) =>
					facet.serve(Probe, (_params, self) => {
						self.registry(MachineConnections);
						return {};
					}),
				),
			},
		]);
		const probe = host.hold(Probe, {}, context);
		await until(
			probe.state,
			(state) => state.kind === "failed" && state.cause.kind === "waiting",
			within("the reader waiting on version 2", context),
		);
		probe.release();
	});

	// Astra, round 1: a reader of version 2 bound to a keeper of version 1 and read no home.
	it("keeps a reader of `MachineConnections` waiting on a keeper of version 1, never bound", async (t) => {
		const OldConnections = plugin("pi.environments").registry<unknown, unknown>("connections", { version: 1 });
		const Probe = plugin("test.keeper-reader").local("probe", { version: 1, params: {}, members: {} });
		const { host } = await hostWith(t, [
			{
				name: "pi.environments",
				facet: defineFacet((facet) =>
					facet.serve(OldConnections, {
						compose: () => ({ status: () => "ready", reach: async () => undefined }),
					}),
				),
			},
			{
				name: "test.keeper-reader",
				facet: defineFacet((facet) =>
					facet.serve(Probe, (_params, self) => {
						self.registry(MachineConnections);
						return {};
					}),
				),
			},
		]);
		const probe = host.hold(Probe, {}, context);
		await until(
			probe.state,
			(state) => state.kind === "failed" && state.cause.kind === "waiting",
			within("the reader waiting", context),
		);
		probe.release();
	});
});
