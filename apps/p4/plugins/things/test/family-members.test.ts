// The server's family members (`family-members.ts`, target §7): `familyMembersOf(self, Kind)` reads a family's
// installed members as the registry has them at each call, each row with its plugin, version, makers and own default
// ticks, `part(thing)` (the family's interface bound to that thing, its config read at each call, its functions found
// wherever the part defines them; a thing of another member or kind refused, and a member no longer installed) and
// `server` (the part as contributed, the caller passing the config; typed by the member's config when read by the
// member's token, which finds only that member at that version); `installed`, live, what a consumer follows to start
// and stop its work per member; a member uninstalled is gone from the next read; the server's registry leaves out, and
// reports, a member whose things would be made with a config its schema refuses (`{}`, its input bringing none); a make
// stores its input's `config` as the thing's first config (`null` too, when the schema takes it), `{}` without one,
// checked before any `making`, which sees it; a member's input is an object schema, its `config` field the member's.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	arr,
	type Context,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	isChordError,
	local,
	method,
	nul,
	num,
	obj,
	opt,
	type P4Principal,
	type PluginFacet,
	type Reference,
	type Self,
	str,
	union,
	unknown,
} from "@earendil-works/p4/v1";
import { eventually } from "../../../test/until.ts";
import { ThingsStore } from "../contract.server.ts";
import type { Source } from "../contract.ts";
import { FamilyMemberRegistries, memberFingerprint } from "../family.ts";
import { familyMembersOf } from "../family-members.ts";
import type { MemberView } from "../kinds-view.ts";
import { thingFamilyMemberServer } from "../thing-server.ts";
import { WorkspaceKind } from "../workspace.ts";
import { DEVICE_HOOKS, DEVICES, Device, NO_REMOTE, REMOTE, REMOTE_V1, Remote, RemoteV1 } from "./devices.ts";
import { Board } from "./kinds.ts";
import { type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: "test" };

/** What the probe reads of the device family's rows, and what it calls through them. */
const Probe = local("test.family-probe", {
	version: 1,
	params: {},
	members: {
		rows: method(
			undefined,
			arr(obj({ familyMember: str(), plugin: str(), version: str(), makers: str(), defaultTicks: opt(unknown()) })),
		),
		workspaceRows: method(undefined, arr(obj({ familyMember: str(), defaultTicks: opt(unknown()) }))),
		connect: method(obj({ member: str(), thing: str() }), str()),
		describe: method(obj({ member: str(), config: unknown() }), str()),
		sameServer: method(obj({ member: str() }), str()),
		/** Binds `member`'s part to `thing` now, kept for `callBound` (a binding outliving its lookup). */
		bind: method(obj({ member: str(), thing: str() })),
		/** Calls the kept binding's `connect`: its answer, or the refusal's code. */
		callBound: method(undefined, str()),
		/** `describe` through the remote device's token (its config typed): `none` when the token finds no row. */
		describeRemote: method(obj({ host: str() }), str()),
		/** Whether the version-1 remote device's token finds a row. */
		findsRemoteV1: method(undefined, str()),
		/** `describe` through the rival declaration's token (`Rival`): `none` when the token finds no row. */
		describeRival: method(undefined, str()),
		/** The members whose work runs now (started and stopped by following `installed`). */
		running: method(undefined, arr(str())),
	},
});

/** The probe's per-member work as it started and stopped: `start <member>`, `stop <member>`. */
const WORK: string[] = [];

/** The typed path's types (Astra T8, T13-T16, N2): never called, the types are the test. */
const typedRows = (self: Self<P4Principal>, ctx: Context) => {
	const devices = familyMembersOf(self, Device);
	// Followed as any JSON watchable: its rows are the members' data.
	self.on(devices.installed, ({ value }: { readonly value: readonly MemberView[] }) => void value);
	const remote = devices.get(Remote);
	void remote?.server.describe({ host: "box" }, ctx);
	// @ts-expect-error the remote device's config needs its host
	void remote?.server.describe({ wrong: 42 }, ctx);
	// A row's `server` has the family's functions only: its lifecycle hooks are the store's to call.
	// @ts-expect-error no `making` on a token's row
	void remote?.server.making;
	// @ts-expect-error nor on a row read by name
	void devices.get("test.remote")?.server.deleted;
	// @ts-expect-error a member of another family is no token here
	devices.get(Team);
	// A union of tokens answers a union of rows: a config only one of them takes is refused until narrowed.
	const either = (member: typeof Remote | typeof RemoteV1) => {
		// @ts-expect-error version 1's config, which version 2's `describe` doesn't take
		void devices.get(member)?.server.describe({ name: "from v1" }, ctx);
	};
	void either;
	// Each token alone, its own config.
	void devices.get(RemoteV1)?.server.describe({ name: "from v1" }, ctx);
};
void typedRows;

/** A workspace family member with its own default ticks. */
const Team = WorkspaceKind.familyMember("test.team", {
	version: 1,
	leaf: false,
	makers: "people",
	input: obj({}),
	defaultTicks: { everyone: ["link"] },
});

/** `test.remote` at version 2 declared by another plugin with another config: another member under the same name. */
const Named2 = obj({ name: str() });
const Rival = Device.familyMember("test.remote", {
	version: 2,
	makers: "people",
	config: Named2,
	input: obj({ config: Named2 }),
});

/** The rival declaration's plugin (after `test-remote` by name: it loses the name while that one is installed). */
const RIVAL: PluginFacet<P4Principal> = {
	name: "z-rival",
	facet: defineFacet((_host, self) =>
		thingFamilyMemberServer(self, Rival, {
			connect: async (config) => config.name,
			describe: async (config) => `rival ${config.name}`,
		}),
	),
};

/** The probe's plugin: `Probe` over `familyMembersOf`, and the team family member. */
const PROBE: PluginFacet<P4Principal> = {
	name: "test-probe",
	facet: defineFacet((host, self) => {
		thingFamilyMemberServer(self, Team, {});
		host.serve(Probe, (_params, probe) => {
			const devices = familyMembersOf(probe, Device);
			const workspaces = familyMembersOf(probe, WorkspaceKind);
			const registered = probe.registry(FamilyMemberRegistries.server);
			let bound: (() => Promise<string>) | undefined;
			// One piece of work per installed member: started when it is installed, stopped when it goes.
			const running = new Set<string>();
			probe.on(devices.installed, ({ value }) => {
				const now = new Set(value.map(({ familyMember }) => familyMember));
				for (const member of running) {
					if (now.has(member)) continue;
					running.delete(member);
					WORK.push(`stop ${member}`);
				}
				for (const member of now) {
					if (running.has(member)) continue;
					running.add(member);
					WORK.push(`start ${member}`);
				}
			});
			return {
				rows: async () =>
					devices.all().map(({ familyMember, plugin, version, makers, defaultTicks }) => ({
						familyMember,
						plugin,
						version: String(version),
						makers,
						...(defaultTicks === undefined ? {} : { defaultTicks }),
					})),
				workspaceRows: async () =>
					workspaces.all().map(({ familyMember, defaultTicks }) => ({
						familyMember,
						...(defaultTicks === undefined ? {} : { defaultTicks }),
					})),
				connect: async ({ member, thing }, ctx) => devices.get(member)!.part(thing).connect(thing, ctx),
				describe: async ({ member, config }, ctx) => devices.get(member)!.server.describe(config, ctx),
				// `server` is the part as contributed: the registry entry's own object.
				sameServer: async ({ member }) =>
					String(devices.get(member)!.server === registered.value.get(Device.name)?.get(member)?.value.part),
				bind: async ({ member, thing }) => {
					const part = devices.get(member)!.part(thing);
					bound = () => part.connect(thing, context);
					return null;
				},
				callBound: async () =>
					bound!().catch((error: unknown) => (isChordError(error) ? error.code : String(error))),
				describeRemote: async ({ host }, ctx) =>
					(await devices.get(Remote)?.server.describe({ host }, ctx)) ?? "none",
				findsRemoteV1: async () => String(devices.get(RemoteV1) !== undefined),
				describeRival: async (ctx) =>
					(await devices.get(Rival)?.server.describe({ name: "only for the rival" }, ctx)) ?? "none",
				running: async () => [...running].sort(),
			};
		});
	}),
};

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: string;

beforeEach(async () => {
	w = await world(context, [DEVICES, REMOTE, PROBE]);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

/** A remote device at `host`, made in Pi. */
const remote = (host: string) =>
	store.make(
		{
			kind: Device.name,
			familyMember: "test.remote",
			name: host,
			workspace: pi,
			input: { config: { host } },
			by: BY,
		},
		context,
	);

describe("`familyMembersOf`", () => {
	it("lists each installed member with its plugin, version, makers and own default ticks", async () => {
		const probe = await w.host.get(Probe, {}, context);
		assert.deepEqual(
			(await probe.rows(context)).sort((a, b) => a.familyMember.localeCompare(b.familyMember)),
			[
				{ familyMember: "test.local", plugin: "test-devices", version: "1", makers: "plugin" },
				{ familyMember: "test.remote", plugin: "test-remote", version: "2", makers: "people" },
			],
		);
		const team = (await probe.workspaceRows(context)).find((row) => row.familyMember === "test.team");
		assert.deepEqual(team, { familyMember: "test.team", defaultTicks: { everyone: ["link"] } });
		probe.release();
	});

	it("binds `part(thing)` to the thing's config, read at each call; refuses a thing of another member", async () => {
		const probe = await w.host.get(Probe, {}, context);
		const box = await remote("box.local");
		assert.equal(await probe.connect({ member: "test.remote", thing: box }, context), `remote box.local ${box}`);
		await store.setConfig({ thing: box, familyMember: "test.remote", config: { host: "box.lan" } }, context);
		assert.equal(await probe.connect({ member: "test.remote", thing: box }, context), `remote box.lan ${box}`);
		await assert.rejects(
			probe.connect({ member: "test.local", thing: box }, context),
			/no thing of test.device's test.local/,
		);
		probe.release();
	});

	it("hands `server`, the part as contributed, the config its caller passes (a call with no thing yet)", async () => {
		const probe = await w.host.get(Probe, {}, context);
		assert.equal(
			await probe.describe({ member: "test.remote", config: { host: "new.lan" } }, context),
			"remote new.lan",
		);
		assert.equal(await probe.sameServer({ member: "test.remote" }, context), "true");
		probe.release();
	});

	it("refuses a binding's call once its member is uninstalled (unavailable), and a thing of another kind (invalid)", async () => {
		const probe = await w.host.get(Probe, {}, context);
		const box = await remote("box.local");
		await probe.bind({ member: "test.remote", thing: box }, context);
		assert.equal(await probe.callBound(context), `remote box.local ${box}`);
		await w.reload(REMOTE.name, context, NO_REMOTE);
		assert.equal(await probe.callBound(context), "unavailable");
		await w.reload(REMOTE.name, context, REMOTE.facet);
		const plan = await store.make({ kind: Board.name, name: "Plan", workspace: pi, input: {}, by: BY }, context);
		await probe.bind({ member: "test.remote", thing: plan }, context);
		assert.equal(await probe.callBound(context), "invalid");
		probe.release();
	});

	it("binds a part's functions wherever it defines them: a class instance's prototype methods (Astra P80)", async () => {
		class RemoteServer {
			readonly prefix = "class";
			async connect(config: { readonly host: string }, thing: string, _ctx: Context) {
				return `${this.prefix} ${config.host} ${thing}`;
			}
			async describe() {
				return this.prefix;
			}
		}
		await w.reload(
			REMOTE.name,
			context,
			defineFacet((_host, self) => thingFamilyMemberServer(self, Remote, new RemoteServer())),
		);
		const probe = await w.host.get(Probe, {}, context);
		const box = await remote("box");
		assert.equal(await probe.connect({ member: "test.remote", thing: box }, context), `class box ${box}`);
		probe.release();
	});

	it("binds a callable a getter answers, read at the call on the part (Astra N5)", async () => {
		let reads = 0;
		class RemoteServer {
			get connect() {
				reads++;
				return async (config: { readonly host: string }, thing: string, _ctx: Context) =>
					`getter ${config.host} ${thing}`;
			}
			async describe() {
				return "getter";
			}
		}
		await w.reload(
			REMOTE.name,
			context,
			defineFacet((_host, self) => thingFamilyMemberServer(self, Remote, new RemoteServer())),
		);
		const probe = await w.host.get(Probe, {}, context);
		const box = await remote("box");
		// Bound without reading it: the getter runs at a call.
		await probe.bind({ member: "test.remote", thing: box }, context);
		assert.equal(reads, 0);
		assert.equal(await probe.callBound(context), `getter box ${box}`);
		assert.equal(reads, 1);
		probe.release();
	});

	it("finds no row by a token of the same name and version declared otherwise; by name, the winner (Astra N1)", async () => {
		await w.close(context);
		w = await world(context, [DEVICES, REMOTE, PROBE, RIVAL]);
		const probe = await w.host.get(Probe, {}, context);
		assert.ok(JSON.stringify(w.errors).includes("contributed twice"), JSON.stringify(w.errors));
		assert.equal(await probe.describeRemote({ host: "box" }, context), "remote box");
		assert.equal(await probe.describeRival(context), "none");
		// The first plugin gone, the rival's declaration wins: its token finds it, `Remote`'s none.
		await w.reload(REMOTE.name, context, NO_REMOTE);
		assert.equal(await probe.describeRival(context), "rival only for the rival");
		assert.equal(await probe.describeRemote({ host: "box" }, context), "none");
		probe.release();
	});

	it("types `server` by a member's token, and finds the token's row only for that member at its version", async () => {
		const probe = await w.host.get(Probe, {}, context);
		assert.equal(await probe.describeRemote({ host: "box" }, context), "remote box");
		assert.equal(await probe.findsRemoteV1(context), "false");
		await w.reload(REMOTE.name, context, REMOTE_V1);
		assert.equal(await probe.describeRemote({ host: "box" }, context), "none");
		assert.equal(await probe.findsRemoteV1(context), "true");
		probe.release();
	});

	it("follows the installed members: a member's work starts at its install and stops at its uninstall (Opus M2)", async () => {
		const probe = await w.host.get(Probe, {}, context);
		assert.deepEqual(await probe.running(context), ["test.local", "test.remote"]);
		WORK.length = 0;
		await w.reload(REMOTE.name, context, NO_REMOTE);
		await eventually(
			() => probe.running(context),
			(running) => running.length === 1,
		);
		await w.reload(REMOTE.name, context, REMOTE.facet);
		await eventually(
			() => probe.running(context),
			(running) => running.length === 2,
		);
		// A reload of the member's code (same version) is no install: its work runs on, reading the new part at its use.
		await w.reload(REMOTE.name, context);
		// A round trip through the probe after the reload: its routine has seen the registry's change by then.
		assert.deepEqual(await probe.running(context), ["test.local", "test.remote"]);
		assert.deepEqual(WORK, ["stop test.remote", "start test.remote"]);
		probe.release();
	});

	it("reads the members installed at each call: an uninstalled member is gone, a reinstalled one back", async () => {
		const probe = await w.host.get(Probe, {}, context);
		await w.reload(REMOTE.name, context, NO_REMOTE);
		assert.deepEqual(
			(await probe.rows(context)).map(({ familyMember }) => familyMember),
			["test.local"],
		);
		await w.reload(REMOTE.name, context, REMOTE.facet);
		assert.equal((await probe.rows(context)).length, 2);
		probe.release();
	});
});

describe("the server's registry", () => {
	it("leaves out and reports a member whose input brings no config and whose config refuses `{}`", async () => {
		const Strict = Device.familyMember("test.strict", {
			version: 1,
			makers: "people",
			config: obj({ host: str() }),
			input: obj({}),
		});
		const strict = defineFacet((_host, self) =>
			thingFamilyMemberServer(self, Strict, { connect: async () => "", describe: async () => "" }),
		);
		await w.close(context);
		w = await world(context, [DEVICES, REMOTE, PROBE, { name: "test-strict", facet: strict }]);
		const probe = await w.host.get(Probe, {}, context);
		assert.ok(!(await probe.rows(context)).some(({ familyMember }) => familyMember === "test.strict"));
		assert.ok(JSON.stringify(w.errors).includes("test.strict is not installed"), JSON.stringify(w.errors));
		probe.release();
	});
});

describe("a make's config", () => {
	it("is its input's `config`, at the member's version; `{}` for a member whose input brings none", async () => {
		const box = await remote("box.local");
		const local = await store.make(
			{ kind: Device.name, familyMember: "test.local", name: "here", workspace: pi, input: {}, by: BY },
			context,
		);
		const config = async (thing: string) => (await store.configs.one.page({ thing }, 1, context)).items[0];
		assert.deepEqual(await config(box), {
			thing: box,
			kind: Device.name,
			familyMember: "test.remote",
			version: 2,
			fingerprint: memberFingerprint(Remote.data),
			config: { host: "box.local" },
		});
		assert.deepEqual((await config(local))?.config, {});
		// Its `making` sees the input's config.
		assert.ok(DEVICE_HOOKS.includes(`remote making ${box} box.local`), JSON.stringify(DEVICE_HOOKS));
		await assert.rejects(
			store.make(
				{ kind: Device.name, familyMember: "test.remote", name: "x", workspace: pi, input: { config: {} }, by: BY },
				context,
			),
			/input of test.remote/,
		);
	});

	it("stores a `null` config as `null`: a present field is never the absent one's `{}` (Astra P67)", async () => {
		const Nothing = nul();
		const Bare = Device.familyMember("test.remote", {
			version: 2,
			makers: "people",
			config: Nothing,
			input: obj({ config: Nothing }),
		});
		await w.reload(
			REMOTE.name,
			context,
			defineFacet((_host, self) =>
				thingFamilyMemberServer(self, Bare, { connect: async () => "", describe: async () => "" }),
			),
		);
		const thing = await store.make(
			{ kind: Device.name, familyMember: Bare.name, name: "bare", workspace: pi, input: { config: null }, by: BY },
			context,
		);
		const [row] = (await store.configs.one.page({ thing }, 1, context)).items;
		assert.equal(row?.config, null);
	});

	it("runs no hook for a refused input", async () => {
		DEVICE_HOOKS.length = 0;
		await assert.rejects(
			store.make(
				{ kind: Device.name, familyMember: "test.remote", name: "x", workspace: pi, input: {}, by: BY },
				context,
			),
			/input of test.remote/,
		);
		assert.deepEqual(DEVICE_HOOKS, []);
	});

	it("refuses a first config the member's schema refuses, before any hook: a member declared around its family's checks (Astra P73)", async () => {
		const data = {
			version: 2,
			makers: "people",
			config: obj({ host: opt(str()) }),
			input: union([obj({ config: num() }), obj({ name: str() })]),
		};
		// A member object written by hand: the family's declarer (`Device.familyMember`) would refuse its input.
		const Loose = { family: Device.name, name: "test.remote", data } as unknown as typeof Remote;
		await w.reload(
			REMOTE.name,
			context,
			defineFacet((_host, self) =>
				thingFamilyMemberServer(self, Loose, {
					connect: async () => "",
					describe: async () => "",
					making: async () => void DEVICE_HOOKS.push("loose making"),
				}),
			),
		);
		DEVICE_HOOKS.length = 0;
		await assert.rejects(
			store.make(
				{ kind: Device.name, familyMember: "test.remote", name: "x", workspace: pi, input: { config: 42 }, by: BY },
				context,
			),
			/config of test.remote/,
		);
		assert.deepEqual(DEVICE_HOOKS, []);
	});
});

describe("a member's declaration", () => {
	it("refuses an input that is no object schema: a union could carry a config its schema refuses (Astra P73)", () => {
		assert.throws(
			() =>
				Device.familyMember("test.union", {
					version: 1,
					makers: "people",
					config: obj({ host: opt(str()) }),
					input: union([obj({ config: num() }), obj({ name: str() })]),
				}),
			/its input must be an object schema/,
		);
	});
});
