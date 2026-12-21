// The agents' hide tools (`hide-tools.ts`) on a real session's worker with a faux model, called from scripts: at a
// place where the agents are Admin, a document coming down from Pi is hidden there (`things` marks its row hidden) and
// shown again, and another place made quiet (everything from above hidden) and shown again. Refused: hiding in their own
// session (Editor of it: Hide is Admin's, for agents) and at a place where they are Editor. Mutation rules:
// `test/things/mutations.ts` (`SHARE_TOOLS`: the tick a place gives, `place-with.ts`).

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type ThingId } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { type ShareWorld, shareWorld } from "./share-world.ts";

let w: ShareWorld;
let plan: ThingId;

before(async () => {
	w = await shareWorld();
	plan = await w.t.host.root(
		async (ctx) =>
			(
				await makeThing(
					await ctx.get(Things, {}),
					DocumentKind,
					{ workspace: w.pi, name: "Plan", input: {}, by: w.by() },
					ctx,
				)
			).thing,
		context,
	);
});

after(() => w?.close());

describe("hiding from a script", () => {
	it("hides a thing from above at a place and shows it again; makes a place quiet and shows things again", async () => {
		const team = await w.placeWithAgents("Hiding", "admin");
		const quiet = await w.placeWithAgents("Quiet", "admin");
		const answer = await w.script(`
			const ws = (name) => tools["pi__things__workspace__" + name];
			const state = async (workspace) => {
				const row = (await ws("things")({ workspace })).find((each) => each.thing === "${plan}");
				return row === undefined ? "absent" : row.hidden === true ? "hidden" : "shown";
			};
			const seen = [];
			await ws("hide")({ workspace: "${team}", thing: "${plan}", shown: false });
			seen.push(await state("${team}"));
			await ws("hide")({ workspace: "${team}", thing: "${plan}", shown: true });
			seen.push(await state("${team}"));
			await ws("show_things")({ workspace: "${quiet}", shown: false });
			seen.push(await state("${quiet}"));
			await ws("show_things")({ workspace: "${quiet}", shown: true });
			seen.push(await state("${quiet}"));
			return { seen };
		`);
		assert.deepEqual(answer.seen, ["hidden", "shown", "hidden", "shown"], "hidden, shown, quiet, shown");
	});

	it("refuses hiding in its own session and where it is Editor", async () => {
		const edited = await w.placeWithAgents("Unhidden", "editor");
		const why = await w.script(`
			const why = (call) => call.then(() => "done", (e) => e.message);
			const ws = (name) => tools["pi__things__workspace__" + name];
			return {
				own: await why(ws("hide")({ thing: "${plan}", shown: false })),
				edited: await why(ws("show_things")({ workspace: "${edited}", shown: false })),
			};
		`);
		const noHide = (at: string) =>
			`you may not hide things at ${at}: your role there gives no Hide (Admin, for agents) (ask a person for that ` +
			"role there; pi__things__workspace__ask_elevation asks for Admin for your session or a place above it)";
		assert.deepEqual(why, { own: noHide(w.h.workspace), edited: noHide(edited) });
	});
});
