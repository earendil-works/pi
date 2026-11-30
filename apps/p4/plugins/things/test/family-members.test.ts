// The server's family members (`family-members.ts`, target §7): `familyMembersOf(self, Kind)` reads a family's
// installed members as the registry has them at each call, each row with its plugin, version, makers and own default
// ticks, `part(thing)` (the family's interface bound to that thing, its config read at each call; a thing of another
// member refused) and `server` (the part as contributed, the caller passing the config); a member uninstalled is gone
// from the next read; the server's registry leaves out, and reports, a member whose things would be made with a config
// its schema refuses (`{}`, its input bringing none); a make stores its input's `config` as the thing's first config,
// `{}` without one.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	arr,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	local,
	method,
	obj,
	opt,
	type P4Principal,
	type PluginFacet,
	type Reference,
	str,
	unknown,
} from "@earendil-works/p4/v1";
import { ThingsStore } from "../contract.server.ts";
import type { Source } from "../contract.ts";
import { FamilyMemberRegistries } from "../family.ts";
import { familyMembersOf } from "../family-members.ts";
import { thingFamilyMemberServer } from "../thing-server.ts";
import { WorkspaceKind } from "../workspace.ts";
import { DEVICES, Device, NO_REMOTE, REMOTE } from "./devices.ts";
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
	},
});

/** A workspace family member with its own default ticks. */
const Team = WorkspaceKind.familyMember("test.team", {
	version: 1,
	leaf: false,
	makers: "people",
	input: obj({}),
	defaultTicks: { everyone: ["link"] },
});

/** The probe's plugin: `Probe` over `familyMembersOf`, and the team family member. */
const PROBE: PluginFacet<P4Principal> = {
	name: "test-probe",
	facet: defineFacet((host, self) => {
		thingFamilyMemberServer(self, Team, {});
		host.serve(Probe, (_params, probe) => {
			const devices = familyMembersOf(probe, Device);
			const workspaces = familyMembersOf(probe, WorkspaceKind);
			const registered = probe.registry(FamilyMemberRegistries.server);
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
				describe: async ({ member, config }, ctx) =>
					// A test hands the config as the caller's own: the member's schema types it, the probe passes it on.
					devices
						.get(member)!
						.server.describe(config as never, ctx),
				// `server` is the part as contributed: the registry entry's own object.
				sameServer: async ({ member }) =>
					String(devices.get(member)!.server === registered.value.get(Device.name)?.get(member)?.value.part),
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
		await store.setConfig(
			{ thing: box, familyMember: "test.remote", version: 2, config: { host: "box.lan" } },
			context,
		);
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
			config: { host: "box.local" },
		});
		assert.deepEqual((await config(local))?.config, {});
		await assert.rejects(
			store.make(
				{ kind: Device.name, familyMember: "test.remote", name: "x", workspace: pi, input: { config: {} }, by: BY },
				context,
			),
			/input of test.remote/,
		);
	});
});
