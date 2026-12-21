// The agents' `move` and `preview-move` tools (`move-tool.ts`) on a real session's worker with a faux model, called
// from scripts, the agents Admin of what moves (a move needs Share on it, beside Move where it is and in `to`): a place
// (the places test plugin's workspace) moved from one place where the agents are Editors into another, its report read
// first and answered again by the move (a document and a person that came only from the old place); the agents' own
// session moved into a place, their work going on after it; a document a person made at a place the agents are Admin
// of moved into another. Each call's details carry the name read before the move. Refused: no Move in `to` (for a
// workspace and a thing), no Move where it is, a `to` or a workspace they have no role in (one refusal, existing or
// not), a thing they can't reach (one refusal, also one named with a place it doesn't live at), a workspace or a thing
// they aren't Admin of (in their words, for the move and its preview), a move into itself (the
// move's own check, through the report), and a call naming neither `workspace` nor `thing`. Mutation rules: `test/things/mutations.ts` (`MOVE`).

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, sessionOf, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner as machineOwner,
	Place,
	person,
	TEST_MODEL_PROVIDER,
	TEST_PLACES,
	type TestHarness,
	type TestServer,
	type TestThings,
	testHarness,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall, withChordHost } from "@earendil-works/pi-roam/v1/worker";
import { MOVE_TOOL } from "../move-card.ts";
import { thingsExtension } from "./world.ts";

/** The markdown documents plugin's folder: the documents a move takes or carries. */
const DOCUMENTS = fileURLToPath(new URL("../../markdown-documents/", import.meta.url));

let t: TestServer;
let h: TestHarness;
let owner: Awaited<ReturnType<typeof machineOwner>>;
let pi: WorkspaceId;
let store: TestThings;

before(async () => {
	t = await testServer({ plugins: [TEST_PLACES, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	h = await testHarness(t, { plugins: [DOCUMENTS, TEST_PLACES] }, context);
	pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	store = await thingsStore(t.host, context);
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

const by = () => ({ kind: "person", person: owner.person }) as const;

/** Harness `harness`'s session's agents as a party. */
const agentsOf = (harness: TestHarness) => ({ kind: "agent", session: sessionOf(harness.workspace) }) as const;

/** A place named `name` right below `parent`, made by the owner. */
const place = (parent: WorkspaceId, name: string) =>
	t.host.root(
		async (ctx) =>
			(await makeWorkspace(await ctx.get(Things, {}), Place, { workspace: parent, name, input: {}, by: by() }, ctx))
				.workspace,
		context,
	);

/** Gives harness `harness`'s agents role `role` at `workspace`. */
const give = (workspace: WorkspaceId, role: "admin" | "editor" | "viewer", harness: TestHarness = h) =>
	store.setRole({ workspace, party: agentsOf(harness), role, source: by(), by: by() }, context);

/** A place right below Pi where the session's agents have role `role`. */
async function placeWithAgents(name: string, role: "admin" | "editor" | "viewer"): Promise<WorkspaceId> {
	const made = await place(pi, name);
	await give(made, role);
	return made;
}

/** A document named `name` made by the owner in `workspace`. */
const ownersDocument = (workspace: WorkspaceId, name: string) =>
	t.host.root(
		async (ctx) =>
			(await makeThing(await ctx.get(Things, {}), DocumentKind, { workspace, name, input: {}, by: by() }, ctx))
				.thing,
		context,
	);

/** The workspace `workspace` lives right below now. */
const parentOf = async (workspace: WorkspaceId) => (await store.workspace(workspace, context))?.parent;

/** The workspace thing `thing` lives in now. */
const homeOf = async (thing: ThingId) => (await store.placeOf(thing, context))?.workspace;

/** Runs `code` as a script of `harness`'s agents' next turn: its result's JSON value. */
async function script(code: string, harness: TestHarness = h): Promise<Record<string, unknown>> {
	harness.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("ok")]),
	]);
	assert.equal((await harness.ask("go", context)).status, "done");
	const { isError, text } = harness
		.results()
		.filter(({ tool }) => tool === "codemode")
		.at(-1)!;
	assert.equal(isError, false, text);
	return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
}

describe("move from a script", () => {
	it("moves a place into another, reading first what it takes, and answers what it took", async () => {
		const from = await placeWithAgents("From", "editor");
		const into = await placeWithAgents("Into", "editor");
		const moved = await place(from, "Moved");
		await give(moved, "admin");
		await ownersDocument(from, "Lost");
		const bob = await person(t, { name: "Bob", in: [from] }, context);
		const answers = await script(`
			const preview = await tools.pi__things__workspace__preview_move({ workspace: "${moved}", to: "${into}" });
			const move = await tools.pi__things__workspace__move({ workspace: "${moved}", to: "${into}" });
			return { preview, move };
		`);
		const preview = answers.preview as Record<string, unknown>;
		const lost = preview.things as { readonly name: string; readonly kind: string }[];
		const parties = preview.parties as { readonly name: string }[];
		assert.deepEqual(
			lost.map(({ name, kind }) => ({ name, kind })),
			[{ name: "Lost", kind: "pi__markdown_documents__document" }],
			"the document at From is lost",
		);
		assert.equal(
			parties.length + (preview.unseenParties as number),
			1,
			`${bob.name}, present only through From, loses it`,
		);
		assert.deepEqual(
			answers.move,
			{ moved: true, report: { ...preview, groupUses: { roles: 0, invites: 0 } } },
			"the move answers the report it read, its group uses the commit's count",
		);
		assert.equal(await parentOf(moved), into);
	});

	it("moves its own session into a place, and its work goes on", async () => {
		const own = await testHarness(t, { plugins: [TEST_PLACES] }, context);
		try {
			const project = await place(pi, "Project");
			// Move at the session's parent (Pi) and in the place, as an Admin's agents would have, and Admin of the
			// session: a move changes who gets it, so its agents, Editors in it, may not move it.
			await give(pi, "editor", own);
			await give(project, "editor", own);
			await give(own.workspace, "admin", own);
			const moved = await script(
				`return await tools.pi__things__workspace__move({ workspace: "${own.workspace}", to: "${project}" });`,
				own,
			);
			assert.equal(moved.moved, true);
			assert.equal(await parentOf(own.workspace), project);
			const after = await script(
				`return { rows: (await tools.pi__things__workspace__workspaces({})).length };`,
				own,
			);
			assert.ok((after.rows as number) > 0, "the agents work on after the move");
		} finally {
			await own.close(context);
		}
	});

	it("moves a document a person made at a place they are Admin of into another place", async () => {
		const shelf = await placeWithAgents("Shelf", "editor");
		const desk = await placeWithAgents("Desk", "admin");
		const plan = await ownersDocument(desk, "Plan");
		const answer = await script(
			`return await tools.pi__things__workspace__move({ thing: "${plan}", to: "${shelf}" });`,
		);
		assert.deepEqual(answer, { moved: true });
		assert.equal(await homeOf(plan), shelf);
	});

	it("writes the moved thing's and place's names, read before, as the calls' details", async () => {
		const shelf = await placeWithAgents("Cupboard", "editor");
		const crate = await place(shelf, "Crate");
		await give(crate, "admin");
		const box = await placeWithAgents("Box", "editor");
		const note = await ownersDocument(await placeWithAgents("Drawer", "admin"), "Note");
		const extension = await thingsExtension(h.host, context);
		const tool = extension.tools!.find(({ name }) => name === MOVE_TOOL)!;
		const written: unknown[] = [];
		// The one part of a tool call's api `move` uses: its details.
		const api = {
			details: async (value: unknown) => {
				written.push(value);
			},
		};
		const run = (args: Record<string, unknown>) =>
			tool.execute(args as never, api as never, withChordHost(h.host, context));
		await run({ thing: note, to: shelf });
		await run({ workspace: crate, to: box });
		assert.deepEqual(written, [
			{ name: "Note", moved: "thing" },
			{ name: "Crate", moved: "workspace" },
		]);
	});

	it("refuses no Move in `to` or where it is, what it can't reach, a move into itself, and a call not naming one", async () => {
		const outer = await placeWithAgents("Outer", "editor");
		const mine = await place(outer, "Mine");
		// Admin of Mine and what is below it, so the moves of them are refused for their other reasons alone.
		await give(mine, "admin");
		const inner = await place(mine, "Inner");
		const viewed = await placeWithAgents("Viewed", "viewer");
		const below = await place(viewed, "Below");
		const there = await ownersDocument(viewed, "There");
		const unseen = await place(pi, "Unseen");
		const elsewhere = await ownersDocument(unseen, "Elsewhere");
		const doc = await ownersDocument(h.workspace, "Doc");
		// An Editor's in Outer, with Move there and in Mine: not its Admin.
		const plain = await place(outer, "Plain");
		const why = await script(`
			const why = (call) => call.then(() => "moved", (e) => e.message);
			const move = tools.pi__things__workspace__move;
			return {
				placeNoMoveTo: await why(move({ workspace: "${inner}", to: "${viewed}" })),
				previewNoMoveTo: await why(tools.pi__things__workspace__preview_move({ workspace: "${inner}", to: "${viewed}" })),
				thingNoMoveTo: await why(move({ thing: "${doc}", to: "${viewed}" })),
				placeNoMove: await why(move({ workspace: "${below}", to: "${mine}" })),
				thingNoMove: await why(move({ thing: "${there}", to: "${mine}" })),
				toAway: await why(move({ workspace: "${inner}", to: "${unseen}" })),
				toGone: await why(move({ workspace: "${inner}", to: "w_nothing" })),
				placeAway: await why(move({ workspace: "${unseen}", to: "${mine}" })),
				thingAway: await why(move({ thing: "${elsewhere}", to: "${mine}" })),
				thingGone: await why(move({ thing: "t_nothing", to: "${mine}" })),
				placeNotAdmin: await why(move({ workspace: "${plain}", to: "${mine}" })),
				previewNotAdmin: await why(tools.pi__things__workspace__preview_move({ workspace: "${plain}", to: "${mine}" })),
				thingNotAdmin: await why(move({ thing: "${doc}", to: "${mine}" })),
				intoItself: await why(move({ workspace: "${mine}", to: "${inner}" })),
				neither: await why(move({ to: "${mine}" })),
				elsewhere: await why(move({ workspace: "${inner}", thing: "${doc}", to: "${mine}" })),
			};
		`);
		const noMoveTo = (target: string) =>
			`you may not move ${target} into ${viewed}: your role there gives no Move (pi__things__workspace__ask_elevation asks for Admin for your session or a place above it)`;
		assert.deepEqual(
			[why.placeNoMoveTo, why.previewNoMoveTo, why.thingNoMoveTo],
			[noMoveTo(inner), noMoveTo(inner), noMoveTo(doc)],
			"no Move in `to` refused",
		);
		const noMove = (target: string) =>
			`you may not move ${target}: your role where it lives gives no Move (pi__things__workspace__ask_elevation asks for Admin for your session or a place above it)`;
		assert.deepEqual([why.placeNoMove, why.thingNoMove], [noMove(below), noMove(there)], "no Move where it is");
		const noPlace = (workspace: string) =>
			`${workspace} is no place you have a role in (pi__things__workspace__workspaces lists them; pi__things__workspace__ask_elevation asks for Admin for your session or a place above it)`;
		assert.deepEqual(
			[why.toAway, why.toGone, why.placeAway],
			[noPlace(unseen), noPlace("w_nothing"), noPlace(unseen)],
			"a place without a role is one refusal",
		);
		assert.match(String(why.thingAway), new RegExp(`^${elsewhere} is no thing living at a place that you can reach`));
		assert.equal(why.thingGone, String(why.thingAway).replace(elsewhere, "t_nothing"));
		const notAdmin = (target: string) =>
			`you may not move ${target}: you aren't its Admin, and a move changes who gets it, as sharing does (pi__things__workspace__ask_elevation asks for Admin for your session or a place above it)`;
		assert.deepEqual(
			[why.placeNotAdmin, why.previewNotAdmin, why.thingNotAdmin],
			[notAdmin(plain), notAdmin(plain), notAdmin(doc)],
			"not Admin of what moves: refused in their words",
		);
		assert.match(String(why.intoItself), /can't move into itself or below it/);
		assert.match(String(why.neither), /^give `to` and `workspace`/, "neither a place nor a thing");
		assert.match(
			String(why.elsewhere),
			new RegExp(`^${doc} is no thing living in ${inner} that you can reach`),
			"a thing named with a place it doesn't live at: the one refusal",
		);
		assert.deepEqual(
			[
				await parentOf(inner),
				await parentOf(below),
				await parentOf(mine),
				await parentOf(plain),
				await homeOf(doc),
				await homeOf(there),
			],
			[mine, viewed, outer, outer, h.workspace, viewed],
		);
	});
});
