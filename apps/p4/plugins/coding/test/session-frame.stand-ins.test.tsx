// The session frame (`session-frame.tsx`) on page stand-ins (`coding-stand-ins.tsx`), its session's conversations
// Durable's own (`test/conversation-stand-in.ts`): in the coding app no header, the session's presence held (the reader
// is here, alone: the who-is-here chip only its share stand-in); placed by another app (`test/plugins/coding-frame-probe`) its own header with every plugin's header items
// in plugin order and no gear, a transcript a plugin swaps in through `Components` (`replaces`) used with nothing reported, and the
// default composer (no plugin swaps it), the model its own (with no model here, its state above the field), no model
// chip in the header; Quote on an answer quotes it into the frame's composer for a reader who may write. The frame in a
// browser on the real server: `session-frame.test.ts` (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/p4/v1";
import { SessionPresence } from "@earendil-works/p4/v1/sessions";
import { DESKTOP } from "@earendil-works/p4/v1/testing";
import { insertText, type PageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { at, codingStandIns, DEPLOY_FIX, LOOSE, P3, PI, sessionModels } from "../../../test/coding-stand-ins.tsx";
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

	it("never offers an invitation without Share, including while presence and the people list wait", async () => {
		conversations = await conversationStandIn(LOOSE, context);
		page = await codingStandIns(
			{ address: at([PI]), viewport: DESKTOP, conversations: [conversations], serve: [sessionModels()] },
			context,
		);
		const { behavior, frames, user } = page;
		const row = await present(`[data-coding-row='${LOOSE}']`);
		const invite = "[data-coding-here-share]";
		behavior.setTicks(LOOSE, []);
		frames.gate(SessionPresence.name);
		try {
			await user.click(row);
			await present(`[data-coding-session='${LOOSE}']`);
			await waitFor(() =>
				assert.ok(frames.held().some((f) => f.kind === "hold" && f.contract === "pi.things.share-list")),
			);
			assert.ok(document.querySelector(invite) === null);
		} finally {
			frames.release();
		}
		await present("[data-message]");
		assert.ok(document.querySelector(invite) === null);
		behavior.setTicks(LOOSE, ["share"]);
		assert.equal((await present(invite)).getAttribute("aria-label"), "Invite people to this session");
		behavior.setTicks(LOOSE, []);
		await waitFor(() => assert.ok(document.querySelector(invite) === null));
		assert.deepEqual(page.errors, []);
	});

	it("draws its own header placed by another app, with every plugin's header items, and a swapped transcript with no report (desktop)", async () => {
		conversations = await conversationStandIn(sessionOf(DEPLOY_FIX), context);
		page = await codingStandIns(
			{
				// The frame probe draws a frame for each session right in p3: Deploy fix.
				address: pathTo([PI, P3], "?app=p4-coding-frame-probe.app"),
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

	it("returns to a streaming answer with Stop for that session and the other draft left behind", async (t) => {
		conversations = await conversationStandIn(DEPLOY_FIX, context);
		const loose = await conversationStandIn(LOOSE, context);
		t.after(() => loose.close(context));
		page = await codingStandIns(
			{
				address: at([PI, P3, DEPLOY_FIX]),
				viewport: DESKTOP,
				conversations: [conversations, loose],
				serve: [sessionModels()],
				answers: ({ method }) => (method === "abort" ? null : undefined),
			},
			context,
		);
		const { user, log } = page;
		const field = await present("[data-message]");
		const stream = { text: "Building", deltas: 1, commit: false };
		await conversations.probe.stream(stream, context);
		await present("[data-composer-stop]");
		assert.ok(field.isConnected, "starting work keeps the field");
		await user.click(await present(`[data-coding-row='${LOOSE}']`));
		const other = await present(`[data-coding-session='${LOOSE}'] [data-message]`);
		await user.click(other);
		insertText(other, "Loose draft");
		await waitFor(() => assert.match(other.textContent, /Loose draft/));
		await conversations.probe.stream({ ...stream, text: "Building widgets" }, context);
		assert.ok(document.querySelector("[data-composer-stop]") === null);
		await user.click(await present(`[data-coding-row='${DEPLOY_FIX}']`));
		const stop = await present(`[data-coding-session='${DEPLOY_FIX}'] [data-composer-stop]`);
		await waitFor(() =>
			assert.match(document.querySelector("[data-transcript]")?.textContent ?? "", /Building widgets/),
		);
		assert.doesNotMatch((await present("[data-message]")).textContent, /Loose draft/);
		await user.click(stop);
		await waitFor(() =>
			assert.deepEqual(
				log.calls.filter((call) => call.method === "abort").map((call) => call.params.session),
				[DEPLOY_FIX],
			),
		);
		await user.click(await present(`[data-coding-row='${LOOSE}']`));
		assert.match((await present(`[data-coding-session='${LOOSE}'] [data-message]`)).textContent, /Loose draft/);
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
