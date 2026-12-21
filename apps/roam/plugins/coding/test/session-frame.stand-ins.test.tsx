// The session frame (`session-frame.tsx`) on page stand-ins (`coding-stand-ins.tsx`), its session's conversations
// Durable's own (`test/conversation-stand-in.ts`): in the coding app no header, the session's presence held (the reader
// is here, alone: the who-is-here chip only its share stand-in); placed by another app (`test/plugins/coding-frame-probe`) its own header with every plugin's header items
// in plugin order and no gear, a transcript a plugin swaps in through `Components` (`replaces`) used with nothing reported, and the
// default composer (no plugin swaps it), the model its own (with no model here, its state above the field), no model
// chip in the header; Quote on an answer quotes it into the frame's composer for a reader who may write. The frame in a
// browser on the real server: `session-frame.test.ts` (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/pi-roam/v1";
import { SessionPresence } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { at, codingStandIns, DEPLOY_FIX, P3, PI, sessionModels } from "../../../test/coding-stand-ins.tsx";
import { type ConversationStandIn, conversationStandIn } from "../../../test/conversation-stand-in.ts";
import { pathTo } from "../../../test/page-tools.ts";
import codingFrameProbe from "../../../test/plugins/coding-frame-probe/web.tsx";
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
	it("draws no header in the coding app, holding the session's presence (desktop)", async () => {
		conversations = await conversationStandIn(sessionOf(DEPLOY_FIX), context);
		page = await codingStandIns(
			{
				address: at([PI, P3, DEPLOY_FIX]),
				viewport: DESKTOP,
				conversations: [conversations],
				serve: [sessionModels()],
				facets: [{ name: "coding-parts", facet: codingParts }],
			},
			context,
		);
		await present(`[data-coding-session='${DEPLOY_FIX}'] [data-composer]`);
		await waitFor(() =>
			assert.ok(
				// The params as the frame carries them: their wire text.
				page!.frames
					.holds()
					.some(
						({ contract, params }) =>
							contract === SessionPresence.name && JSON.parse(params).session === DEPLOY_FIX,
					),
				"the session's presence held",
			),
		);
		for (const header of ["[data-coding-session-header]", "[data-test-header]"])
			assert.ok(document.querySelector(header) === null, `no ${header}`);
		const chip = await present("[data-coding-here]");
		assert.ok(chip.hasAttribute("data-coding-here-share"), "alone: the share stand-in");
		assert.equal(chip.getAttribute("aria-label"), "Invite people to this session");
		assert.equal(chip.textContent, "");
		assert.ok(chip.querySelector('[data-coding-here-glyph="share"] svg[aria-hidden="true"]'));
		assert.deepEqual(page.errors, []);
	});

	it("draws its own header placed by another app, with every plugin's header items, and a swapped transcript with no report (desktop)", async () => {
		conversations = await conversationStandIn(sessionOf(DEPLOY_FIX), context);
		page = await codingStandIns(
			{
				// The frame probe draws a frame for each session right in p3: Deploy fix.
				address: pathTo([PI, P3], "?app=roam-coding-frame-probe.app"),
				viewport: DESKTOP,
				conversations: [conversations],
				serve: [sessionModels()],
				facets: [
					{ name: "coding-parts", facet: codingParts },
					{ name: "coding-parts-second", facet: codingPartsSecond },
					{ name: "coding-frame-probe", facet: codingFrameProbe },
				],
			},
			context,
		);
		await present(`[data-test-transcript='${DEPLOY_FIX}']`);
		// Every plugin's items in plugin order in the frame's own header, and no gear (a session's Settings are its rail row's ⋯; the items once the
		// main conversation is known: they get it).
		await waitFor(() =>
			assert.deepEqual(
				[
					...document.querySelectorAll<HTMLElement>(
						"[data-coding-session-header] :is([data-coding-settings-gear], [data-test-header])",
					),
				].map((e) => e.dataset.testHeader ?? "gear"),
				["first", "second"],
			),
		);
		// The default composer: no plugin swaps it. The model is the composer's: with no model here, its state above the
		// field; no chip in the header.
		await present("[data-coding-session] [data-composer]");
		await present("[data-coding-session] [data-composer-state]");
		assert.ok(document.querySelector("[data-coding-session-header] [data-providers-picker]") === null, "no chip");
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
