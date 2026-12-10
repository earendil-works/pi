// The agents' `remove` tool (`remove-tool.ts`) on a real session's worker with a faux model, called from scripts: a
// notebook the agents made and one a person made in their session are deleted (their role there gives Move: Editors),
// and a place (the places test plugin's workspace) the agents made where they are Editors, each answering
// `{ removed: true }`; its details carry the name read before the remove. Refused: their own session and a place above
// it (Pi), a thing where their role gives no Move (Viewer), a thing they can't reach there or one coming down from
// above, and a workspace they have no role in (each one refusal, existing or not), and a call naming nothing. Mutation
// rules: `test/mutations.ts` (`REMOVE`).

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type Reference,
	sessionOf,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { NotesKind } from "@earendil-works/p4/v1/notes";
import { makeThing, makeWorkspace, Things } from "@earendil-works/p4/v1/server";
import {
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/p4/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall, withChordHost } from "@earendil-works/p4/v1/worker";
import { HarnessPlugins } from "@earendil-works/p4/v1/worker/harness";
import { harnessPlugin } from "../../plugins/harness/plugin.ts";
import { REMOVE_TOOL } from "../../plugins/harness/remove-card.ts";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { thingsPlugin } from "../../src/things/plugin.ts";
import { Place } from "../plugins/places/contract.ts";

/** The notes plugin's folder: its worker facet is the session's (the agents make notebooks). */
const NOTES = fileURLToPath(new URL("../../plugins/notes/", import.meta.url));
const PLACES = fileURLToPath(new URL("../plugins/places/", import.meta.url));

let t: TestServer;
let h: TestHarness;
let owner: Awaited<ReturnType<typeof machineOwner>>;
let pi: WorkspaceId;
let store: Reference<typeof ThingsStore>;

before(async () => {
	t = await testServer({ plugins: [PLACES, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	h = await testHarness(t, { plugins: [NOTES, PLACES] }, context);
	pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	store = await t.host.get(ThingsStore, {}, context);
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

/** A place right below Pi, made by the owner. */
const place = (name: string) =>
	t.host.root(
		async (ctx) =>
			(await makeWorkspace(await ctx.get(Things, {}), Place, { workspace: pi, name, input: {}, by: by() }, ctx))
				.workspace,
		context,
	);

/** A notebook named `name` made by the owner in `workspace`. */
const notebook = (workspace: WorkspaceId, name: string) =>
	t.host.root(
		async (ctx) =>
			(await makeThing(await ctx.get(Things, {}), NotesKind, { workspace, name, input: {}, by: by() }, ctx)).thing,
		context,
	);

/** Whether thing `thing` still lives anywhere. */
async function lives(thing: ThingId): Promise<boolean> {
	return (await store.things.one.page({ thing }, 1, context)).items.length > 0;
}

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

describe("remove from a script", () => {
	it("deletes a thing the agents made, one a person made in their session, and a workspace they made", async () => {
		const team = await place("Team");
		await store.setRole({ workspace: team, party: agents(), role: "editor", source: by(), by: by() }, context);
		const persons = await notebook(h.workspace, "Person's");
		const made = await script(`
			const { notebook } = await tools.pi__notes__notes__make({ name: "Agent's" });
			const { workspace } = await tools.p4_test_places__place__make({ workspace: "${team}", name: "Scratch" });
			return { notebook, workspace };
		`);
		const answers = await script(`
			const own = await tools.pi__things__workspace__remove({ thing: "${made.notebook}" });
			const persons = await tools.pi__things__workspace__remove({ thing: "${persons}", workspace: "${h.workspace}" });
			const place = await tools.pi__things__workspace__remove({ workspace: "${made.workspace}" });
			return { own, persons, place };
		`);
		const removed = { removed: true };
		assert.deepEqual(answers, { own: removed, persons: removed, place: removed });
		assert.deepEqual([await lives(made.notebook as ThingId), await lives(persons)], [false, false]);
		const below = await store.workspaces.children.page({ parent: team }, 10, context);
		assert.deepEqual(
			below.items.map((row) => row.workspace),
			[],
		);
	});

	it("writes the removed thing's name, read before, as its details", async () => {
		const plan = await notebook(h.workspace, "Plan");
		const extension = (await h.host.registry(HarnessPlugins, context)).value.get(harnessPlugin.id("things"))!.value;
		const tool = extension.tools!.find(({ name }) => name === REMOVE_TOOL)!;
		const written: unknown[] = [];
		// The one part of a tool call's api `remove` uses: its details.
		const api = {
			details: async (value: unknown) => {
				written.push(value);
			},
		};
		const answer = (await tool.execute({ thing: plan } as never, api as never, withChordHost(h.host, context))) as {
			structuredOutput: unknown;
		};
		assert.deepEqual([answer.structuredOutput, written], [{ removed: true }, [{ name: "Plan", removed: "thing" }]]);
	});

	it("refuses its own session, a place above, no Move, what it can't reach, and nothing named", async () => {
		const viewed = await place("Viewed");
		await store.setRole({ workspace: viewed, party: agents(), role: "viewer", source: by(), by: by() }, context);
		const there = await notebook(viewed, "There");
		const unseen = await place("Unseen");
		const elsewhere = await notebook(unseen, "Elsewhere");
		const above = await notebook(pi, "From above");
		const why = await script(`
			const why = (call) => call.then(() => "removed", (e) => e.message);
			const remove = tools.pi__things__workspace__remove;
			return {
				session: await why(remove({ workspace: "${h.workspace}" })),
				pi: await why(remove({ workspace: "${pi}" })),
				noMove: await why(remove({ thing: "${there}", workspace: "${viewed}" })),
				thingAway: await why(remove({ thing: "${elsewhere}" })),
				thingGone: await why(remove({ thing: "t_nothing" })),
				thingAbove: await why(remove({ thing: "${above}" })),
				placeAway: await why(remove({ workspace: "${unseen}" })),
				placeGone: await why(remove({ workspace: "w_nothing" })),
				nothing: await why(remove({})),
			};
		`);
		const own = "you can't remove your own session or a place above it";
		assert.deepEqual([why.session, why.pi], [own, own]);
		assert.match(
			String(why.noMove),
			new RegExp(`^you may not remove ${there}: your role where it lives gives no Move`),
		);
		assert.match(
			String(why.thingAway),
			new RegExp(`^${elsewhere} is no thing living in ${h.workspace} that you can reach`),
		);
		assert.equal(why.thingGone, String(why.thingAway).replace(elsewhere, "t_nothing"));
		assert.equal(why.thingAbove, String(why.thingAway).replace(elsewhere, above));
		assert.equal(
			why.placeAway,
			`${unseen} is no place you have a role in (pi__things__workspace__workspaces lists them)`,
		);
		assert.equal(why.placeGone, String(why.placeAway).replace(unseen, "w_nothing"));
		assert.match(String(why.nothing), /give `thing`/);
		assert.deepEqual([await lives(there), await lives(elsewhere), await lives(above)], [true, true, true]);
	});
});
