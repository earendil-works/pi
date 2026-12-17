// The agents' `open` in the session's area (ERNDL-1314) on page stand-ins (`coding-stand-ins.tsx`), at a phone's
// width and a desktop's, the session's conversation Durable's own (`test/conversation-stand-in.ts`): a script's `open`
// for the reader, written as Durable writes it and shown as the tool shows it (`ShownThings`' event), opens every
// thing it showed without the focus (no history move), whether the page saw its calls only ended or only in the
// script's result; a page showing a subagent's transcript gets what the agents show too (it reaches every page viewing
// the session); on a phone the flat list of unopened things opens a view, focused
// (a step), and disappears until it closes. A placed frame still opens a row from its header without navigating.
// The open as the call ends, its unseen tab
// or its pane shown at once, and the card's Open in a browser: `open-area.test.ts` (ERNDL-1768).
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context, sessionOf, type ThingId } from "@earendil-works/p4/v1";
import { DESKTOP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, standIn } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { at, codingStandIns, DEPLOY_FIX, P3, PI, sessionModels } from "../../../test/coding-stand-ins.tsx";
import { type ConversationStandIn, conversationStandIn } from "../../../test/conversation-stand-in.ts";
import { pathTo } from "../../../test/page-tools.ts";
import { CardKind } from "../../../test/plugins/chrome-kinds/contract.ts";
import chromeKinds from "../../../test/plugins/chrome-kinds/web.tsx";
import codingFrameProbe from "../../../test/plugins/coding-frame-probe/web.tsx";

/** The reader, Anna, as a turn's author. */
const ANNA = { kind: "person", person: ids.person("anna"), name: "Anna" } as const;

let page: PageStandIns | undefined;
let conversations: ConversationStandIn | undefined;

afterEach(async () => {
	// The harness closes also when the page's close throws (its errors), after the page.
	const previous = conversations;
	conversations = undefined;
	try {
		await page?.close(context);
	} finally {
		page = undefined;
		await previous?.close(context);
	}
});

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** Cards (the chrome's test kind, with views) named `names`, living in Deploy fix. */
function cards(names: readonly string[]) {
	return names.map((name) => ({
		thing: ids.thing(name.toLowerCase(), CardKind),
		kind: CardKind.name,
		name,
		ticks: ["use"],
	}));
}

/**
 * Deploy fix's page at `viewport` with `things` in it, its conversation's `open` cards drawn; with `subagent`, showing
 * a subagent's conversation (a branch of the session's tree) instead of the main one.
 */
async function deployFix(
	viewport: typeof PHONE,
	things: ReturnType<typeof cards>,
	conversation: boolean,
	subagent?: "subagent",
): Promise<PageStandIns> {
	if (conversation) conversations = await conversationStandIn(sessionOf(DEPLOY_FIX), context);
	const key = subagent === undefined ? undefined : await conversations!.writes.branch({}, context);
	const path = at([PI, P3, DEPLOY_FIX]);
	page = await codingStandIns(
		{
			address: key === undefined ? path : path.replace("?", `/-/~c/${key}?`),
			viewport,
			conversations: conversations === undefined ? undefined : [conversations],
			facets: [{ name: "chrome-kinds", facet: chromeKinds }],
			// Viewed as the server registers it: a row's tap picks its view.
			kinds: [CardKind],
			serve: [standIn(CardKind, () => ({ size: constant("big") })), sessionModels()],
			// The harness plugin's page facet draws the `open` card; the frame opens what the agents show.
			builtIns: ["harness"],
			thingsInDeployFix: things,
		},
		context,
	);
	return page;
}

it("opens a thing from a placed frame's Things list without navigating the host app", async () => {
	const notes = cards(["Plan"]);
	const thing = notes[0]!.thing;
	const host = pathTo([PI, P3], "?app=p4-coding-frame-probe.app");
	page = await codingStandIns(
		{
			address: host,
			viewport: PHONE,
			facets: [
				{ name: "coding-frame-probe", facet: codingFrameProbe },
				{ name: "chrome-kinds", facet: chromeKinds },
			],
			kinds: [CardKind],
			serve: [standIn(CardKind, () => ({ size: constant("big") }))],
			thingsInDeployFix: notes,
		},
		context,
	);
	await page.user.click(await present("[data-coding-session-header] [data-coding-things]"));
	await page.user.click(await present(`[data-coding-things-list] [data-things-row='${thing}']`));
	await waitFor(() => assert.ok(document.querySelector("[data-coding-things-list]") === null));
	assert.ok(document.querySelector(`[data-coding-view='thing:${thing}']`) !== null, "opened in the placed frame");
	assert.equal(page.history.url, host);
	assert.deepEqual(page.errors, []);
});

for (const viewport of [PHONE, DESKTOP]) {
	const form = viewport.phone ? "phone" : "desktop";

	/** Whether every one of `things` has its tab in the session's area (a phone's strip tab, a desktop's pane tab). */
	const tabs = (things: readonly ThingId[]) =>
		things.every(
			(thing) =>
				document.querySelector(
					viewport.phone ? `[data-coding-chip='thing:${thing}']` : `[data-pane-tab='thing:${thing}']`,
				) !== null,
		);

	describe(`the agents' open in the session's area (${form})`, () => {
		it(`opens every thing a script showed, its calls seen only ended or only in its result (${form})`, async () => {
			const notes = cards(["One", "Two", "Three", "Four", "Five"]);
			await deployFix(viewport, notes, true);
			const { writes } = conversations!;
			const [first, more] = [notes.slice(0, 3).map(({ thing }) => thing), notes.slice(3).map(({ thing }) => thing)];
			await present("[data-transcript]");
			// The page holds what the agents show (an event reaches the holders there when it is emitted).
			await waitFor(() => assert.equal(conversations!.showing(), 1, "held"));
			const moves = page!.log.moves.length;
			// The calls ended before the page saw them run: they come ended (shown then), then the script settles.
			await writes.shown({ call: "s1", things: first, to: ANNA, step: "quick" }, context);
			await waitFor(() => assert.ok(tabs(first), "the first script's things open"));
			await writes.shown({ call: "s1", things: first, to: ANNA, step: "settle" }, context);
			// A second script whose calls the page sees only in its result (shown, as the tool did while they ran).
			await writes.shown({ call: "s2", things: [], to: ANNA, step: "start" }, context);
			// Its run's line, as a reader finds it: the second, on the script.
			await waitFor(() => {
				const lines = document.querySelectorAll("[data-transcript-activity]");
				assert.equal(lines.length, 2, "two runs' lines");
				assert.ok(lines[1]!.querySelector("[data-current]")?.textContent?.includes("script"), "on the script");
			});
			await writes.shown({ call: "s2", things: more, to: ANNA, step: "settle" }, context);
			await waitFor(() => assert.ok(tabs(more), "the second script's things open"));
			assert.equal(page!.log.moves.length, moves, "no focus taken: no history move");
			assert.deepEqual(page!.errors, []);
		});

		// Mario: the agents' open reaches every page viewing the session, not only those showing the call's conversation.
		it(`opens what the agents show on a page showing a subagent's transcript (${form})`, async () => {
			const notes = cards(["Plan"]);
			await deployFix(viewport, notes, true, "subagent");
			await present("[data-transcript]");
			// The page holds what the agents show (an event reaches the holders there when it is emitted).
			await waitFor(() => assert.equal(conversations!.showing(), 1, "held"));
			const moves = page!.log.moves.length;
			conversations!.show(notes[0]!.thing);
			await waitFor(() => assert.ok(tabs([notes[0]!.thing]), "opened beside the subagent's transcript"));
			assert.equal(page!.log.moves.length, moves, "no focus taken: no history move");
			assert.deepEqual(page!.errors, []);
		});

		if (viewport.phone)
			it("opens a thing directly from the phone's recall sheet, one step from Chat", async () => {
				const notes = cards(["Plan"]);
				const page = await deployFix(viewport, notes, false);
				const thing = notes[0]!.thing;
				const start = page.history.index;
				const recall = "[data-coding-recall]";
				const item = `[data-coding-recall-menu] [data-coding-recall-item='${thing}']`;
				await page.user.click(await present(recall));
				await present(item);
				assert.equal(page.history.index, start + 1);
				page.back();
				await waitFor(() => assert.ok(document.querySelector(item) === null));
				assert.equal(page.history.index, start);
				await page.user.click(await present(recall));
				await page.user.click(await present(item));
				await waitFor(() => assert.ok(page.history.url.includes(`/-/~thing/${thing}`), page.history.url));
				await present(`[data-coding-view='thing:${thing}']`);
				assert.equal(page.history.index, start + 1, "no sheet left behind");
				assert.ok(document.querySelector(recall) === null, "nothing to recall");
				await page.user.click(await present(`[data-coding-chip-close='thing:${thing}']`));
				await present(recall);
				await waitFor(() => assert.equal(page.history.index, start));
				assert.equal(page.history.url, at([PI, P3, DEPLOY_FIX]));
				assert.deepEqual(page.errors, []);
			});
	});
}
