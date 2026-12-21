// The agents' Share tools (`share-tools.ts`) on a real session's worker with a faux model, called from scripts: at a
// place where the agents are Admin they find a person (`candidates`), give them a role (`set_role`) and read it back
// (`roles`); a rung and a plugin role sent at once in one script both hold, and the plugin role stays through a later
// rung change; `unset_role` brings the role from above back; `preview_private` names who Private would stop, and
// `set_private` stops them. Refused: every Share tool at a place where the agents are Editor (no Share; `roles` still
// reads there, without `offered`), in their own session (Editor of it), and at a place they have no role in (one
// refusal, existing or not). Mutation rules: `test/things/mutations.ts` (`SHARE_TOOLS`).

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { KitKind } from "../../../test/plugins/agent-kit/contract.ts";
import { OPERATOR, type ShareWorld, shareWorld } from "./share-world.ts";

let w: ShareWorld;

before(async () => {
	w = await shareWorld();
});

after(() => w?.close());

/** A role row as `roles` answers it, by the keys a case compares. */
type RoleRow = { party: unknown; role: string; extras: string[]; from: WorkspaceId | null; here: boolean };

/** A party as a script answers it, by the keys a case compares. */
type AnyParty = { kind: string; person?: string; session?: string; group?: string };

/** The row of `party` among `roles`' (or `preview_private`'s) rows. */
function rowOf(answer: unknown, party: AnyParty): RoleRow | undefined {
	const rows = (answer as { rows: RoleRow[] }).rows;
	return rows.find(({ party: each }) => {
		const row = each as AnyParty;
		return row.kind === party.kind && row.person === party.person && row.session === party.session;
	});
}

describe("Share from a script", () => {
	it("finds a person, gives them a role where the agents are Admin, and reads it back", async () => {
		const team = await w.placeWithAgents("Team", "admin");
		const kim = await w.someone("Kim Share", team);
		const answer = await w.script(`
			const found = await tools.pi__things__workspace__candidates({ workspace: "${team}", query: "Kim Share" });
			const party = found.rows.find((row) => row.party.kind === "person").party;
			const set = await tools.pi__things__workspace__set_role({ workspace: "${team}", party, role: "editor" });
			return { found: found.rows.map((row) => row.name), set, roles: await tools.pi__things__workspace__roles({ workspace: "${team}" }) };
		`);
		assert.deepEqual(answer.found, ["Kim Share"], "candidates finds Kim by her name");
		assert.deepEqual(answer.set, {});
		const kimsRow = rowOf(answer.roles, { kind: "person", person: kim.person });
		assert.deepEqual(
			[kimsRow?.role, kimsRow?.here, kimsRow?.from],
			["editor", true, null],
			"Kim is Editor by her own row at Team",
		);
		assert.deepEqual(
			(answer.roles as { offered?: unknown }).offered,
			{ people: [], agents: [] },
			"no plugin role offered at Team",
		);
	});

	it("keeps both of a rung and a plugin role sent at once, and the plugin role through a later rung change", async () => {
		const team = await w.placeWithAgents("Kits", "admin");
		const kit = await w.t.host.root(
			async (ctx) =>
				(
					await makeThing(
						await ctx.get(Things, {}),
						KitKind,
						{ workspace: team, name: "Kit", input: {}, by: w.by() },
						ctx,
					)
				).thing,
			context,
		);
		const other = { kind: "agent", session: sessionOf(await w.otherSession(team, "viewer")) };
		const party = JSON.stringify(other);
		const answer = await w.script(`
			const offered = (await tools.pi__things__workspace__roles({ workspace: "${team}" })).offered;
			const onKit = (await tools.pi__things__workspace__roles({ workspace: "${team}", thing: "${kit}" })).offered;
			await Promise.all([
				tools.pi__things__workspace__set_role({ workspace: "${team}", party: ${party}, role: "participant" }),
				tools.pi__things__workspace__set_role_extra({ workspace: "${team}", party: ${party}, extra: "${OPERATOR}", on: true }),
			]);
			const both = await tools.pi__things__workspace__roles({ workspace: "${team}" });
			await tools.pi__things__workspace__set_role({ workspace: "${team}", party: ${party}, role: "editor" });
			return { offered, onKit, both, later: await tools.pi__things__workspace__roles({ workspace: "${team}" }) };
		`);
		assert.deepEqual(answer.offered, { people: [], agents: [OPERATOR] }, "the kit offers Operator to agents");
		assert.deepEqual(answer.onKit, { people: [], agents: [OPERATOR] }, "and on the kit itself, its kind's");
		assert.deepEqual(
			[rowOf(answer.both, other)?.role, rowOf(answer.both, other)?.extras],
			["participant", [OPERATOR]],
			"the rung and the plugin role both hold",
		);
		assert.deepEqual(
			[rowOf(answer.later, other)?.role, rowOf(answer.later, other)?.extras],
			["editor", [OPERATOR]],
			"Operator kept through the rung change",
		);
	});

	it("brings the role from above back with unset_role, and stops it with Private after its preview", async () => {
		const team = await w.placeWithAgents("Crew", "admin");
		const below = await w.place("Below", team);
		const leo = await w.someone("Leo Share", team, "viewer");
		const party = JSON.stringify({ kind: "person", person: leo.person });
		const answer = await w.script(`
			await tools.pi__things__workspace__set_role({ workspace: "${below}", party: ${party}, role: "editor" });
			await tools.pi__things__workspace__unset_role({ workspace: "${below}", party: ${party} });
			const back = await tools.pi__things__workspace__roles({ workspace: "${below}" });
			const preview = await tools.pi__things__workspace__preview_private({ workspace: "${below}" });
			await tools.pi__things__workspace__set_private({ workspace: "${below}", private: true });
			return { back, preview, after: await tools.pi__things__workspace__roles({ workspace: "${below}" }) };
		`);
		const leos = { kind: "person", person: leo.person };
		assert.deepEqual(
			[rowOf(answer.back, leos)?.role, rowOf(answer.back, leos)?.from],
			["viewer", team],
			"Leo is Viewer from Crew again",
		);
		assert.equal(rowOf(answer.preview, leos)?.role, "viewer", "Private would stop Leo");
		assert.equal(rowOf(answer.after, leos), undefined, "Private stopped Leo's role from above");
	});

	it("refuses a group a place manages on a thing living above it, naming no place but those given", async () => {
		const team = await w.placeWithAgents("Homes", "admin");
		const child = await w.place("Rooms", team);
		const plan = await w.t.host.root(
			async (ctx) =>
				(
					await makeThing(
						await ctx.get(Things, {}),
						DocumentKind,
						{ workspace: team, name: "Plan", input: {}, by: w.by() },
						ctx,
					)
				).thing,
			context,
		);
		const crew = await w.store.makeWorkspaceGroup({ workspace: child, name: "Crew" }, context);
		const why = await w.script(`
			const party = { kind: "group", group: "${crew}" };
			return { why: await tools.pi__things__workspace__set_role({ workspace: "${child}", thing: "${plan}", party, role: "viewer" }).then(() => "set", (e) => e.message) };
		`);
		assert.equal(why.why, `things: group/${crew} is managed by another workspace: not usable there`);
		assert.ok(!String(why.why).includes(team), "the plan's home goes unnamed");
	});

	it("refuses Share where the agents are Editor, in their own session, and where they have no role", async () => {
		const edited = await w.placeWithAgents("Edited", "editor");
		const unseen = await w.place("Unseen");
		const kim = await w.someone("Kim Refused", edited);
		const party = JSON.stringify({ kind: "person", person: kim.person });
		const why = await w.script(`
			const why = (call) => call.then(() => "done", (e) => e.message);
			const ws = (name) => tools["pi__things__workspace__" + name];
			const roles = await ws("roles")({ workspace: "${edited}" });
			return {
				offered: "offered" in roles,
				setRole: await why(ws("set_role")({ workspace: "${edited}", party: ${party}, role: "viewer" })),
				candidates: await why(ws("candidates")({ workspace: "${edited}" })),
				own: await why(ws("set_role")({ party: ${party}, role: "viewer" })),
				away: await why(ws("roles")({ workspace: "${unseen}" })),
				gone: await why(ws("roles")({ workspace: "w_nothing" })),
			};
		`);
		const noShare = (at: WorkspaceId, doing: string) =>
			`you may not ${doing} at ${at}: your role there gives no Share (Admin) (ask a person for that role there; ` +
			"pi__things__workspace__ask_elevation asks for Admin for your session or a place above it)";
		assert.equal(why.offered, false, "no plugin roles offered without Share");
		assert.deepEqual(
			[why.setRole, why.candidates, why.own],
			[noShare(edited, "give roles"), noShare(edited, "give roles"), noShare(w.h.workspace, "give roles")],
			"refused without Share, naming it",
		);
		assert.equal(
			why.away,
			`${unseen} is no place you have a role in (pi__things__workspace__workspaces lists them; pi__things__workspace__ask_elevation asks for Admin for your session or a place above it)`,
		);
		assert.equal(why.gone, String(why.away).replace(unseen, "w_nothing"));
	});
});
