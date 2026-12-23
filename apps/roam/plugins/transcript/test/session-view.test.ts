// The session's own view (ERNDL-1267 tests 12 and 13): a session opens in `pi.transcript.session`
// (`?view=pi.transcript.session`, with the chrome): its transcript above its composer, the composer in the
// conversation's dock (on the rows' keylines, hung on a desktop, the column 832px wide there; its room to the window's
// bottom edge with no padding of the chrome's, an app's host's bottom safe area too, and 6px above a phone's on-screen
// keyboard, back as the keyboard goes down, also with the focus kept in the field as Android's Back leaves it), an answer's Quote into it for a reader who may write and none for
// one who may not, nor a composer, a swapped one included, also after a live revocation and a reload. In component tests
// (`session-view.component.test.tsx`): the phone's Quote into the composer, and the extension points' one entry per
// name (test 15: a second plugin's card for a tool name and renderer for an entry kind are reported, the first by
// plugin name kept; ERNDL-1768).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	MyMarks,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type SessionId,
	type Source,
	sessionOf,
	until,
	Workspace,
} from "@earendil-works/pi-roam/v1";
import { ReadAt, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	PHONE,
	thingsStore,
	type Viewport,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { gatedFrames, gateFrames, pathTo, recordFrames, releaseFrames } from "../../../test/page-tools.ts";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";
import { agentThingOf } from "../../../test/sessions-server.ts";
import { beforeLoad } from "../../../test/transcript-page.ts";

/** A test plugin that writes an answer, without a page root (the probe's would replace the chrome's pages). */
const ANSWER = fileURLToPath(new URL("../../../test/plugins/transcript-answer/", import.meta.url));

/** A test plugin whose swapped composer only marks that it is mounted. */
const COMPOSER = fileURLToPath(new URL("../../../test/plugins/coding-composer/", import.meta.url));

/** Who makes the sessions: the test. */
const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

/**
 * The session view's conversation and its dock, measured on the page: the rows' keylines (the list column's content
 * edges), the answer's and the composer's text starts, the field's frame, the footer's last text (0 with none shown),
 * and the room below the footer and the field to the window's bottom edge, in px.
 */
const DOCK = `(() => {
	const view = document.querySelector("[data-transcript-session]");
	const content = view.querySelector("[data-transcript-scroller] > div");
	const box = content.getBoundingClientRect();
	const style = getComputedStyle(content);
	const textOf = (element) => { const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT); const out = []; for (let node; (node = walker.nextNode()); ) { if (node.textContent.trim() === "" || !node.parentElement.checkVisibility({ visibilityProperty: true })) continue; const range = document.createRange(); range.selectNodeContents(node); out.push(range.getBoundingClientRect()); } return out; };
	const prompt = view.querySelector("[data-message]");
	const field = view.querySelector("[data-composer-field]").getBoundingClientRect();
	const footer = view.querySelector("[data-composer-footer]");
	// To a 100th of a px, so a sub-pixel layout compares by value.
	const px = (value) => Math.round(value * 100) / 100;
	return {
		start: px(box.left + parseFloat(style.paddingLeft)),
		end: px(box.right - parseFloat(style.paddingRight)),
		answer: px(textOf(view.querySelector("[data-transcript-markdown]"))[0].left),
		prompt: px(prompt.getBoundingClientRect().left + parseFloat(getComputedStyle(prompt).paddingLeft)),
		frame: { left: px(field.left), right: px(field.right) },
		footerEnd: px(textOf(footer).at(-1)?.right ?? 0),
		belowFooter: px(innerHeight - footer.getBoundingClientRect().bottom),
		belowField: px(innerHeight - field.bottom),
		figures: view.querySelector("[data-composer-figures]").checkVisibility({ visibilityProperty: true }),
		sideways: view.querySelector("[data-transcript-scroller]").scrollWidth > view.querySelector("[data-transcript-scroller]").clientWidth,
	};
})()`;

/** Takes Send on `session`'s agent from the page's person, live: a Viewer row on the agent thing, below its Send. */
function revokeSend(page: OpenedPage, session: SessionId): Promise<void> {
	return page.server.host.root(async (rctx) => {
		const store = await thingsStore(page.server.host, rctx);
		const agentThing = await agentThingOf(page.server.host, session, rctx);
		await store.setRole(
			{
				workspace: session,
				thing: agentThing,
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
	// The phone's run, the Quote into the composer, is in component tests (`session-view.component.test.tsx`).
	it("opens for ?view=pi.transcript.session (desktop)", async () => {
		let pi = PI_WORKSPACE;
		let session = ids.session("");
		const page = await openPage(
			{
				plugins: [ANSWER],
				viewport: DESKTOP,
				as: (server, ctx) =>
					server.host.root(async (rctx) => {
						const store = await thingsStore(server.host, rctx);
						pi = store.pi;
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
				async (ctx) => (await ctx.get(TranscriptAnswer, { session })).answer({ text: "A finished answer." }, ctx),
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

	it("mounts a swapped composer only for a reader who may write, across a live revocation and a reload", async () => {
		let pi = PI_WORKSPACE;
		let session = ids.session("");
		const page = await openPage(
			{
				plugins: [ANSWER, COMPOSER],
				viewport: DESKTOP,
				as: (server, ctx) =>
					server.host.root(async (rctx) => {
						const store = await thingsStore(server.host, rctx);
						pi = store.pi;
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
async function annaWithSessions(viewport: Viewport, ...names: readonly string[]) {
	let pi = PI_WORKSPACE;
	const sessions: SessionId[] = [];
	let anna: Extract<PiRoamPrincipal, { kind: "person" }> | undefined;
	const page = await openPage(
		{
			plugins: [ANSWER],
			viewport,
			as: (server, ctx) =>
				server.host.root(async (rctx) => {
					const store = await thingsStore(server.host, rctx);
					pi = store.pi;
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
	const asAnna = <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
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
				`void history.pushState({ roamEntry: crypto.randomUUID() }, "", ${JSON.stringify(path)})`,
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

describe("the conversation's dock", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		it(`keeps the composer on the rows' keylines and its room to the window's bottom edge (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const w = await annaWithSessions(viewport, "Deploy fix");
			// SAFETY: one name given, so one session made.
			const [session] = w.sessions as [SessionId];
			try {
				const { browser } = w.page;
				await w.page.open(w.view(session));
				await w.answer(session, "The build fails in scripts/build.mjs.", 1_000_000);
				await browser.wait(
					`document.querySelector("[data-transcript-session] [data-transcript-markdown]") !== null`,
				);
				await browser.wait(`document.querySelector("[data-transcript-session] [data-composer-footer]") !== null`);
				const m = await browser.evaluate<DockMeasures>(DOCK);
				assert.equal(m.answer, m.start, "the answer's text on the rows' keyline");
				assert.equal(m.sideways, false, "the list never scrolls sideways");
				if (viewport.phone) {
					// Narrow: the field's frame on the dock's edges (its padding's inner edges, the rows' keylines), its text 16px
					// in, the footer's last text 2px in; 24px below the composer (Max's Transcript spec, the dock's
					// padding.bottom narrow on a touch screen), with no padding of the chrome's added.
					assert.deepEqual(
						[
							gap(m.frame.left, m.start),
							gap(m.end, m.frame.right),
							gap(m.prompt, m.frame.left),
							gap(m.frame.right, m.footerEnd),
						],
						[0, 0, 16, 2],
						JSON.stringify(m),
					);
					assert.equal(m.belowFooter, 24);
				} else {
					// Wide: the column's content the medium content width (832px with its 32px padding); the field hangs 16px
					// out of the dock's padding, so its text and the footer's stand on the keylines, the answer's text's;
					// 16px below the composer (the dock's padding.bottom).
					assert.deepEqual(
						[
							gap(m.end, m.start),
							gap(m.start, m.frame.left),
							gap(m.frame.right, m.end),
							gap(m.prompt, m.answer),
							gap(m.end, m.footerEnd),
						],
						[768, 16, 16, 0, 0],
						JSON.stringify(m),
					);
					assert.equal(m.belowFooter, 16);
				}
				// A home indicator's safe area (as an app's host gives it): the room is the safe area and 6px.
				await browser.evaluate(`document.documentElement.style.setProperty("--safe-area-inset-bottom", "34px")`);
				await browser.wait(
					`Math.round(innerHeight - document.querySelector("[data-transcript-session] [data-composer-footer]").getBoundingClientRect().bottom) === 40`,
				);
				await browser.evaluate(`document.documentElement.style.removeProperty("--safe-area-inset-bottom")`);
				if (viewport.phone) {
					// The on-screen keyboard up (the field focused on a touch screen, the viewport ending at the keyboard): the
					// footer goes and the field stands 6px above it, the safe area left to the keyboard.
					await browser.evaluate(`document.documentElement.style.setProperty("--safe-area-inset-bottom", "34px")`);
					await browser.evaluate(`document.querySelector("[data-transcript-session] [data-message]").focus()`);
					await browser.size({ ...viewport, height: 480 });
					await browser.wait(
						`innerHeight === 480 && !document.querySelector("[data-transcript-session] [data-composer-figures]").checkVisibility({ visibilityProperty: true })`,
					);
					const up = await browser.evaluate<DockMeasures>(DOCK);
					assert.equal(up.belowField, 6, JSON.stringify(up));
					// Mario (Android Chrome): Back puts the keyboard down and leaves the focus in the field; the footer and
					// its room come back with the viewport's height.
					await browser.size(viewport);
					await browser.wait(
						`document.querySelector("[data-transcript-session] [data-message]").contains(document.activeElement) && document.querySelector("[data-transcript-session] [data-composer-figures]").checkVisibility({ visibilityProperty: true })`,
					);
					const kept = await browser.evaluate<DockMeasures>(DOCK);
					assert.equal(kept.belowFooter, 40, JSON.stringify(kept));
					await browser.size({ ...viewport, height: 480 });
					await browser.wait(
						`innerHeight === 480 && !document.querySelector("[data-transcript-session] [data-composer-figures]").checkVisibility({ visibilityProperty: true })`,
					);
					// The keyboard down (the field leaves the focus): the footer and the room below it are back in the next
					// frame, no delay.
					const down = await browser.evaluate<DockMeasures>(
						`new Promise((resolve) => { document.activeElement.blur(); requestAnimationFrame(() => resolve(${DOCK})); })`,
					);
					assert.deepEqual([down.figures, down.belowFooter], [true, 40], JSON.stringify(down));
				}
				assert.deepEqual(w.page.browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.page.close(context);
			}
		});
	}
});

/** From `b` to `a` in px, to a 100th of one. */
function gap(a: number, b: number): number {
	return Math.round((a - b) * 100) / 100;
}

/** What `DOCK` measures. */
type DockMeasures = {
	readonly start: number;
	readonly end: number;
	readonly answer: number;
	readonly prompt: number;
	readonly frame: { readonly left: number; readonly right: number };
	readonly footerEnd: number;
	readonly belowFooter: number;
	readonly belowField: number;
	readonly figures: boolean;
	readonly sideways: boolean;
};

describe("the session's own view marks it read", { skip: BROWSER_SKIP }, () => {
	it(
		"writes the reader's ReadAt with the newest answer shown, again after a page opened anew reported a lower one",
		{ timeout: 60_000 },
		async () => {
			const w = await annaWithSessions(DESKTOP, "Deploy fix");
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
		const w = await annaWithSessions(DESKTOP, "Thinker");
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
		const w = await annaWithSessions(DESKTOP, "A", "B");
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
		const w = await annaWithSessions(DESKTOP, "A", "B");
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
				`void history.pushState({ roamEntry: crypto.randomUUID() }, "", ${JSON.stringify(w.view(b))})`,
			);
			// Anna loses A (private, she isn't present in it): its held write is refused once it goes.
			await w.page.server.host.root(
				async (ctx) =>
					(await thingsStore(w.page.server.host, ctx)).setPrivate({ workspace: a, private: true }, ctx),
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
