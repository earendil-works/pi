// The agents' invite tools (`invite-tools.ts`) on a real session's worker with a faux model, called from scripts: at
// a place where the agents are Admin they make a link (named, joining a group they made, a path on this machine: the
// test Pi has no public address), find it among the place's open links, read its address again with the newcomer it
// brought (whom a revoke with its people removes from the Pi), and revoke it so, after which it is neither listed nor
// readable and the newcomer is gone; `preview_invite` names no machine outside a session. Refused: every invite
// tool at a place where the agents are Editor (no Share). Mutation rules: `test/things/mutations.ts` (`SHARE_TOOLS`).

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, INVITE_PATH } from "@earendil-works/p4/v1";
import { type ShareWorld, shareWorld } from "./share-world.ts";

let w: ShareWorld;

before(async () => {
	w = await shareWorld();
});

after(() => w?.close());

describe("invite links from a script", () => {
	it("makes a named link joining a group, lists it, reads it again with whom it brought, and revokes it", async () => {
		const team = await w.placeWithAgents("Invites", "admin");
		const answer = await w.script(`
			const ws = (name) => tools["pi__things__workspace__" + name];
			const { group } = await ws("make_group")({ workspace: "${team}", name: "Readers" });
			const made = await ws("invite")({ workspace: "${team}", role: "viewer", note: "for Kim", uses: 2, group });
			const listed = await ws("invites")({ workspace: "${team}" });
			const preview = await ws("preview_invite")({ workspace: "${team}" });
			return { group, made, listed, preview };
		`);
		const made = answer.made as { url: string; invite: string; local?: true };
		assert.ok(made.url.startsWith(`${INVITE_PATH}#`), `a path on this machine: ${made.url}`);
		assert.equal(made.local, true, "the link is local: no public address");
		const rows = (answer.listed as { rows: Record<string, unknown>[] }).rows;
		assert.deepEqual(
			rows.map(({ invite, note, role, uses, used, group }) => ({ invite, note, role, uses, used, group })),
			[
				{
					invite: made.invite,
					note: "for Kim",
					role: "viewer",
					uses: 2,
					used: 0,
					group: { group: answer.group, name: "Readers" },
				},
			],
			"the open link listed",
		);
		assert.deepEqual(answer.preview, { machines: [] }, "no machine outside a session");
		// A newcomer comes in by it: a new person the link made, whom nothing else keeps.
		const newcomer = await w.store.redeemInvite(
			{ link: made.url.slice(made.url.indexOf("#") + 1), name: "Nia" },
			context,
		);
		assert.ok(newcomer.kind === "made");
		const after = await w.script(`
			const ws = (name) => tools["pi__things__workspace__" + name];
			const again = await ws("invite_link")({ workspace: "${team}", invite: "${made.invite}" });
			await ws("revoke_invite")({ workspace: "${team}", invite: "${made.invite}", removePeople: true });
			const gone = await ws("invite_link")({ workspace: "${team}", invite: "${made.invite}" });
			return { again, gone, listed: await ws("invites")({ workspace: "${team}" }) };
		`);
		assert.deepEqual(
			after.again,
			{ url: made.url, local: true, people: [{ person: newcomer.person, name: "Nia", goes: true }] },
			"the same address again, and Nia, whom a revoke with its people removes",
		);
		assert.deepEqual([after.gone, after.listed], [{ url: null, people: [] }, { rows: [] }], "revoked: gone");
		const persons = (await w.store.persons(context)).map(({ person }) => person);
		assert.equal(persons.includes(newcomer.person), false, "Nia removed with the link's people");
	});

	it("revokes a link no longer listed only without its people, which it can't show first", async () => {
		const team = await w.placeWithAgents("Pending", "admin");
		const { link, invite } = await w.store.createInvite(
			{ workspace: team, role: "viewer", uses: 1, by: w.by() },
			context,
		);
		// Its newcomer mid-sign-in: the one-use link marked with them, no longer listed as open.
		assert.equal((await w.store.redeemInvite({ link, name: "Mid" }, context)).kind, "made");
		const why = await w.script(`
			const ws = (name) => tools["pi__things__workspace__" + name];
			const at = { workspace: "${team}", invite: "${invite}" };
			const listed = (await ws("invites")({ workspace: "${team}" })).rows.length;
			const why = (call) => call.then((done) => done, (e) => e.message);
			const withPeople = await why(ws("revoke_invite")({ ...at, removePeople: true }));
			const without = await why(ws("revoke_invite")({ ...at, removePeople: false }));
			return { listed, withPeople, without };
		`);
		assert.deepEqual(
			why,
			{
				listed: 0,
				withPeople:
					`${invite} is no open invite link at ${team}: revoke it without removePeople, or ask a person to (its ` +
					"people can't be shown first)",
				without: {},
			},
			"refused with its people, revoked without",
		);
	});

	it("shows a link's people where its address isn't the agents' to hand out", async () => {
		const parent = await w.place("Upper floor");
		const child = await w.place("Lower floor", parent);
		await w.store.setRole(
			{ workspace: child, party: w.agents(), role: "admin", source: w.by(), by: w.by() },
			context,
		);
		const crew = await w.store.makeWorkspaceGroup({ workspace: parent, name: "Floor crew" }, context);
		const { link, invite } = await w.store.createInvite(
			{ workspace: child, role: "viewer", uses: 2, group: crew, by: w.by() },
			context,
		);
		const newcomer = await w.store.redeemInvite({ link, name: "Ida" }, context);
		assert.ok(newcomer.kind === "made");
		const answer = await w.script(`
			return { read: await tools.pi__things__workspace__invite_link({ workspace: "${child}", invite: "${invite}" }) };
		`);
		assert.deepEqual(
			answer.read,
			{ url: null, withheld: true, people: [{ person: newcomer.person, name: "Ida", goes: true }] },
			"no address, its people",
		);
	});

	it("refuses every invite tool where the agents are Editor", async () => {
		const edited = await w.placeWithAgents("Uninvited", "editor");
		const why = await w.script(`
			const why = (call) => call.then(() => "done", (e) => e.message);
			const ws = (name) => tools["pi__things__workspace__" + name];
			const at = { workspace: "${edited}" };
			return {
				invite: await why(ws("invite")({ ...at, role: "viewer" })),
				invites: await why(ws("invites")(at)),
				preview: await why(ws("preview_invite")(at)),
			};
		`);
		const noShare = (doing: string) =>
			`you may not ${doing} at ${edited}: your role there gives no Share (Admin) (ask a person for that role there; ` +
			"pi__things__workspace__ask_role asks for it at a place above this session)";
		assert.deepEqual(why, {
			invite: noShare("invite"),
			invites: noShare("see invite links"),
			preview: noShare("invite"),
		});
	});
});
