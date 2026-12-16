// The agents' `open` in the session's area (ERNDL-1314) on page stand-ins (`coding-stand-ins.tsx`), at a phone's
// width and a desktop's, the session's conversation Durable's own (`test/conversation-stand-in.ts`): a script's `open`
// for the reader, written as Durable writes it and shown as the tool shows it (`ShownThings`' event), opens every
// thing it showed without the focus (no history move), whether the page saw its calls only ended or only in the
// script's result; a page showing a subagent's transcript gets what the agents show too (it reaches every page viewing
// the session); on a phone Things · N's row tap opens a thing as a view, focused (a step), its ⋯ the row's one sheet
// (a desktop's coding app has no Things · N: a placed frame's header has). The open as the call ends, its unseen chip
// or its pane shown at once, and the card's Open in a browser: `open-area.test.ts` (ERNDL-1768).
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context, sessionOf, type ThingId } from "@earendil-works/p4/v1";
import { DESKTOP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, standIn } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { at, codingStandIns, DEPLOY_FIX, P3, PI, sessionModels } from "../../../test/coding-stand-ins.tsx";
import { type ConversationStandIn, conversationStandIn } from "../../../test/conversation-stand-in.ts";
import { CardKind } from "../../../test/plugins/chrome-kinds/contract.ts";
import chromeKinds from "../../../test/plugins/chrome-kinds/web.tsx";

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
			...(conversations === undefined ? {} : { conversations: [conversations] }),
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

for (const viewport of [PHONE, DESKTOP]) {
	const form = viewport.phone ? "phone" : "desktop";

	/** Whether every one of `things` has its tab in the session's area (a phone's chip, a desktop's pane tab). */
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

		// Things · N is the view strip's on a phone; the coding app's desktop has none.
		if (viewport.phone)
			it(`opens a thing from Things · N as a view, focused (${form})`, async () => {
				const [plan] = cards(["Plan"]);
				await deployFix(viewport, [plan!], false);
				const thing = plan!.thing;
				await page!.user.click(await present("[data-coding-things]"));
				// The row's tap opens the thing in the area: a step.
				const moves = page!.log.moves.length;
				await page!.user.click(await present(`[data-coding-things-list] [data-things-row='${thing}']`));
				await waitFor(() => assert.ok(page!.history.url.includes(`/-/~thing/${thing}`), page!.history.url));
				await present(`[data-coding-view='thing:${thing}']`);
				// A step (the sheet closing first: back over its entry).
				assert.deepEqual(
					page!.log.moves.slice(moves),
					[
						{ kind: "traverse", to: at([PI, P3, DEPLOY_FIX]) },
						{ kind: "push", to: page!.history.url },
					],
					"a step",
				);
				// The row's ⋯ opens its one sheet (Settings' Here's).
				await page!.user.click(await present("[data-coding-things]"));
				await page!.user.click(await present(`[data-things-row-more='${thing}']`));
				await present(`[data-things-thing-sheet='${thing}']`);
				assert.deepEqual(page!.errors, []);
			});
	});
}
