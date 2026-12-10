// The session's own view and the extension points' one entry per name (ERNDL-1267 tests 12, 13 and 15): a session opens
// in `pi.transcript.session` (`?view=pi.transcript.session`, with the chrome): its transcript above its composer, an
// answer's Quote into it for a reader who may write and none for one who may not, nor a composer, a swapped one
// included, also after a live revocation and a reload; a second plugin's card for a tool name and renderer for an entry kind are reported, the first by plugin name
// kept.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	MyMarks,
	type P4Principal,
	PI_WORKSPACE,
	type SessionId,
	type Source,
	sessionOf,
	until,
	Workspace,
} from "@earendil-works/p4/v1";
import { ReadAt, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { BROWSER_SKIP, DESKTOP, ids, type OpenedPage, openPage, PHONE } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../../src/things/contract.server.ts";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";
import { TranscriptProbe } from "../../../test/plugins/transcript-probe/contract.ts";
import { within } from "../../../test/until.ts";
import { AgentStore } from "../../sessions/store.ts";
import { gatedFrames, gateFrames, pageWorld, recordFrames, releaseFrames } from "../../things/test/page-world.ts";
import { pathTo } from "../../things/test/test-app-page.ts";
import { beforeLoad } from "./page-tools.ts";

const PROBE = fileURLToPath(new URL("../../../test/plugins/transcript-probe/", import.meta.url));
const SECOND = fileURLToPath(new URL("../../../test/plugins/transcript-probe-second/", import.meta.url));
/** A test plugin that writes an answer, without a page root (the probe's would replace the chrome's pages). */
const ANSWER = fileURLToPath(new URL("../../../test/plugins/transcript-answer/", import.meta.url));

/** A test plugin whose swapped composer only marks that it is mounted. */
const COMPOSER = fileURLToPath(new URL("../../../test/plugins/coding-composer/", import.meta.url));

/** Who makes the sessions: the test. */
const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

/** Takes Send on `session`'s agent from the page's person, live: a Viewer row on the agent thing, below its Send. */
function revokeSend(page: OpenedPage, session: SessionId): Promise<void> {
	return page.server.host.root(async (rctx) => {
		const store = await rctx.get(ThingsStore, {});
		const agent = (await rctx.get(AgentStore, {})).agents;
		const [row] = (await agent.ofSession.page({ session }, 1, rctx)).items;
		await store.setRole(
			{
				workspace: session,
				thing: row!.agentThing,
				party: { kind: "person", person: page.as.person },
				role: "viewer",
				source: BY,
				by: BY,
			},
			rctx,
		);
	}, context);
}

describe("the session's own view", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [PHONE, DESKTOP]) {
		it(`opens for ?view=pi.transcript.session (${viewport.phone ? "phone" : "desktop"})`, async () => {
			let pi = PI_WORKSPACE;
			let session = ids.session("");
			const page = await openPage(
				{
					plugins: [ANSWER],
					viewport,
					colorScheme: viewport.phone ? "dark" : "light",
					as: (server, ctx) =>
						server.host.root(async (rctx) => {
							const store = await rctx.get(ThingsStore, {});
							pi = (await store.workspaces.children.page({ parent: PI_WORKSPACE }, 1, ctx)).items[0]!.workspace;
							const person = await store.createPerson({ name: "Anna", madeBy: BY }, ctx);
							await store.setRole(
								{ workspace: pi, party: { kind: "person", person }, role: "editor", source: BY, by: BY },
								ctx,
							);
							session = sessionOf(
								await store.makeWorkspace(
									{ kind: SessionWorkspace.name, workspace: pi, name: "Deploy fix", input: {}, by: BY },
									ctx,
								),
							);
							return { kind: "person", person: person, name: "Anna" } as const;
						}, ctx),
				},
				context,
			);
			try {
				await page.open(pathTo([pi, session], "?view=pi.transcript.session"));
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
				await revokeSend(page, session);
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

	it("mounts a swapped composer only for a reader who may write, across a live revocation and a reload", async () => {
		let pi = PI_WORKSPACE;
		let session = ids.session("");
		const page = await openPage(
			{
				plugins: [ANSWER, COMPOSER],
				viewport: DESKTOP,
				as: (server, ctx) =>
					server.host.root(async (rctx) => {
						const store = await rctx.get(ThingsStore, {});
						pi = (await store.workspaces.children.page({ parent: PI_WORKSPACE }, 1, ctx)).items[0]!.workspace;
						const person = await store.createPerson({ name: "Anna", madeBy: BY }, ctx);
						await store.setRole(
							{ workspace: pi, party: { kind: "person", person }, role: "editor", source: BY, by: BY },
							ctx,
						);
						session = sessionOf(
							await store.makeWorkspace(
								{ kind: SessionWorkspace.name, workspace: pi, name: "Deploy fix", input: {}, by: BY },
								ctx,
							),
						);
						return { kind: "person", person: person, name: "Anna" } as const;
					}, ctx),
			},
			context,
		);
		try {
			await page.open(pathTo([pi, session], "?view=pi.transcript.session"));
			await page.browser.wait(`document.querySelector("[data-transcript-session] [data-test-composer]") !== null`);
			await revokeSend(page, session);
			await page.browser.wait(`document.querySelector("[data-test-composer]") === null`);
			await page.browser.reload();
			await page.server.host.root(
				async (ctx) => (await ctx.get(TranscriptAnswer, { session })).answer({ text: "An answer." }, ctx),
				context,
			);
			await page.browser.wait(
				`document.querySelector("[data-transcript-session] [data-transcript-answer]") !== null`,
			);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-test-composer]") === null`), true);
			assert.deepEqual(page.browser.errors, []);
			assert.deepEqual(page.server.errors, []);
		} finally {
			await page.close(context);
		}
	});
});

// What shows a session marks it read (ERNDL-1267 test 13b, with ERNDL-1276's `ReadAt`): the view writes the reader's
// read mark with the newest answer the transcript reports shown; a page opened again reports an answer lower than one
// another device read, and the mark stays (`mark-read.test.ts` pins the refusal taken as done). Returning to a session
// the page still holds, the view starts over for it: its newest answer shown is written (the transcript's reports are
// that session's), and a refusal answering the session left is not shown on the one returned to (Astra, recheck of
// dd8ebf53b); an answer of only thinking (a run's line, no answer row) marks it read too. Each case has a timeout: a
// case that times out prints the waits it began.

/** The page as Anna, a member of Pi, with sessions of `names` in Pi (in order), and her read marks. */
async function annaWithSessions(...names: readonly string[]) {
	let pi = PI_WORKSPACE;
	const sessions: SessionId[] = [];
	let anna: Extract<P4Principal, { kind: "person" }> | undefined;
	const page = await openPage(
		{
			plugins: [ANSWER],
			viewport: DESKTOP,
			as: (server, ctx) =>
				server.host.root(async (rctx) => {
					const store = await rctx.get(ThingsStore, {});
					pi = (await store.workspaces.children.page({ parent: PI_WORKSPACE }, 1, ctx)).items[0]!.workspace;
					const person = await store.createPerson({ name: "Anna", madeBy: BY }, ctx);
					await store.setRole(
						{ workspace: pi, party: { kind: "person", person }, role: "editor", source: BY, by: BY },
						ctx,
					);
					for (const name of names)
						sessions.push(
							sessionOf(
								await store.makeWorkspace(
									{ kind: SessionWorkspace.name, workspace: pi, name, input: {}, by: BY },
									ctx,
								),
							),
						);
					anna = { kind: "person", person: person, name: "Anna" };
					return anna;
				}, ctx),
		},
		context,
	);
	const asAnna = <T>(fn: (ctx: Ctx<P4Principal>) => Promise<T>) =>
		page.server.host.root(fn, context, { principal: anna! });
	return {
		page,
		sessions,
		asAnna,
		/** The view of `session`, by its full path. */
		view: (session: SessionId) => pathTo([pi, session], "?view=pi.transcript.session"),
		/** Appends a finished answer of `text` (its `thinking` before it) at `at` to `session`'s main conversation. */
		answer: (session: SessionId, text: string, at: number, thinking?: string) =>
			page.server.host.root(
				async (ctx) =>
					(await ctx.get(TranscriptAnswer, { session })).answer(
						{ text, at, ...(thinking === undefined ? {} : { thinking }) },
						ctx,
					),
				context,
			),
		/** Waits until Anna's read mark on `session`, as her row in Pi's children carries it, is `value`. */
		markBecomes: (session: SessionId, value: number) =>
			asAnna(async (ctx) => {
				const pis = await ctx.get(Workspace, { workspace: pi }, { readyTimeout: 500 });
				(await pis.children.watch(ctx)).start(async () => {});
				await until(
					pis.children,
					(list) => {
						const row = list?.rows.find((each) => each.workspace === session);
						return row?.presence.kind === "present" && row.presence.marks[ReadAt.name] === value;
					},
					within(`the read mark at ${value}`, ctx),
				);
			}),
		/** Goes to `session`'s view in the same document (a history entry), the page's views kept held. */
		go: async (session: SessionId) => {
			const path = pathTo([pi, session], "?view=pi.transcript.session");
			await page.browser.evaluate(
				`void history.pushState({ p4entry: crypto.randomUUID() }, "", ${JSON.stringify(path)})`,
			);
			await page.browser.wait(
				`document.querySelector('[data-transcript-session="${session}"] [data-composer]') !== null`,
			);
		},
	};
}

/**
 * Counts in the page the calls' refusals it receives for a row the reader isn't let in on (`notGiven`): a frame of
 * Chord's kind `error` (byte 9, its low five bits; a hold's `failed` is another), as `window.callRefusals`.
 */
const CALL_REFUSALS = `window.callRefusals = 0;
const Socket = window.WebSocket;
window.WebSocket = class extends Socket {
	constructor(...args) {
		super(...args);
		this.addEventListener("message", async (event) => {
			const data = event.data;
			if (typeof data === "string") return;
			const bytes = new Uint8Array(data instanceof Blob ? await data.arrayBuffer() : data);
			if ((bytes[0] & 0x1f) === 9 && new TextDecoder().decode(bytes).includes('"notGiven"')) window.callRefusals++;
		});
	}
};`;

/** Whether the session view shows a notice. */
const noticeShown = (page: Awaited<ReturnType<typeof annaWithSessions>>["page"]) =>
	page.browser.evaluate<boolean>(`document.querySelector("[data-transcript-session] [data-notice]") !== null`);

describe("the session's own view marks it read", { skip: BROWSER_SKIP }, () => {
	it(
		"writes the reader's ReadAt with the newest answer shown, again after a page opened anew reported a lower one",
		{ timeout: 60_000 },
		async () => {
			const w = await annaWithSessions("Deploy fix");
			const [session] = w.sessions as [SessionId];
			try {
				await w.page.open(w.view(session));
				await w.page.browser.wait(`document.querySelector("[data-transcript-session] [data-composer]") !== null`);
				await w.answer(session, "The first answer.", 1_000_000);
				await w.markBecomes(session, 1_000_000);
				// Another device read further; this page, opened again, reports the first answer, which is lower.
				await w.asAnna(async (ctx) =>
					(await ctx.get(MyMarks, {}, { readyTimeout: 500 })).set(
						{ workspace: session, row: session, mark: ReadAt.name, value: 5_000_000 },
						ctx,
					),
				);
				await w.page.open(w.view(session));
				await w.page.browser.wait(`document.body.textContent.includes("The first answer.")`);
				// A newer answer: once its mark is stored, the lower report before it was answered too.
				await w.answer(session, "A newer answer.", 9_000_000);
				await w.markBecomes(session, 9_000_000);
				// The lower report (made before the newer answer) was taken as done: no error above the transcript.
				assert.equal(await noticeShown(w.page), false);
				assert.deepEqual(w.page.browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.page.close(context);
			}
		},
	);

	// An answer of only thinking is its run's line, no answer row: the line reports it shown, as the read mark counts it
	// an answer (the summary's `answeredAt`), or the session would stay unread.
	it("an answer of only thinking marks the session read", { timeout: 60_000 }, async () => {
		const w = await annaWithSessions("Thinker");
		const [session] = w.sessions as [SessionId];
		try {
			await w.page.open(w.view(session));
			await w.page.browser.wait(`document.querySelector("[data-transcript-session] [data-composer]") !== null`);
			await w.answer(session, "", 1_000_000, "Nothing to add.");
			await w.page.browser.wait(`document.querySelector("[data-transcript-activity]") !== null`);
			assert.equal(
				await w.page.browser.evaluate(`document.querySelector("[data-transcript-answer]") === null`),
				true,
				"no answer row",
			);
			await w.markBecomes(session, 1_000_000);
		} finally {
			await w.page.close(context);
		}
	});

	// Astra, recheck of dd8ebf53b: B's newer answer, reported while away, kept A's newer answer from being reported.
	it("returning to a session the page holds marks its newest answer shown read", { timeout: 60_000 }, async () => {
		const w = await annaWithSessions("A", "B");
		const [a, b] = w.sessions as [SessionId, SessionId];
		try {
			await w.page.open(w.view(a));
			await w.page.browser.wait(`document.querySelector("[data-transcript-session] [data-composer]") !== null`);
			await w.answer(a, "A first.", 1000);
			await w.markBecomes(a, 1000);
			await w.go(b);
			await w.answer(a, "A while away.", 2000);
			await w.answer(b, "B later.", 3000);
			await w.markBecomes(b, 3000);
			await w.go(a);
			await w.markBecomes(a, 2000);
		} finally {
			await w.page.close(context);
		}
	});

	// Astra, recheck of dd8ebf53b: a refusal answering A's write showed on B, the session gone to meanwhile.
	it("a refusal answering the session left shows nothing on the one gone to", { timeout: 60_000 }, async () => {
		const w = await annaWithSessions("A", "B");
		const [a, b] = w.sessions as [SessionId, SessionId];
		try {
			await beforeLoad(w.page.browser, CALL_REFUSALS);
			await recordFrames(w.page);
			await w.page.open(w.view(a));
			await w.page.browser.wait(`document.querySelector("[data-transcript-session] [data-composer]") !== null`);
			await w.answer(a, "A first.", 1000);
			await w.markBecomes(a, 1000);
			// B visited once, so the page keeps its view when it comes back to B.
			await w.go(b);
			await w.go(a);
			// A's next write is held on its way out (and every frame after it) while the page goes to B.
			await gateFrames(w.page, "3030");
			await w.answer(a, "A pending.", 3030);
			await gatedFrames(w.page);
			await w.page.browser.evaluate(
				`void history.pushState({ p4entry: crypto.randomUUID() }, "", ${JSON.stringify(w.view(b))})`,
			);
			// Anna loses A (private, she isn't present in it): its held write is refused once it goes.
			await w.page.server.host.root(
				async (ctx) => (await ctx.get(ThingsStore, {})).setPrivate({ workspace: a, private: true }, ctx),
				context,
			);
			await releaseFrames(w.page);
			// A's write refused (the one call refused here), and B shown.
			await w.page.browser.wait("window.callRefusals > 0");
			await w.page.browser.wait(
				`document.querySelector('[data-transcript-session="${b}"] [data-transcript-edge="start"]') !== null`,
			);
			assert.equal(await noticeShown(w.page), false, "A's refusal shows on B");
		} finally {
			await w.page.close(context);
		}
	});
});

describe("one card per tool name, one renderer per entry kind", { skip: BROWSER_SKIP }, () => {
	it("keeps the first by plugin name and reports the second", async () => {
		const world = await pageWorld({ plugins: [PROBE, SECOND], viewport: DESKTOP });
		try {
			const session = sessionOf(
				await world.store((store, ctx) =>
					store.makeWorkspace(
						{ kind: SessionWorkspace.name, workspace: world.team, name: "Twice", input: {}, by: BY },
						ctx,
					),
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
