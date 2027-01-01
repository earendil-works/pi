// A session's area on a phone (`session-strip.tsx`, `area-moves.ts`; target §20 "The session frame", §21 "Back, reload,
// links") in a page (`test/coding-page.tsx`), from the side entries and cards of `test/plugins/coding-side`,
// a card (the chrome's test kind) in Deploy fix and its real conversation, with the exact
// history moves of each step: the + sheet offers entries not open, disappearing with its last pick;
// a pick shows its entry under the strip (Chat, then the entry with ×), the transcript hidden, a step, and Back returns
// to Chat; between views is a replace, so Back from any view lands on Chat, the transcript still mounted. An entry's
// `go` replaces on a phone. An agent's open adds a tab with a dot and switches nothing; a tap shows it and clears
// the dot. Closing the shown tab restores the previous view in place and lets the thing be recalled. A thing's view
// with `keepMounted` stays mounted, hidden, while Chat shows. A plugin's `SessionStripView` with `replaces` drawing no
// strip, but a title bar item and a drawer over the area's tabs (`test/plugins/coding-tabs-replaced`): the drawer lists
// the views, the things not open and the entries; a pick of an entry or a thing shows it, taking the drawer's entry,
// and Back returns to Chat; a view closes from it. The scrolling row, the transcript's visibility and the drawer's swipe
// in a browser: `session-strip.test.ts` (ERNDL-1768).

// roam-test: plugins test/plugins/transcript-answer test/plugins/chrome-kinds

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, type ThingId, Translations } from "@earendil-works/pi-roam/v1";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage, ComponentPageOptions } from "@earendil-works/pi-roam/v1/testing/component";
import { DescriptionIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { at, codingPage, written } from "../../../test/coding-page.tsx";
import { CardKind, label } from "../../../test/plugins/chrome-kinds/contract.ts";
import { chromeKindsPlugin } from "../../../test/plugins/chrome-kinds/plugin.ts";
import chromeKinds from "../../../test/plugins/chrome-kinds/web.tsx";
import codingSide from "../../../test/plugins/coding-side/web.tsx";
import codingTabsReplaced from "../../../test/plugins/coding-tabs-replaced/web.tsx";
import { absent, back, gone, here, present } from "../../../test/world-page.tsx";
import { addView, pieceAt, press, step } from "./app-page.ts";

const NOTES = "roam-test-coding-side.notes";
const OTHER = "roam-test-coding-side.other";
/** The transcript's pane id. */
const CHAT = "transcript";
let page: ComponentPage;
/** Deploy fix's address in the coding app. */
let chat: string;
/** A card in Deploy fix, named Plan: a thing with views; its pane id in the area. */
let plan: ThingId;
let PLAN: string;

/** The address of Deploy fix in the coding app with its piece `piece` (none: no piece). */
const address = (piece: readonly string[] = []): string => pieceAt(chat, piece);

/** Waits for the address `url`. */
function landed(url: string): Promise<void> {
	return waitFor(() => assert.equal(here(), url));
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

/** The side entries and the cards' views. */
const FACETS = [
	{ name: "coding-side", facet: codingSide },
	{ name: "chrome-kinds", facet: chromeKinds },
];

/**
 * Deploy fix on a phone, a Participant's of Pi: they write in it, and make nothing there (no New… in the "+"); with
 * `card`, Plan in it. Opened at `piece`.
 */
async function deployFix(
	options: Pick<ComponentPageOptions, "facets"> & { readonly conversations?: boolean },
	card: boolean,
	piece?: (plan: ThingId) => readonly string[],
): Promise<void> {
	const made = await codingPage(
		{ viewport: PHONE, as: "outsider", ...options },
		async ({ pi, p3, deployFix, thing, role }) => {
			await role(pi, "participant");
			if (card) plan = await thing(CardKind, "Plan", deployFix);
			chat = at([pi, p3, deployFix]);
			return { address: piece === undefined ? chat : address(piece(plan)) };
		},
	);
	PLAN = `thing:${plan}`;
	page = made.page;
	if (options.conversations !== true || !card) return;
	await present("[data-transcript]");
	await (await written(page, made.deployFix)).call({ tool: "thing_open", what: plan, result: "ok" }, context);
}

/** Deploy fix with the side entries; given `card`, Plan in it and its conversation the agent opened it in. */
async function opened(card: boolean): Promise<void> {
	await deployFix({ facets: FACETS, conversations: card }, card);
	await present("[data-coding-strip] [data-coding-add]");
	await page.loaded();
}

describe("a session's area on a phone", () => {
	it("switches and closes views from the same ⋯ sheet, keeping Chat and leaving no sheet in history", async () => {
		await opened(false);
		const trigger = "[data-coding-strip] [data-pane-group-menu]";
		const menu = "[data-pane-menu]";
		const start = step();
		await press(page, trigger);
		await present(menu);
		assert.equal(document.querySelectorAll("[data-pane-pick]").length, 1, "Chat alone");
		assert.ok(absent(`${menu} [data-tab-menu-close], ${menu} [data-pane-close]`), "nothing to close");
		await back();
		await gone(menu);
		await addView(page, NOTES);
		await landed(address(["~side", NOTES]));
		await press(page, trigger);
		await present(menu);
		await back();
		await gone(menu);
		assert.equal(step(), start + 1);
		await addView(page, OTHER);
		await landed(address(["~side", OTHER]));
		await press(page, trigger);
		await press(page, `[data-pane-pick='side:${NOTES}']`);
		await gone(menu);
		await landed(address(["~side", NOTES]));
		assert.equal(step(), start + 1, "switching tabs replaces the current view");
		await press(page, trigger);
		await present(menu);
		await page.user.click(page.screen.getByRole("button", { name: "Close others" }));
		await gone(menu);
		assert.deepEqual(chips(), [CHAT, `side:${NOTES}`]);
		await press(page, trigger);
		await present(menu);
		await page.user.click(page.screen.getByRole("button", { name: "Close" }));
		await gone(menu);
		await landed(address());
		assert.deepEqual(chips(), [CHAT]);
	});

	it("shows an entry under the strip from the + sheet, a step, and Back returns to Chat", async () => {
		await opened(false);
		assert.deepEqual(chips(), [CHAT], "Chat alone, with the +");
		let seen = page.moves.length;
		await addView(page, NOTES);
		await landed(address(["~side", NOTES]));
		await present("[data-side-entry='notes']");
		assert.deepEqual(
			page.moves.slice(seen),
			[
				{ kind: "push", to: address() },
				{ kind: "traverse", to: address() },
				{ kind: "push", to: address(["~side", NOTES]) },
			],
			"the pick shows the entry",
		);
		await press(page, "[data-coding-strip] [data-coding-add]");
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
		seen = page.moves.length;
		assert.deepEqual(chips(), [CHAT, `side:${NOTES}`]);
		assert.equal(chatHidden(), true, "the transcript hidden");
		await press(page, "[data-side-go]");
		await landed(address(["~side", NOTES, "start-next"]));
		assert.deepEqual(
			page.moves.slice(seen),
			[{ kind: "replace", to: address(["~side", NOTES, "start-next"]) }],
			"an entry's go replaces on a phone",
		);
		await back();
		await landed(address());
		await gone("[data-side-entry]");
		assert.equal(chatHidden(), false, "Chat shows");
	});

	it("replaces between two views, so Back from any view lands on Chat, the transcript kept mounted", async () => {
		await opened(true);
		const composer = await present("[data-coding-area] [data-composer]");
		composer.dataset.kept = "yes";
		let seen = page.moves.length;
		await press(page, `[data-thing-open='${plan}']`);
		await landed(address(["~thing", plan]));
		await present(`[data-coding-view='${PLAN}']`);
		assert.deepEqual(
			page.moves.slice(seen),
			[{ kind: "push", to: address(["~thing", plan]) }],
			"Chat to a view: a step",
		);
		seen = page.moves.length;
		await addView(page, NOTES);
		await landed(address(["~side", NOTES]));
		assert.deepEqual(
			page.moves.slice(seen),
			[
				{ kind: "push", to: address(["~thing", plan]) },
				{ kind: "traverse", to: address(["~thing", plan]) },
				{ kind: "replace", to: address(["~side", NOTES]) },
			],
			"a view to another: a replace",
		);
		seen = page.moves.length;
		await press(page, `[data-coding-chip='${PLAN}'] button[role='tab']`);
		await landed(address(["~thing", plan]));
		assert.deepEqual(
			page.moves.slice(seen),
			[{ kind: "replace", to: address(["~thing", plan]) }],
			"a tab from a view to another: a replace",
		);
		await back();
		await landed(address());
		await waitFor(() =>
			assert.equal(
				document.querySelector<HTMLElement>("[data-coding-area] [data-composer]")?.dataset.kept,
				"yes",
				"the transcript kept mounted",
			),
		);
	});

	it("moves keyboard focus between tabs without changing the address until activation", async () => {
		await opened(false);
		await addView(page, NOTES);
		await landed(address(["~side", NOTES]));
		const notes = await present(`[data-coding-chip='side:${NOTES}'] [role=tab]`);
		const chat = await present(`[data-coding-chip='${CHAT}'] [role=tab]`);
		notes.focus();
		const before = page.moves.length;
		await page.user.keyboard("{ArrowLeft}");
		assert.ok(document.activeElement === chat, "Chat focused");
		assert.equal(notes.getAttribute("aria-selected"), "true");
		assert.equal(page.moves.length, before, "focus made no history");
		await page.user.keyboard("{Enter}");
		await landed(address());
		assert.equal(chat.getAttribute("aria-selected"), "true");
	});

	it("offers only the active view's close and hides + once both entries are open", async () => {
		await opened(false);
		await addView(page, NOTES);
		await landed(address(["~side", NOTES]));
		await addView(page, OTHER);
		await landed(address(["~side", OTHER]));
		await gone("[data-coding-add]");
		await gone("[data-coding-add-menu]");
		assert.deepEqual(chips(), [CHAT, `side:${NOTES}`, `side:${OTHER}`]);
		assert.equal(document.querySelectorAll("[data-coding-chip-close]").length, 1);
		await press(page, `[data-coding-chip-close='side:${OTHER}']`);
		await landed(address(["~side", NOTES]));
		await present(`[data-coding-chip-close='side:${NOTES}']`);
		await present("[data-coding-add]");
		assert.deepEqual(chips(), [CHAT, `side:${NOTES}`]);
		await back();
		await landed(address());
		await gone("[data-coding-chip-close]");
	});

	it("adds the agent's open as a tab with a dot, switching nothing; a tap shows it and the dot goes; × on it shows Chat in place", async () => {
		await opened(true);
		const before = { moves: page.moves.length, index: step() };
		await press(page, `[data-thing-show='${plan}']`);
		await present(`[data-coding-unseen='${PLAN}']`);
		assert.deepEqual({ moves: page.moves.length, index: step() }, before, "no history step");
		assert.equal(here(), address());
		assert.equal(chatHidden(), false, "Chat still shows");
		await waitFor(() =>
			assert.ok(
				document.querySelector(`[data-coding-chip='${PLAN}']`)?.textContent?.startsWith("Plan"),
				"Plan's tab",
			),
		);
		let seen = page.moves.length;
		await press(page, `[data-coding-chip='${PLAN}'] button[role='tab']`);
		await landed(address(["~thing", plan]));
		await gone(`[data-coding-unseen='${PLAN}']`);
		assert.deepEqual(page.moves.slice(seen), [{ kind: "push", to: address(["~thing", plan]) }], "a tap shows it");
		seen = page.moves.length;
		await press(page, `[data-coding-chip-close='${PLAN}']`);
		await landed(address());
		// In place, and back onto the entry below it, which shows Chat already: no Back lands on Chat twice.
		assert.deepEqual(
			page.moves.slice(seen),
			[
				{ kind: "replace", to: address() },
				{ kind: "traverse", to: address() },
			],
			"× closes it in place",
		);
		await gone(`[data-coding-chip='${PLAN}']`);
		// The closed thing can be recalled again.
		assert.deepEqual(chips(), [CHAT]);
		await press(page, "[data-coding-strip] [data-coding-add]");
		await present(`[data-coding-add-item='${NOTES}']`);
		const closed = await present(`[data-coding-add-thing='${plan}']`);
		assert.equal(closed.textContent, "Plan");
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

describe("a view kept mounted on a phone", () => {
	it("stays mounted, hidden, while Chat shows, and shows the same mount again", async () => {
		await deployFix({ facets: [{ name: "kept-card", facet: keptCard }] }, true, (plan) => ["~thing", plan]);
		const field = await present("[data-kept-card]");
		assert.ok(field instanceof HTMLInputElement);
		await page.user.type(field, "kept");
		await press(page, `[data-coding-chip='${CHAT}'] button[role='tab']`);
		await waitFor(() => assert.equal(chatHidden(), false, "Chat shows"));
		await waitFor(() => assert.ok(field.closest(`[data-coding-strip-kept='${PLAN}']`) !== null, "Plan kept, hidden"));
		assert.ok(document.querySelector("[data-kept-card]") === field, "the same mount");
		await press(page, `[data-coding-chip='${PLAN}'] button[role='tab']`);
		await waitFor(() => assert.ok(field.closest(`[data-coding-strip-body='${PLAN}']`) !== null, "Plan shows"));
		assert.ok(document.querySelector("[data-kept-card]") === field, "the same mount, shown");
		assert.equal(field.value, "kept", "its state kept");
		assert.equal(chatHidden(), true, "the transcript hidden");
	});
});

describe("a redesigned strip on a phone", () => {
	/** Deploy fix on a phone with Plan in it, the strip replaced; its drawer opened from the title bar's item. */
	async function drawer(): Promise<void> {
		await deployFix({ facets: [...FACETS, { name: "coding-tabs-replaced", facet: codingTabsReplaced }] }, true);
		await press(page, "[data-title-bar-slot] [data-test-tabs='1']");
		await present("[data-test-tabs-drawer='open']");
		await page.loaded();
	}

	it("lists the views, the things not open and the entries; a pick shows it, Back returns to Chat", async () => {
		await drawer();
		assert.ok(absent("[data-coding-strip]"), "no strip");
		assert.deepEqual(
			[...document.querySelectorAll<HTMLElement>("[data-test-view]")].map((view) => view.dataset.testView),
			[CHAT],
		);
		await present(`[data-test-thing='${plan}']`);
		await present(`[data-test-entry='${NOTES}']`);
		const before = step();
		await press(page, `[data-test-entry='${NOTES}']`);
		await landed(address(["~side", NOTES]));
		await present("[data-side-entry='notes']");
		assert.equal(step(), before, "the drawer's entry taken");
		await present("[data-test-tabs-drawer='closed']");
		await back();
		await landed(address());
		await gone("[data-side-entry]");
		await press(page, "[data-title-bar-slot] [data-test-tabs='2']");
		await press(page, `[data-test-thing='${plan}']`);
		await landed(address(["~thing", plan]));
		await gone(`[data-test-thing='${plan}']`);
	});

	it("closes a view from the drawer", async () => {
		await drawer();
		await press(page, `[data-test-entry='${NOTES}']`);
		await landed(address(["~side", NOTES]));
		await press(page, "[data-title-bar-slot] [data-test-tabs='2']");
		await press(page, `[data-test-close='side:${NOTES}']`);
		await landed(address());
		await gone(`[data-test-view='side:${NOTES}']`);
	});
});
