// The agents' group tools (`group-tools.ts`) on a real session's worker with a faux model, called from scripts: at a
// place where the agents are Admin they make a group, put a person in it, read it with its members, rename it, find it
// among the place's groups, take the person out and delete it, after which it is no group they can see. Refused, as one
// refusal: a group a place manages where they are Editor, though it has a role where they are present (agents see the
// groups they manage alone), and a group that doesn't exist.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type ShareWorld, shareWorld } from "./share-world.ts";

let w: ShareWorld;

before(async () => {
	w = await shareWorld();
});

after(() => w?.close());

describe("groups from a script", () => {
	it("makes a group, fills, reads, renames, lists, empties and deletes it", async () => {
		const team = await w.placeWithAgents("Families", "admin");
		const kim = await w.someone("Kim Group", team);
		const answer = await w.script(`
			const ws = (name) => tools["pi__things__workspace__" + name];
			const { group } = await ws("make_group")({ workspace: "${team}", name: "Family" });
			await ws("add_member")({ group, person: "${kim.person}" });
			const read = await ws("group")({ group });
			await ws("rename_group")({ group, name: "Kin" });
			await ws("set_role")({ workspace: "${team}", party: { kind: "group", group }, role: "viewer" });
			const listed = await ws("groups")({ workspace: "${team}" });
			await ws("remove_member")({ group, person: "${kim.person}" });
			const emptied = await ws("group")({ group });
			await ws("remove_group")({ group });
			const gone = await ws("group")({ group }).then(() => "read", (e) => e.message);
			return { group, read, listed, emptied, gone };
		`);
		const group = answer.group as string;
		assert.deepEqual(
			answer.read,
			{
				group,
				name: "Family",
				managedBy: { kind: "workspace", workspace: team },
				members: [{ person: kim.person, name: "Kim Group", removable: true }],
			},
			"the group with Kim",
		);
		assert.deepEqual(
			(answer.listed as { rows: { group: string; name: string }[] }).rows.find((row) => row.group === group)?.name,
			"Kin",
			"renamed, and listed at its place",
		);
		assert.deepEqual((answer.emptied as { members: unknown[] }).members, [], "Kim taken out");
		assert.equal(
			answer.gone,
			`${group} is no group you can see (you see the groups you manage: Share at their place; \`groups\` lists those you may give a role at a place)`,
		);
	});

	it("lists a group of a place above as one an invite may join, not as one to give a role below", async () => {
		const team = await w.placeWithAgents("Upper", "admin");
		const child = await w.place("Lower", team);
		const answer = await w.script(`
			const ws = (name) => tools["pi__things__workspace__" + name];
			const { group } = await ws("make_group")({ workspace: "${team}", name: "Upstairs" });
			const has = async (args) => (await ws("groups")(args)).rows.some((row) => row.group === group);
			return { roles: await has({ workspace: "${child}" }), invites: await has({ workspace: "${child}", for: "invites" }) };
		`);
		assert.deepEqual(answer, { roles: false, invites: true }, "Upstairs only for an invite at Lower");
	});

	it("lists a group of one place, with a role there, not at a sibling where its role would be refused", async () => {
		const a = await w.placeWithAgents("Left wing", "admin");
		const b = await w.placeWithAgents("Right wing", "admin");
		const answer = await w.script(`
			const ws = (name) => tools["pi__things__workspace__" + name];
			const { group } = await ws("make_group")({ workspace: "${a}", name: "Lefties" });
			await ws("set_role")({ workspace: "${a}", party: { kind: "group", group }, role: "viewer" });
			const has = async (workspace) => (await ws("groups")({ workspace })).rows.some((row) => row.group === group);
			return { a: await has("${a}"), b: await has("${b}") };
		`);
		assert.deepEqual(answer, { a: true, b: false }, "Lefties only at Left wing");
	});

	it("refuses a group a place manages where it is Editor, as one it can't see", async () => {
		const edited = await w.placeWithAgents("Managed", "editor");
		const crew = await w.store.makeWorkspaceGroup({ workspace: edited, name: "Crew" }, context);
		// A role there, where the agents are present: still not theirs to see, as they don't manage it.
		const party = { kind: "group", group: crew } as const;
		await w.store.setRole({ workspace: edited, party, role: "viewer", source: w.by(), by: w.by() }, context);
		const kim = await w.someone("Kim Crew", edited);
		const why = await w.script(`
			const why = (call) => call.then(() => "done", (e) => e.message);
			const ws = (name) => tools["pi__things__workspace__" + name];
			return {
				rename: await why(ws("rename_group")({ group: "${crew}", name: "Gang" })),
				add: await why(ws("add_member")({ group: "${crew}", person: "${kim.person}" })),
				remove: await why(ws("remove_group")({ group: "${crew}" })),
				unseen: await why(ws("group")({ group: "g_nothing" })),
			};
		`);
		const unseen = (group: string) =>
			`${group} is no group you can see (you see the groups you manage: Share at their place; \`groups\` lists those you may give a role at a place)`;
		assert.deepEqual(why, {
			rename: unseen(crew),
			add: unseen(crew),
			remove: unseen(crew),
			unseen: unseen("g_nothing"),
		});
	});
});
