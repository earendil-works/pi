// The session frame (`session-frame.tsx`) on page stand-ins (`coding-stand-ins.tsx`), its session's conversations
// Durable's own (`test/conversation-stand-in.ts`): the header with every plugin's header items in plugin order before
// the gear, a transcript a plugin swaps in through `Components` (`replaces`) used with nothing reported, and the
// default composer (no plugin swaps it), the model its own (with no model here, its state above the field), no model
// chip in the header; Quote on an answer quotes it into the frame's composer for a reader who may write. The frame in a
// browser on the real server: `session-frame.test.ts` (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/p4/v1";
import { DESKTOP } from "@earendil-works/p4/v1/testing";
import type { PageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { at, codingStandIns, DEPLOY_FIX, P3, PI, sessionModels } from "../../../test/coding-stand-ins.tsx";
import { type ConversationStandIn, conversationStandIn } from "../../../test/conversation-stand-in.ts";
import codingParts from "../../../test/plugins/coding-parts/web.tsx";
import codingPartsSecond from "../../../test/plugins/coding-parts-second/web.tsx";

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

describe("the session frame", () => {
	it("draws the header with every plugin's header items, and a swapped transcript with no report (desktop)", async () => {
		conversations = await conversationStandIn(sessionOf(DEPLOY_FIX), context);
		page = await codingStandIns(
			{
				address: at([PI, P3, DEPLOY_FIX]),
				viewport: DESKTOP,
				conversations: [conversations],
				serve: [sessionModels()],
				facets: [
					{ name: "coding-parts", facet: codingParts },
					{ name: "coding-parts-second", facet: codingPartsSecond },
				],
			},
			context,
		);
		await present(`[data-test-transcript='${DEPLOY_FIX}']`);
		// Every plugin's items in plugin order, and no gear (a session's Settings are its rail row's ⋯; the items once the
		// main conversation is known: they get it).
		await waitFor(() =>
			assert.deepEqual(
				[
					...document.querySelectorAll<HTMLElement>(
						":is([data-coding-session-header], [data-title-bar]) :is([data-coding-settings-gear], [data-test-header])",
					),
				].map((e) => e.dataset.testHeader ?? (e.dataset.codingSettingsGear === undefined ? "?" : "gear")),
				["first", "second"],
			),
		);
		// The default composer: no plugin swaps it. The model is the composer's: with no model here, its state above the
		// field; no chip in the header.
		await present("[data-coding-session] [data-composer]");
		await present("[data-coding-session] [data-composer-state]");
		assert.ok(
			document.querySelector(":is([data-coding-session-header], [data-title-bar]) [data-providers-picker]") === null,
			"no chip",
		);
		assert.deepEqual(page.errors, []);
	});

	it("quotes an answer into its composer for a reader who may write (desktop)", async () => {
		conversations = await conversationStandIn(sessionOf(DEPLOY_FIX), context);
		page = await codingStandIns(
			{
				address: at([PI, P3, DEPLOY_FIX]),
				viewport: DESKTOP,
				conversations: [conversations],
				serve: [sessionModels()],
			},
			context,
		);
		await present("[data-coding-session] [data-composer]");
		await conversations.writes.answer({ text: "A finished answer." }, context);
		await page.user.click(await present("[data-coding-session] [data-transcript-quote]"));
		await waitFor(() =>
			assert.ok(
				document
					.querySelector("[data-coding-session] [data-message]")
					?.textContent?.includes("> A finished answer."),
				"the answer quoted into the composer",
			),
		);
		assert.deepEqual(page.errors, []);
	});
});
