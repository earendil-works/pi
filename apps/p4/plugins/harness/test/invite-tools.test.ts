// The agents' invite tools (`invite-tools.ts`) on a real session's worker with a faux model, called from scripts: at
// a place where the agents are Admin they make a link (named, joining a group they made, a path on this machine: the
// test Pi has no public address), find it among the place's open links, read its address again, and revoke it, after
// which it is neither listed nor readable; `preview_invite` names no machine outside a session. Refused: every invite
// tool at a place where the agents are Editor (no Share). Mutation rules: `test/things/mutations.ts` (`SHARE_TOOLS`).

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { INVITE_PATH } from "@earendil-works/p4/v1";
import { type ShareWorld, shareWorld } from "./share-world.ts";

let w: ShareWorld;

before(async () => {
	w = await shareWorld();
});

after(() => w?.close());

describe("invite links from a script", () => {
	it("makes a named link joining a group, lists it, reads it again and revokes it", async () => {
		const team = await w.placeWithAgents("Invites", "admin");
		const answer = await w.script(`
			const ws = (name) => tools["pi__things__workspace__" + name];
			const { group } = await ws("make_group")({ workspace: "${team}", name: "Readers" });
			const made = await ws("invite")({ workspace: "${team}", role: "viewer", note: "for Kim", uses: 2, group });
			const listed = await ws("invites")({ workspace: "${team}" });
			const again = await ws("invite_link")({ workspace: "${team}", invite: made.invite });
			const preview = await ws("preview_invite")({ workspace: "${team}" });
			await ws("revoke_invite")({ workspace: "${team}", invite: made.invite, removePeople: false });
			const gone = await ws("invite_link")({ workspace: "${team}", invite: made.invite });
			return { group, made, listed, again, preview, gone, after: await ws("invites")({ workspace: "${team}" }) };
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
		assert.deepEqual(answer.again, { url: made.url, local: true }, "the same address again");
		assert.deepEqual(answer.preview, { machines: [] }, "no machine outside a session");
		assert.deepEqual([answer.gone, answer.after], [{ url: null }, { rows: [] }], "revoked: gone");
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
