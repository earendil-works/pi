// Only verified roster groups can receive new grants; suspended groups keep existing grants manageable.

import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	type Party,
	type Source,
	until,
	type Writable,
} from "@earendil-works/pi-roam/v1";
import { type PluginGroupSource, PluginGroupSources, type PluginRosterScope } from "@earendil-works/pi-roam/v1/server";
import { ids, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { partyKey } from "../../src/things/contract.ts";
import { PickerList } from "../../src/things/lists.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { Workspace } from "../../src/things/workspace.ts";
import { TestArea } from "./kinds.ts";
import { world } from "./world.ts";

const PLUGIN = ids.plugin("test.rosters");
const FIRST: PluginRosterScope = { plugin: PLUGIN, provider: "test", scope: "first" };
const SECOND: PluginRosterScope = { ...FIRST, scope: "second" };
const BY: Source = { kind: "manual" };

/** A roster provider with two organizations on one deployment, each with a group named Admins and no members. */
async function fixture(t: TestContext) {
	let roster: Writable<PluginGroupSource | null>;
	const w = await world(context, [
		{
			name: PLUGIN,
			facet: defineFacet((host) => {
				contribute(host, PLUGIN, (self) => {
					roster = self.writable<PluginGroupSource | null>(null);
					self.contribute(PluginGroupSources, roster);
				});
			}),
		},
	]);
	t.after(() => w.close(context));
	const store = await w.host.get(ThingsStore, {}, context);
	const sources = await w.host.registry(PluginGroupSources, context);
	const { workspace: pi } = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!;
	const { person, name } = await store.machineOwner({}, context);
	const workspace = await store.makeWorkspace(
		{ kind: TestArea.name, workspace: pi, name: "Project", input: {}, by: BY },
		context,
	);
	const publish = async ({ kind, source }: PluginGroupSource) => {
		roster.set({ kind, source });
		await until(
			sources,
			(active) => [...active.values()].some(({ value }) => value.kind === kind && value.source === source),
			within(`${source.scope} ${kind}`, context),
		);
	};
	const sync = async (source: PluginRosterScope) => {
		await publish({ kind: "connected", source });
		await store.syncPluginGroups({ source, groups: [{ subject: "admins", name: "Admins", members: [] }] }, context);
	};
	return {
		w,
		store,
		pi,
		workspace,
		principal: { kind: "person", person, name } as const,
		sync,
		verify: (source: PluginRosterScope) => publish({ kind: "verified", source }),
	};
}

it("updates an open owner picker on verification and org switch, including empty same-name groups", async (t) => {
	const { w, workspace, principal, sync, verify } = await fixture(t);
	await sync(FIRST);
	await w.host.root(
		async (ctx) => {
			const picker = await ctx.get(PickerList, { workspace, purpose: "people" });
			(await picker.list.watch(ctx)).start(async () => {});
			const admins = () => picker.list.value.rows.filter(({ name }) => name === "Admins");
			assert.equal(admins().length, 0, "even a stored group is unoffered until its source finishes syncing");
			await verify(FIRST);
			await until(picker.list, () => admins().length > 0, within("first Admins offered", ctx));
			const [first] = admins();
			assert.ok(first);
			await sync(SECOND);
			await until(
				picker.list,
				() => admins().length === 0,
				within("old Admins withdrawn without any membership change", ctx),
			);
			await verify(SECOND);
			await until(picker.list, () => admins().length > 0, within("second Admins offered", ctx));
			assert.equal(admins().length, 1, "only the current org's Admins can be picked");
			assert.notEqual(admins()[0]?.partyKey, first.partyKey);
			assert.deepEqual(
				w.rows("groups").map(({ name }) => name),
				["Admins", "Admins"],
				"both group identities remain stored",
			);
		},
		context,
		{ principal },
	);
});

it("refuses a stale new grant at the write's turn but keeps saved grants manageable", async (t) => {
	const { w, pi, workspace, principal, sync, verify } = await fixture(t);
	await sync(FIRST);
	await verify(FIRST);
	await w.host.root(
		async (ctx) => {
			const picker = await ctx.get(PickerList, { workspace, purpose: "people" });
			const list = await until(
				picker.list,
				(value) => value.rows.some(({ name }) => name === "Admins"),
				within("first Admins offered", ctx),
			);
			const party: Party = list.rows.find(({ name }) => name === "Admins")!.party;
			const root = await ctx.get(Workspace, { workspace: pi });
			const here = await ctx.get(Workspace, { workspace });
			assert.ok(root.setRole && here.setRole && root.unsetRole);
			await root.setRole({ party, role: "viewer" }, ctx);
			await sync(SECOND);
			await refused(here.setRole({ party, role: "viewer" }, ctx), "invalid", "groupNotOffered");
			assert.ok(!w.rows("roles").some(({ at, partyKey: key }) => at === workspace && key === partyKey(party)));
			await root.setRole({ party, role: "editor" }, ctx);
			assert.ok(
				w
					.rows("roles")
					.some(({ at, role, partyKey: key }) => at === pi && key === partyKey(party) && role === "editor"),
			);
			await here.setRole({ party, role: "none" }, ctx);
			await refused(here.setRole({ party, role: "viewer" }, ctx), "invalid", "groupNotOffered");
			await root.unsetRole({ party }, ctx);
			assert.ok(
				!w.rows("roles").some(({ at, partyKey: key }) => at === pi && key === partyKey(party)),
				"the dormant grant was removed",
			);
		},
		context,
		{ principal },
	);
});
