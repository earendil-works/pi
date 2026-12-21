// The agents' `archive` and `restore` tools (`archive-tool.ts`) on a real session's worker with a faux model, called
// from scripts: a place the agents made where they are Editors is archived (`{ archived: true }`) and restored by its id
// alone (`{ restored: true }`); each call's details carry the name read before the write. Refused: archiving their own
// session (naming the sessions plugin's tool) or a place above it (Pi), a place where their role at the parent gives no Move (Viewer), and one they have no
// role in (one refusal, existing or not); restoring one that is live, inside an archived one, gone or never theirs (one
// refusal for every case), and one whose parent gives them no Move. `archived` lists what a restore brings back below a
// place, the newest first, a page of 50 at a time (`next`), and no place they have no role in (one on the way to theirs
// included). Mutation rules:
// `test/mutations.ts` (`ARCHIVE`).

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner as machineOwner,
	Place,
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
import { ARCHIVE_TOOL, RESTORE_TOOL } from "../archive-card.ts";
import { thingsExtension } from "./world.ts";

let t: TestServer;
let h: TestHarness;
let owner: Awaited<ReturnType<typeof machineOwner>>;
let pi: WorkspaceId;
let store: TestThings;

before(async () => {
	t = await testServer({ plugins: [TEST_PLACES, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	h = await testHarness(t, { plugins: [TEST_PLACES] }, context);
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

/** The session's agents as a party. */
const agents = () => ({ kind: "agent", session: sessionOf(h.workspace) }) as const;

/** A place named `name` right below `parent`, made by the owner. */
const place = (parent: WorkspaceId, name: string) =>
	t.host.root(
		async (ctx) =>
			(await makeWorkspace(await ctx.get(Things, {}), Place, { workspace: parent, name, input: {}, by: by() }, ctx))
				.workspace,
		context,
	);

/** A place right below Pi where the session's agents have role `role`. */
async function placeWithAgents(name: string, role: "editor" | "viewer"): Promise<WorkspaceId> {
	const made = await place(pi, name);
	await store.setRole({ workspace: made, party: agents(), role, source: by(), by: by() }, context);
	return made;
}

/** Archives or restores `workspace`, right below `parent`, as the owner's server code. */
const setArchived = (parent: WorkspaceId, workspace: WorkspaceId, archived: boolean) =>
	store.setArchived({ parent, workspace, archived }, context);

/** Whether `workspace` is archived now. */
const archived = (workspace: WorkspaceId) =>
	t.host.root(
		async (ctx) => (await (await ctx.get(Things, {})).archivedOf({ workspaces: [workspace] }, ctx))[0]!.archived,
		context,
	);

/** Runs `code` as a script of the agents' next turn: its result's JSON value. */
async function script(code: string): Promise<Record<string, unknown>> {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("ok")]),
	]);
	assert.equal((await h.ask("go", context)).status, "done");
	const { isError, text } = h
		.results()
		.filter(({ tool }) => tool === "codemode")
		.at(-1)!;
	assert.equal(isError, false, text);
	return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
}

describe("archive and restore from a script", () => {
	it("archives a place the agents made, then restores it by its id alone", async () => {
		const team = await placeWithAgents("Team", "editor");
		const made = await script(`
			const { workspace } = await tools.pi__test_places__place__make({ workspace: "${team}", name: "Scratch" });
			return { workspace, archived: await tools.pi__things__workspace__archive({ workspace }) };
		`);
		const scratch = made.workspace as WorkspaceId;
		assert.deepEqual([made.archived, await archived(scratch)], [{ archived: true }, true]);
		const restored = await script(`return await tools.pi__things__workspace__restore({ workspace: "${scratch}" });`);
		assert.deepEqual([restored, await archived(scratch)], [{ restored: true }, false]);
	});

	it("writes the archived and restored place's name, read before, as each call's details", async () => {
		const team = await placeWithAgents("Crew", "editor");
		const plan = await place(team, "Plan");
		const extension = await thingsExtension(h.host, context);
		const written: unknown[] = [];
		// The one part of a tool call's api the tools use: its details.
		const api = {
			details: async (value: unknown) => {
				written.push(value);
			},
		};
		const run = async (name: string) => {
			const tool = extension.tools!.find((each) => each.name === name)!;
			const answer = await tool.execute({ workspace: plan } as never, api as never, withChordHost(h.host, context));
			return (answer as { structuredOutput: unknown }).structuredOutput;
		};
		assert.deepEqual(
			[await run(ARCHIVE_TOOL), await run(RESTORE_TOOL), written],
			[{ archived: true }, { restored: true }, [{ name: "Plan" }, { name: "Plan" }]],
		);
	});

	it("refuses archiving its own session, a place above, no Move, and a place it has no role in", async () => {
		const viewed = await placeWithAgents("Viewed", "viewer");
		const below = await place(viewed, "Below");
		const unseen = await place(pi, "Unseen");
		const why = await script(`
			const why = (call) => call.then(() => "archived", (e) => e.message);
			const archive = tools.pi__things__workspace__archive;
			return {
				session: await why(archive({ workspace: "${h.workspace}" })),
				pi: await why(archive({ workspace: "${pi}" })),
				noMove: await why(archive({ workspace: "${below}" })),
				away: await why(archive({ workspace: "${unseen}" })),
				gone: await why(archive({ workspace: "w_nothing" })),
			};
		`);
		assert.equal(
			why.session,
			"you can't archive your own session here: pi__sessions__session__archive archives it once your run ends",
			"archiving the own session refused, naming the sessions plugin's tool",
		);
		assert.equal(why.pi, "you can't archive your own session or a place above it", "archiving Pi refused");
		assert.match(
			String(why.noMove),
			new RegExp(`^you may not archive ${below}: your role where it lives gives no Move`),
			"archiving without Move at the parent refused",
		);
		assert.equal(
			why.away,
			`${unseen} is no place you have a role in (pi__things__workspace__workspaces lists them; pi__things__workspace__ask_elevation asks for Admin for your session or a place above it)`,
		);
		assert.equal(why.gone, String(why.away).replace(unseen, "w_nothing"));
		assert.deepEqual([await archived(below), await archived(unseen)], [false, false]);
	});

	it("refuses restoring what it can't find there, one refusal for every case, and where it has no Move", async () => {
		const team = await placeWithAgents("Ops", "editor");
		const live = await place(team, "Live");
		const old = await place(team, "Old");
		const inside = await place(old, "Inside");
		await setArchived(old, inside, true);
		await setArchived(team, old, true);
		const unseen = await place(pi, "Hidden");
		const away = await place(unseen, "Away");
		await setArchived(unseen, away, true);
		const viewed = await placeWithAgents("Watched", "viewer");
		const shelved = await place(viewed, "Shelved");
		await setArchived(viewed, shelved, true);
		const why = await script(`
			const why = (call) => call.then(() => "restored", (e) => e.message);
			const restore = tools.pi__things__workspace__restore;
			return {
				live: await why(restore({ workspace: "${live}" })),
				inside: await why(restore({ workspace: "${inside}" })),
				away: await why(restore({ workspace: "${away}" })),
				gone: await why(restore({ workspace: "w_nothing" })),
				noMove: await why(restore({ workspace: "${shelved}" })),
			};
		`);
		const none = (workspace: WorkspaceId | string) => `${workspace} is no archived workspace you can restore`;
		assert.deepEqual(
			[why.live, why.inside, why.away, why.gone],
			[none(live), none(inside), none(away), none("w_nothing")],
			"one refusal for every restore it can't find",
		);
		assert.match(
			String(why.noMove),
			new RegExp(`^you may not restore ${shelved}: your role where it lives gives no Move`),
			"restoring without Move at the parent refused",
		);
		assert.deepEqual([await archived(inside), await archived(away), await archived(shelved)], [true, true, true]);
	});
});

describe("the archived list from a script", () => {
	it("lists the archived places below a place a page at a time, the newest first; refuses a place without a role", async () => {
		const shelf = await placeWithAgents("Shelf", "editor");
		const inner = await place(shelf, "Inner");
		const made: WorkspaceId[] = [];
		for (let i = 0; i < 51; i++) made.push(await place(inner, `Old ${i}`));
		for (const workspace of made) await setArchived(inner, workspace, true);
		const unseen = await place(pi, "Elsewhere");
		// A place on the way to one of the agents' only (inert there): the list would admit it, the tool doesn't.
		const above = await place(pi, "Above");
		const within = await place(above, "Within");
		await store.setRole({ workspace: within, party: agents(), role: "editor", source: by(), by: by() }, context);
		await setArchived(above, await place(above, "Gone"), true);
		const answer = await script(`
			const archived = tools.pi__things__workspace__archived;
			const first = await archived({ workspace: "${shelf}" });
			const second = await archived({ workspace: "${shelf}", after: first.next });
			const why = (call) => call.then(() => "listed", (e) => e.message);
			return { first, second, away: await why(archived({ workspace: "${unseen}" })), inert: await why(archived({ workspace: "${above}" })) };
		`);
		type Page = { rows: { workspace: string; name: string; parent: string; kind: string }[]; next?: number };
		const first = answer.first as Page;
		const second = answer.second as Page;
		assert.deepEqual(
			[first.rows.length, first.next, second.rows.length, second.next],
			[50, 50, 1, undefined],
			"a page of 50, then the last one",
		);
		const listed = [...first.rows, ...second.rows];
		assert.deepEqual(
			listed.map(({ workspace }) => workspace),
			[...made].reverse(),
			"every archived place once, the newest first",
		);
		assert.deepEqual(
			[listed[0]!.parent, listed[0]!.kind, listed[0]!.name],
			[inner, "pi__test_places__place", "Old 50"],
			"its parent, kind and name",
		);
		assert.equal(
			answer.away,
			`${unseen} is no place you have a role in (pi__things__workspace__workspaces lists them; pi__things__workspace__ask_elevation asks for Admin for your session or a place above it)`,
		);
		assert.equal(answer.inert, String(answer.away).replace(unseen, above), "a place on the way refused alike");
	});
});
