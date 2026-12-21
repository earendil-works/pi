// A saved group keeps its grants on restart without its roster provider, but its memberships need reverification.

import assert from "node:assert/strict";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type PiRoamPrincipal,
	type PluginFacet,
	type Source,
	until,
} from "@earendil-works/pi-roam/v1";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { PluginGroupSources, ThingsStore } from "../../src/things/contract.server.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { world } from "./world.ts";

it("clears unverified roster memberships on restart without the roster plugin", async () => {
	const source = { plugin: ids.plugin("test.rosters"), provider: "test", scope: "first" };
	const plugin: PluginFacet<PiRoamPrincipal> = {
		name: source.plugin,
		facet: defineFacet((_host, self) => self.contribute(PluginGroupSources, { kind: "verified", source })),
	};
	const first = await world(context, [plugin]);
	try {
		const store = await first.host.get(ThingsStore, {}, context);
		const sources = await first.host.registry(PluginGroupSources, context);
		await until(sources, (active) => active.size > 0, within("roster source", context));
		const [enrolled] = await store.syncPluginPeople({ source, members: [{ subject: "sam", name: "Sam" }] }, context);
		assert.ok(enrolled);
		const { person } = enrolled;
		await store.syncPluginGroups(
			{ source, groups: [{ subject: "staff", name: "Staff", members: ["sam"] }] },
			context,
		);
		const [synced] = (await store.groupMembers.ofPerson.page({ person }, 10, context)).items;
		assert.ok(synced);
		const { workspace } = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!;
		const by: Source = { kind: "manual" };
		await store.setRole(
			{ workspace, party: { kind: "group", group: synced.group }, role: "viewer", source: by, by },
			context,
		);
		const local = await store.makeGroup({ name: "Local", managedBy: { kind: "people" } }, context);
		await store.addToGroup({ group: local, person, source: by }, context);
		await first.stop(context);

		const restarted = await world(context, [], { at: first.path });
		try {
			const reopened = await restarted.host.get(ThingsStore, {}, context);
			assert.deepEqual(
				(await reopened.groupMembers.ofPerson.page({ person }, 10, context)).items.map(({ group }) => group),
				[local],
				"only locally managed memberships are active before reverification",
			);
			assert.ok(restarted.rows("groups").some(({ group }) => group === synced.group));
			assert.ok(restarted.rows("roles").some(({ partyKey }) => partyKey === `group/${synced.group}`));
		} finally {
			await restarted.close(context);
		}
	} finally {
		await first.close(context);
	}
});
