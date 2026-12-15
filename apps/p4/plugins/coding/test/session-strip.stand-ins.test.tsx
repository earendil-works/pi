// A session's area on a phone (`session-strip.tsx`, `area-moves.ts`; target §20 "The session frame", §21 "Back, reload,
// links") on page stand-ins (`coding-stand-ins.tsx`), from the side entries and cards of `test/plugins/coding-side`,
// a card (the chrome's test kind) in Deploy fix and its conversation (`test/conversation-stand-in.ts`), with the exact
// history moves of each step: the strip with Chat alone holds the "+" chip, and its menu offers the entries not open;
// a pick shows its entry under the strip (Chat, then the entry with ×), the transcript hidden, a step, and Back returns
// to Chat; from one view to another is a replace, so
// Back from any view lands on Chat, and the transcript stayed mounted under the views; an entry's `go` replaces on a
// phone; the agent's open (no focus) adds its chip with a dot and switches nothing (no step), a tap shows it (a step)
// and the dot goes; × on the shown chip closes it in place and Chat shows; Things · N ends the strip while the session
// has a thing. A thing whose view keeps mounted (`keepMounted`) stays mounted, hidden, while Chat shows, and shows
// the same mount, its state kept, when its chip is tapped again. The row of many chips (their widths, scrolled into view) and the transcript hidden by the stylesheet in
// a browser: `session-strip.test.ts` (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context, defineFacet, sessionOf, Translations } from "@earendil-works/p4/v1";
import { ids, PHONE } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, standIn } from "@earendil-works/p4/v1/testing/page";
import { DescriptionIcon, thingPage } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { addView, codingStandIns, DEPLOY_FIX, P3, PI, sessionModels } from "../../../test/coding-stand-ins.tsx";
import { type ConversationStandIn, conversationStandIn } from "../../../test/conversation-stand-in.ts";
import { pathTo } from "../../../test/page-tools.ts";
import { CardKind, label } from "../../../test/plugins/chrome-kinds/contract.ts";
import { chromeKindsPlugin } from "../../../test/plugins/chrome-kinds/plugin.ts";
import chromeKinds from "../../../test/plugins/chrome-kinds/web.tsx";
import codingSide from "../../../test/plugins/coding-side/web.tsx";
import { CodingApp } from "../contract.ts";

const NOTES = "p4-test-coding-side.notes";
const OTHER = "p4-test-coding-side.other";
/** The transcript's pane id. */
const CHAT = "transcript";
/** A card in Deploy fix, named Plan: a thing with views. */
const plan = ids.thing("plan", CardKind);
/** Its pane id in the area. */
const PLAN = `thing:${plan}`;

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

/** Waits until `selector` matches nothing. */
function gone(selector: string): Promise<void> {
	return waitFor(() => assert.ok(document.querySelector(selector) === null, `${selector} gone`));
}

/** The address of Deploy fix in the coding app with its piece `piece` (none: no piece). */
function address(piece: readonly string[] = []): string {
	return pathTo([PI, P3, DEPLOY_FIX], `${piece.length === 0 ? "" : `/-/${piece.join("/")}`}?app=${CodingApp}`);
}

/** Waits for the address `url`. */
function landed(url: string): Promise<void> {
	return waitFor(() => assert.equal(page!.history.url, url));
}

/** The strip's chips, by pane id, in order. */
function chips(): (string | undefined)[] {
	return [...document.querySelectorAll<HTMLElement>("[data-coding-strip] [data-coding-chip]")].map(
		(chip) => chip.dataset.codingChip,
	);
}

/** Whether the transcript's body under the strip is hidden. */
function chatHidden(): HTMLElement["hidden"] | undefined {
	return document.querySelector<HTMLElement>(`[data-coding-strip-body='${CHAT}']`)?.hidden;
}

/** Deploy fix on a phone, with the side entries; given `card`, Plan in it and its conversation the agent opened it in. */
async function opened(card: boolean): Promise<PageStandIns> {
	if (card) {
		conversations = await conversationStandIn(sessionOf(DEPLOY_FIX), context);
		await conversations.writes.call({ tool: "thing_open", what: plan, result: "ok" }, context);
	}
	page = await codingStandIns(
		{
			address: address(),
			viewport: PHONE,
			facets: [
				{ name: "coding-side", facet: codingSide },
				{ name: "chrome-kinds", facet: chromeKinds },
			],
			serve: [standIn(CardKind, () => ({ size: constant("big") })), sessionModels()],
			...(card
				? {
						thingsInDeployFix: [{ thing: plan, kind: CardKind.name, name: "Plan", ticks: ["use"] }],
						conversations: [conversations!],
					}
				: {}),
		},
		context,
	);
	await present("[data-coding-strip] [data-coding-add]");
	return page;
}

describe("a session's area on a phone, on stand-ins", () => {
	it("shows an entry under the strip from the + chip's menu, a step, and Back returns to Chat", async () => {
		page = await opened(false);
		assert.deepEqual(chips(), [CHAT], "Chat alone, with the + chip");
		let seen = page.log.moves.length;
		await addView(page, NOTES);
		await landed(address(["~side", NOTES]));
		await present("[data-side-entry='notes']");
		assert.deepEqual(
			page.log.moves.slice(seen),
			[{ kind: "push", to: address(["~side", NOTES]) }],
			"the pick shows the entry",
		);
		await page.user.click(await present("[data-coding-strip] [data-coding-add]"));
		await present(`[data-coding-add-menu] [data-coding-add-item='${OTHER}']`);
		assert.deepEqual(
			[...document.querySelectorAll<HTMLElement>("[data-coding-add-menu] [data-coding-add-item]")].map(
				(item) => item.dataset.codingAddItem,
			),
			[OTHER],
			"an entry with one tab is offered only while it isn't open",
		);
		await page.user.keyboard("{Escape}");
		await gone("[data-coding-add-menu]");
		seen = page.log.moves.length;
		assert.deepEqual(chips(), [CHAT, `side:${NOTES}`]);
		assert.equal(chatHidden(), true, "the transcript hidden");
		await page.user.click(await present("[data-side-go]"));
		await landed(address(["~side", NOTES, "start-next"]));
		assert.deepEqual(
			page.log.moves.slice(seen),
			[{ kind: "replace", to: address(["~side", NOTES, "start-next"]) }],
			"an entry's go replaces on a phone",
		);
		page.back();
		await landed(address());
		await gone("[data-side-entry]");
		assert.equal(chatHidden(), false, "Chat shows");
		assert.deepEqual(page.errors, []);
	});

	it("replaces between two views, so Back from any view lands on Chat, the transcript kept mounted", async () => {
		page = await opened(true);
		const composer = await present("[data-coding-area] [data-composer]");
		composer.dataset.kept = "yes";
		let seen = page.log.moves.length;
		await page.user.click(await present(`[data-thing-open='${plan}']`));
		await landed(address(["~thing", plan]));
		await present(`[data-coding-view='${PLAN}']`);
		assert.deepEqual(
			page.log.moves.slice(seen),
			[{ kind: "push", to: address(["~thing", plan]) }],
			"Chat to a view: a step",
		);
		seen = page.log.moves.length;
		await addView(page, NOTES);
		await landed(address(["~side", NOTES]));
		assert.deepEqual(
			page.log.moves.slice(seen),
			[{ kind: "replace", to: address(["~side", NOTES]) }],
			"a view to another: a replace",
		);
		seen = page.log.moves.length;
		await page.user.click(await present(`[data-coding-chip='${PLAN}'] button[role='tab']`));
		await landed(address(["~thing", plan]));
		assert.deepEqual(
			page.log.moves.slice(seen),
			[{ kind: "replace", to: address(["~thing", plan]) }],
			"a chip from a view to another: a replace",
		);
		page.back();
		await landed(address());
		await waitFor(() =>
			assert.equal(
				document.querySelector<HTMLElement>("[data-coding-area] [data-composer]")?.dataset.kept,
				"yes",
				"the transcript kept mounted",
			),
		);
		assert.deepEqual(page.errors, []);
	});

	it("adds the agent's open as a chip with a dot, switching nothing; a tap shows it and the dot goes; × on it shows Chat in place", async () => {
		page = await opened(true);
		const before = { moves: page.log.moves.length, index: page.history.index };
		await page.user.click(await present(`[data-thing-show='${plan}']`));
		await present(`[data-coding-unseen='${PLAN}']`);
		assert.deepEqual({ moves: page.log.moves.length, index: page.history.index }, before, "no history step");
		assert.equal(page.history.url, address());
		assert.equal(chatHidden(), false, "Chat still shows");
		await waitFor(() =>
			assert.ok(
				document.querySelector(`[data-coding-chip='${PLAN}']`)?.textContent?.startsWith("Plan"),
				"Plan's chip",
			),
		);
		let seen = page.log.moves.length;
		await page.user.click(await present(`[data-coding-chip='${PLAN}'] button[role='tab']`));
		await landed(address(["~thing", plan]));
		await gone(`[data-coding-unseen='${PLAN}']`);
		assert.deepEqual(page.log.moves.slice(seen), [{ kind: "push", to: address(["~thing", plan]) }], "a tap shows it");
		seen = page.log.moves.length;
		await page.user.click(await present(`[data-coding-chip-close='${PLAN}']`));
		await landed(address());
		// In place, and back onto the entry below it, which shows Chat already: no Back lands on Chat twice.
		assert.deepEqual(
			page.log.moves.slice(seen),
			[
				{ kind: "replace", to: address() },
				{ kind: "traverse", to: address() },
			],
			"× closes it in place",
		);
		await gone(`[data-coding-chip='${PLAN}']`);
		// The strip stays for Things · N, its last chip, while the session has a thing.
		assert.deepEqual(chips(), [CHAT]);
		await present("[data-coding-strip] [data-coding-things]");
		assert.deepEqual(page.errors, []);
	});
});

/** A card's view with state of its own (a field's text) that keeps mounted, in place of the chrome-kinds' views. */
const keptCard = defineFacet((_host, self) => {
	self.contribute(Translations, chromeKindsPlugin.messages({ en: { card: "Card", front: "Front" } }).translations);
	thingPage(self, CardKind, {
		title: label("card"),
		icon: DescriptionIcon,
		views: [
			{
				id: chromeKindsPlugin.view("front"),
				title: label("front"),
				area: "main",
				component: KeptField,
				keepMounted: true,
			},
		],
	});
});

/** The kept card's view: a field whose text is its state. */
function KeptField() {
	const [text, setText] = useState("");
	return <input data-kept-card="" onChange={(event) => setText(event.target.value)} value={text} />;
}

describe("a view kept mounted on a phone, on stand-ins", () => {
	it("stays mounted, hidden, while Chat shows, and shows the same mount again", async () => {
		page = await codingStandIns(
			{
				address: address(["~thing", plan]),
				viewport: PHONE,
				facets: [{ name: "kept-card", facet: keptCard }],
				serve: [standIn(CardKind, () => ({ size: constant("big") })), sessionModels()],
				thingsInDeployFix: [{ thing: plan, kind: CardKind.name, name: "Plan", ticks: ["use"] }],
			},
			context,
		);
		const field = await present("[data-kept-card]");
		assert.ok(field instanceof HTMLInputElement);
		await page.user.type(field, "kept");
		await page.user.click(await present(`[data-coding-chip='${CHAT}'] button[role='tab']`));
		await waitFor(() => assert.equal(chatHidden(), false, "Chat shows"));
		await waitFor(() => assert.ok(field.closest(`[data-coding-strip-kept='${PLAN}']`) !== null, "Plan kept, hidden"));
		assert.ok(document.querySelector("[data-kept-card]") === field, "the same mount");
		await page.user.click(await present(`[data-coding-chip='${PLAN}'] button[role='tab']`));
		await waitFor(() => assert.ok(field.closest(`[data-coding-strip-body='${PLAN}']`) !== null, "Plan shows"));
		assert.ok(document.querySelector("[data-kept-card]") === field, "the same mount, shown");
		assert.equal(field.value, "kept", "its state kept");
		assert.equal(chatHidden(), true, "the transcript hidden");
		assert.deepEqual(page.errors, []);
	});
});
