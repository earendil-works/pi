// The environments plugin on the server (`kindServer`: its server facet beside the things plugin's, and a second
// machine kind's plugin, `test.box`), target §3 (`one`), §7: This device is made in Pi at the first
// start, found again after a restart and fixed there: its last link can't be removed (`OneThing`); its status is
// `ready` while its plugin serves it; who gets what (a person present and the owner Use, the agents Work, a share's
// guest nothing); `@make:@earendil-works/p4-environments.machine` offers every machine kind people may make, never This
// device; uninstalled, its holders wait and the interface's holders are refused `UNINSTALLED` (the things layer's
// code), reinstalled it is back as it was.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type IdOf,
	type MachineId,
	MachineV1,
	makeTick,
	method,
	obj,
	type P4Principal,
	type Party,
	PluginError,
	type PluginFacet,
	plugin,
	str,
	ThisDevice,
	until,
	Workspace,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { callerKey, OneThing, Things, thingAs } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { within } from "../../../test/until.ts";
import { UNINSTALLED } from "../../things/binding.ts";
import { BY, type KindServer, kindServer, refused } from "../../things/test/kind-server.ts";
import { world } from "../../things/test/world.ts";
import environmentsServer from "../server.ts";
import { BOXES, TestBox } from "./test-machine.ts";

const testNames = plugin("test");

/** The environments plugin's root. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The environments plugin's name. */
const ENVIRONMENTS = "@earendil-works/p4-environments";

/** The environments plugin as a test host loads it. */
const PLUGIN = { name: ENVIRONMENTS, facet: environmentsServer };

/** Server code holding a machine through the interface: its status, or the code of the refusal. */
const AsMachine = testNames.local("as-machine", {
	version: 1,
	params: {},
	members: { status: method(obj({ workspace: WorkspaceId, thing: str<MachineId>() }), str()) },
});

/** The probe's plugin: `AsMachine` over `thingAs`. */
const AS_MACHINE: PluginFacet<P4Principal> = {
	name: "test-as-machine",
	facet: defineFacet((host) => {
		host.serve(AsMachine, (_params, self) => {
			const asMachine = thingAs(self, MachineV1);
			return {
				status: async (at, ctx) => {
					try {
						return (await asMachine(at, ctx)).status.value;
					} catch (error) {
						if (error instanceof PluginError) return error.code;
						throw error;
					}
				},
			};
		});
	}),
};

let n: KindServer<typeof ThisDevice>;

beforeEach(async () => {
	n = await kindServer({ name: ENVIRONMENTS, root: ROOT, server: environmentsServer }, ThisDevice, context, [
		BOXES,
		AS_MACHINE,
	]);
});

afterEach(() => n.close());

/** This device's thing on `host`, once the things layer made it. */
async function thisDevice(host: KindServer<typeof ThisDevice>["host"]): Promise<IdOf<typeof ThisDevice>> {
	const one = await host.get(OneThing, { kind: ThisDevice.name }, context);
	const found = await until(one.thing, (thing) => thing !== "", within("This device", context));
	one.release();
	// `OneThing` answers any kind's id: this one is This device's.
	return ids.thing(found, ThisDevice);
}

describe("This device", () => {
	it("is made in Pi at the first start, named This device, by its plugin", async () => {
		const thing = await thisDevice(n.host);
		const [row] = (await n.things.things.one.page({ thing }, 1, context)).items;
		assert.deepEqual(
			[row?.kind, row?.name, row?.madeBy],
			[ThisDevice.name, "This device", { kind: "plugin", plugin: ENVIRONMENTS }],
		);
		const links = (await n.things.links.where.page({ thing }, 10, context)).items;
		assert.deepEqual(
			links.map(({ workspace }) => workspace),
			[n.pi],
		);
	});

	it("is the same thing after a restart", async () => {
		const first = await world(context, [PLUGIN]);
		try {
			const one = await first.host.get(OneThing, { kind: ThisDevice.name }, context);
			const made = await until(one.thing, (thing) => thing !== "", within("made", context));
			await first.stop(context);
			const second = await world(context, [PLUGIN], { at: first.path });
			try {
				const again = await second.host.get(OneThing, { kind: ThisDevice.name }, context);
				assert.equal(await until(again.thing, (thing) => thing !== "", within("found", context)), made);
				assert.equal(second.rows("things").filter((row) => row.kind === ThisDevice.name).length, 1);
			} finally {
				await second.stop(context);
			}
		} finally {
			await first.close(context);
		}
	});

	it("is fixed in Pi: its last link can't be removed, so it stays the one This device", async () => {
		const device = await thisDevice(n.host);
		await refused(n.things.unlink({ workspace: n.pi, thing: device }, context), "invalid", "fixedStays");
		assert.equal(await thisDevice(n.host), device);
	});

	it("is ready while its plugin serves it", async () => {
		const leo = await n.person("Leo");
		await n.holding(leo, n.pi, await thisDevice(n.host), async (device) => {
			assert.equal(device.status.value, "ready", "its status while served");
		});
	});
});

describe("who gets what", () => {
	it("a person present gets Use, the owner Use without being put in, the agents Work", async () => {
		const device = await thisDevice(n.host);
		const leo = await n.person("Leo");
		const owner = await n.things.machineOwner({}, context);
		const deployFix = await n.workspace(ids.session("s1"));
		const agent: P4Principal = { kind: "worker", session: ids.session("s1") };
		assert.deepEqual(await n.granted(leo, n.pi, device), ["use"]);
		assert.deepEqual(await n.granted({ kind: "person", person: owner.person, name: owner.name }, n.pi, device), [
			"use",
		]);
		assert.deepEqual(await n.granted(agent, deployFix, device), ["work"]);
	});

	it("a share's guest gets nothing on a machine (no guests default)", async () => {
		const device = await thisDevice(n.host);
		const anna = await n.person("Anna");
		const manager: Party = { kind: "person", person: anna.person };
		await n.things.setTicks(
			{ source: BY, ticks: [{ workspace: n.pi, thing: n.pi, party: manager, tick: "managePeople", gives: true }] },
			context,
		);
		const { url } = await n.host.root(
			async (ctx) => {
				const pi = await ctx.get(Workspace, { workspace: n.pi }, { readyTimeout: 500 });
				await until(pi.state, () => pi.invite !== undefined, within("Manage people", ctx));
				return pi.invite!({ note: "Kim", role: "guest" }, ctx);
			},
			context,
			{ principal: anna },
		);
		const redeemed = await n.things.redeemInvite({ link: url.slice(url.indexOf("#") + 1), name: "Kim" }, context);
		assert.equal(redeemed.kind, "made");
		const kim = redeemed.kind === "made" ? redeemed.person : ids.person("");
		const things = await n.host.get(Things, {}, context);
		const kimKey = callerKey({ kind: "person", person: kim, name: "Kim" });
		assert.equal(
			await things.answerOf({ workspace: n.pi, thing: device, callerKey: kimKey }, context),
			null,
			"no answer for a guest",
		);
		assert.notEqual(await things.answerOf({ workspace: n.pi, thing: n.pi, callerKey: kimKey }, context), null);
	});
});

describe("making machines", () => {
	it("Make for the machine interface offers every machine kind people may make, never This device", async () => {
		const leo = await n.person("Leo");
		await n.things.setTicks(
			{
				source: BY,
				ticks: [
					{
						workspace: n.pi,
						thing: n.pi,
						party: { kind: "person", person: leo.person },
						tick: makeTick(MachineV1),
						gives: true,
					},
				],
			},
			context,
		);
		const things = await n.host.get(Things, {}, context);
		const answer = await things.answerOf({ workspace: n.pi, thing: n.pi, callerKey: callerKey(leo) }, context);
		assert.deepEqual(answer?.makes, [TestBox.name], "offered: the box kind alone");
	});
});

describe("uninstalled", () => {
	it("its holders wait, the interface's are refused UNINSTALLED; reinstalled, it is back as it was", async () => {
		const device = await thisDevice(n.host);
		const leo = await n.person("Leo");
		const probe = await n.host.get(AsMachine, {}, context);
		assert.equal(await probe.status({ workspace: n.pi, thing: device }, context), "ready");
		await n.holding(leo, n.pi, device, async (held, ctx) => {
			await n.world.reload(
				ENVIRONMENTS,
				context,
				defineFacet(() => {}),
			);
			await until(held.state, (state) => state.kind !== "live", within("not served", ctx));
			assert.equal(await probe.status({ workspace: n.pi, thing: device }, context), UNINSTALLED);
			await n.world.reload(ENVIRONMENTS, context, environmentsServer);
			await until(held.state, (state) => state.kind === "live", within("served again", ctx));
			assert.equal(held.status.value, "ready");
		});
		assert.equal(await probe.status({ workspace: n.pi, thing: device }, context), "ready");
		assert.equal(await thisDevice(n.host), device);
	});
});
