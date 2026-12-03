// The session's own view and the extension points' one entry per name (ERNDL-1267 tests 12, 13 and 15): a session opens
// in `transcript.session` (`?view=transcript.session`, with the chrome): its transcript above its composer, an answer's
// Quote into it for a reader who may write and none for one who may not (Super Admin's tab comes with ERNDL-1274,
// which builds Super Admin); a second plugin's card for a tool name and renderer for an entry kind are reported, the
// first by plugin name kept.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	MyMarks,
	type P4Principal,
	ReadAt,
	type Source,
	until,
	Workspace,
} from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, openPage, PHONE } from "@earendil-works/p4/v1/testing";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";
import { TranscriptProbe } from "../../../test/plugins/transcript-probe/contract.ts";
import { within } from "../../../test/until.ts";
import { AgentStore } from "../../sessions/store.ts";
import { ThingsStore } from "../../things/contract.server.ts";
import { pageWorld } from "../../things/test/page-world.ts";
import { pathTo } from "../../things/test/test-app-page.ts";

const PROBE = fileURLToPath(new URL("../../../test/plugins/transcript-probe/", import.meta.url));
const SECOND = fileURLToPath(new URL("../../../test/plugins/transcript-probe-second/", import.meta.url));
/** A test plugin that writes an answer, without a page root (the probe's would replace the chrome's pages). */
const ANSWER = fileURLToPath(new URL("../../../test/plugins/transcript-answer/", import.meta.url));

/** Who makes the sessions: the test. */
const BY: Source = { kind: "plugin", plugin: "test" };

describe("the session's own view", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [PHONE, DESKTOP]) {
		it(`opens for ?view=transcript.session (${viewport.phone ? "phone" : "desktop"})`, async () => {
			let pi = "";
			let session = "";
			const page = await openPage(
				{
					plugins: [ANSWER],
					viewport,
					colorScheme: viewport.phone ? "dark" : "light",
					as: (server, ctx) =>
						server.host.root(async (rctx) => {
							const store = await rctx.get(ThingsStore, {});
							pi = (await store.workspaces.children.page({ parent: "" }, 1, ctx)).items[0]!.workspace;
							const person = await store.createPerson({ name: "Anna", madeBy: BY }, ctx);
							await store.putParty({ workspace: pi, party: { kind: "person", person }, source: BY }, ctx);
							session = await store.makeWorkspace(
								{ kind: "sessions.session", workspace: pi, name: "Deploy fix", input: {}, by: BY },
								ctx,
							);
							return { kind: "person", id: person, name: "Anna" } as const;
						}, ctx),
				},
				context,
			);
			try {
				await page.open(pathTo([pi, session], "?view=transcript.session"));
				await page.browser.wait(`document.querySelector("[data-transcript-session] [data-composer]") !== null`);
				await page.browser.wait(
					`document.querySelector("[data-transcript-session] [data-transcript-edge='start']") !== null`,
				);
				// Astra, round 2 (must 5) and Opus (should 4): the view's own host gave its answers no Quote.
				await page.server.host.root(
					async (ctx) =>
						(await ctx.get(TranscriptAnswer, { session })).answer({ text: "A finished answer." }, ctx),
					context,
				);
				await page.browser.wait(
					`document.querySelector("[data-transcript-session] [data-transcript-quote]") !== null`,
				);
				await page.browser.click("[data-transcript-quote]");
				await page.browser.wait(
					`document.querySelector("[data-transcript-session] [data-message]")?.textContent.includes("> A finished answer.")`,
				);
				// A reader who may not write gets no composer, and no Quote.
				await page.server.host.root(async (rctx) => {
					const store = await rctx.get(ThingsStore, {});
					const agent = (await rctx.get(AgentStore, {})).agents;
					const [row] = (await agent.ofSession.page({ session }, 1, rctx)).items;
					await store.setTicks(
						{
							source: BY,
							ticks: [
								{
									workspace: session,
									thing: row!.agent,
									party: { kind: "everyone" },
									tick: "send",
									gives: false,
								},
							],
						},
						rctx,
					);
				}, context);
				await page.browser.wait(`document.querySelector("[data-transcript-session] [data-composer]") === null`);
				await page.browser.wait(
					`document.querySelector("[data-transcript-session] [data-transcript-quote]") === null`,
				);
				assert.deepEqual(page.browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}
});

// What shows a session marks it read (ERNDL-1267 test 13b, with ERNDL-1276's `ReadAt`): the view writes the reader's
// read mark with the newest answer the transcript reports shown; a page opened again reports an answer lower than one
// another device read, and the mark stays (`mark-read.test.ts` pins the refusal taken as done).
describe("the session's own view marks it read", { skip: BROWSER_SKIP }, () => {
	it("writes the reader's ReadAt with the newest answer shown, again after a page opened anew reported a lower one", async () => {
		let pi = "";
		let session = "";
		let anna: Extract<P4Principal, { kind: "person" }> | undefined;
		const page = await openPage(
			{
				plugins: [ANSWER],
				viewport: DESKTOP,
				as: (server, ctx) =>
					server.host.root(async (rctx) => {
						const store = await rctx.get(ThingsStore, {});
						pi = (await store.workspaces.children.page({ parent: "" }, 1, ctx)).items[0]!.workspace;
						const person = await store.createPerson({ name: "Anna", madeBy: BY }, ctx);
						await store.putParty({ workspace: pi, party: { kind: "person", person }, source: BY }, ctx);
						session = await store.makeWorkspace(
							{ kind: "sessions.session", workspace: pi, name: "Deploy fix", input: {}, by: BY },
							ctx,
						);
						anna = { kind: "person", id: person, name: "Anna" };
						return anna;
					}, ctx),
			},
			context,
		);
		const asAnna = <T>(fn: (ctx: Ctx<P4Principal>) => Promise<T>) =>
			page.server.host.root(fn, context, { principal: anna! });
		const answer = (text: string, at: number) =>
			page.server.host.root(
				async (ctx) => (await ctx.get(TranscriptAnswer, { session })).answer({ text, at }, ctx),
				context,
			);
		/** Waits until Anna's read mark on the session, as her row in Pi's children carries it, is `value`. */
		const markBecomes = (value: number) =>
			asAnna(async (ctx) => {
				const pis = await ctx.get(Workspace, { workspace: pi }, { readyTimeout: 500 });
				(await pis.children.watch(ctx)).start(async () => {});
				await until(
					pis.children,
					(list) => {
						const row = list?.rows.find((each) => each.id === session);
						return row?.presence.kind === "present" && row.presence.marks[ReadAt.name] === value;
					},
					within(`the read mark at ${value}`, ctx),
				);
			});
		try {
			const view = pathTo([pi, session], "?view=transcript.session");
			await page.open(view);
			await page.browser.wait(`document.querySelector("[data-transcript-session] [data-composer]") !== null`);
			await answer("The first answer.", 1_000_000);
			await markBecomes(1_000_000);
			// Another device read further; this page, opened again, reports the first answer, which is lower.
			await asAnna(async (ctx) =>
				(await ctx.get(MyMarks, {}, { readyTimeout: 500 })).set(
					{ workspace: session, row: session, mark: ReadAt.name, value: 5_000_000 },
					ctx,
				),
			);
			await page.open(view);
			await page.browser.wait(`document.body.textContent.includes("The first answer.")`);
			// A newer answer: once its mark is stored, the lower report before it was answered too.
			await answer("A newer answer.", 9_000_000);
			await markBecomes(9_000_000);
			// The lower report (made before the newer answer) was taken as done: no error above the transcript.
			assert.equal(
				await page.browser.evaluate<boolean>(
					`document.querySelector("[data-transcript-session] [data-notice]") === null`,
				),
				true,
			);
			assert.deepEqual(page.browser.errors, []);
			assert.deepEqual(page.server.errors, []);
		} finally {
			await page.close(context);
		}
	});
});

describe("one card per tool name, one renderer per entry kind", { skip: BROWSER_SKIP }, () => {
	it("keeps the first by plugin name and reports the second", async () => {
		const world = await pageWorld({ plugins: [PROBE, SECOND], viewport: DESKTOP });
		try {
			const session = await world.store((store, ctx) =>
				store.makeWorkspace(
					{ kind: "sessions.session", workspace: world.team, name: "Twice", input: {}, by: BY },
					ctx,
				),
			);
			await world.page.server.host.root(async (ctx) => {
				const probe = await ctx.get(TranscriptProbe, { session });
				await probe.note({ from: "Leo", text: "hi" }, ctx);
				await probe.call({ tool: "probe_tool", what: "it", result: "ok" }, ctx);
			}, context);
			await world.page.open(`/probe?session=${session}`);
			await world.shows("[data-probe-note]");
			await world.page.browser.click(`[data-transcript-activity]`);
			await world.shows("[data-probe-result]");
			assert.equal(await world.gone("[data-second-note]"), true);
			assert.equal(await world.gone("[data-second-result]"), true);
			// The page's host reports each conflict once: the tool card's and the renderer's.
			assert.deepEqual(world.page.browser.errors, [
				"chord page: Object { kind: host, error: Object }",
				"chord page: Object { kind: host, error: Object }",
			]);
		} finally {
			await world.close();
		}
	});
});
