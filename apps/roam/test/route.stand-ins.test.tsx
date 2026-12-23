// The address's two parts on page stand-ins (`src/api/v1/web/route.ts`, target §21 "Modal routes"), as the page's
// history owner moves them: opening a modal route is a step that keeps the page's screen (its key) and renders nothing
// reading the page's part; from an open sheet it takes the sheet's entry and copies no sheet's marker, so the sheet
// closes. A modal route is one entry: a step to the same page under the same modal route (another piece) is made in
// place, decided from the address, the key kept; one under another modal route is a step; the modal route's own replace
// is written only while the entry still names it, over the page's part as the entry has it then, so one after a Close
// (also one asked while the Close is on its way) writes nothing. Close goes back to the entry below where it is the
// page without the modal route, so Forward opens it again, else closes in place keeping the key (a cold link never
// leaves the site); it closes the sheets over the modal route first, so Back never opens it again; a step to the page
// under it closes it. A step to another page drops it, unless the address it goes to names one; a correction of the
// page keeps it, and one asked while a Close is on its way brings none back; a host's replace (`replaceAddress`) writes
// both parts as given, written also where the page is. An address typed with the modal route before the page's query is
// written with it last at the page's start, no step. The browser's run of the same:
// `plugins/chrome/test/me-modal-route.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { navigate, redirect, type Sheet, useScreenId, useSheet } from "@earendil-works/pi-roam/v1/web";
import { mayTakeFocus, type Route, useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { fireEvent, waitFor } from "@testing-library/dom";
import { useEffect } from "react";
import { closeModalRoute, modalRoutePath, replaceAddress, replaceModalRoute } from "../src/api/v1/web/route.ts";

/** The modal route the cases open. */
const MODAL_ROUTE = ids.modalRoute("x-test.modal-route");

/** The page the cases start on. */
const PAGE = "/w/pi?app=x-test.app";

/** `PAGE` with the modal route open at `piece`. */
const over = (piece: readonly string[] = []) => modalRoutePath(PAGE, MODAL_ROUTE, piece);

/** What the probe drew last: the page's route, its screen's key. */
const drew: { route?: Route; screen?: string } = {};

/** A reader of the page's part of the address and its screen, and a sheet handed up. */
function PageReader({ kept }: { readonly kept: (sheet: Sheet) => void }) {
	drew.route = useRoute();
	drew.screen = useScreenId();
	const sheet = useSheet();
	useEffect(() => kept(sheet), [kept, sheet]);
	return sheet.isOpen("s") ? <p data-sheet="">open</p> : null;
}

let page: PageStandIns | undefined;

afterEach(async () => {
	const done = page;
	page = undefined;
	if (done === undefined) return;
	try {
		assert.deepEqual(done.errors, []);
	} finally {
		await done.close(context);
	}
});

/** A page at `address` drawing the reader; its sheets. */
async function opened(address = PAGE): Promise<{ readonly page: PageStandIns; readonly sheet: () => Sheet }> {
	page = await pageStandIns({ address }, context);
	const got: { sheet?: Sheet } = {};
	page.render(
		<PageReader
			kept={(sheet) => {
				got.sheet = sheet;
			}}
		/>,
	);
	await waitFor(() => assert.ok(got.sheet !== undefined, "drawn"));
	return { page, sheet: () => got.sheet! };
}

/** The current entry's state. */
const state = () => history.state as Record<string, unknown>;

describe("taking the focus on arrival", () => {
	it("yields to a press until the next screen or target, not a correction or a modal route", async () => {
		const { page } = await opened("/at/w/pi?from=x-test.app");
		assert.equal(mayTakeFocus(), true, "cold arrival");
		const root = document.body.appendChild(document.createElement("main"));
		root.tabIndex = -1;
		root.setAttribute("data-command-scope", "main");
		const blank = root.appendChild(document.createElement("p"));
		const button = root.appendChild(document.createElement("button"));
		fireEvent.pointerDown(blank);
		root.focus();
		fireEvent.keyDown(root, { key: "a" });
		assert.equal(mayTakeFocus(), true, "nothing pressed but the page itself");
		fireEvent.pointerDown(button.appendChild(document.createElement("span")));
		assert.equal(mayTakeFocus(), false, "the reader pressed while it loaded");
		redirect(PAGE);
		assert.equal(mayTakeFocus(), false, "resolving the same target keeps the press");
		navigate(over());
		page.back();
		assert.equal(mayTakeFocus(), false, "still the same screen after closing a modal route");
		navigate("/w/pi/-/tab?app=x-test.app");
		fireEvent.keyUp(document.body);
		fireEvent.click(document.body);
		fireEvent.wheel(document.body);
		assert.equal(mayTakeFocus(), true, "a step on the same target, the press that made it finished");
		button.focus();
		assert.equal(mayTakeFocus(), true, "a page-made focus move");
		fireEvent.keyDown(button, { key: "Escape" });
		assert.equal(mayTakeFocus(), false, "a key after arrival keeps the focus with the reader");
		redirect("/w/pi/other?app=x-test.app");
		assert.equal(mayTakeFocus(), true, "another target in place");
		button.blur();
		fireEvent.keyDown(document.body, { key: "Tab" });
		button.focus();
		assert.equal(mayTakeFocus(), false, "Tab reached a control");
	});
});

describe("opening a modal route", () => {
	it("is a step that keeps the page's screen and renders nothing reading the page's part", async () => {
		const { page } = await opened();
		const [route, screen] = [drew.route, drew.screen];
		page.rendered("PageReader");
		const before = page.log.moves.length;
		navigate(over(["sign-ins"]));
		assert.deepEqual(page.log.moves.slice(before), [{ kind: "push", to: over(["sign-ins"]) }]);
		assert.deepEqual(page.history.urls(), [PAGE, over(["sign-ins"])]);
		assert.equal(state().roamEntry, screen, "the page's key kept");
		assert.deepEqual(page.rendered("PageReader"), [], "nothing reading the page's part rendered");
		assert.ok(drew.route === route && drew.screen === screen, "the same route and screen");
	});

	it("from an open sheet takes the sheet's entry, its marker left behind, so the sheet closes", async () => {
		const { page, sheet } = await opened();
		const screen = drew.screen;
		sheet().open("s");
		await waitFor(() => assert.ok(document.querySelector("[data-sheet]") !== null, "the sheet open"));
		assert.ok("roamSheet" in state(), "the sheet's entry");
		const before = page.log.moves.length;
		navigate(over());
		assert.deepEqual(page.log.moves.slice(before), [{ kind: "replace", to: over() }]);
		assert.deepEqual(state(), { roamEntry: screen }, "the key alone");
		await waitFor(() => assert.ok(document.querySelector("[data-sheet]") === null, "the sheet closed"));
		page.back();
		assert.equal(page.history.url, PAGE, "Back: the page under it");
	});
});

// Review round 2 (A.2, A.3): a section was a step of its own, and a late fallback brought a closed modal route back.
describe("inside a modal route: one entry", () => {
	it("a step to the same page under the same modal route is made in place, the key kept", async () => {
		const { page } = await opened();
		const screen = drew.screen;
		navigate(over());
		const before = page.log.moves.length;
		navigate(over(["sign-ins"]));
		navigate(over(["profile"]));
		assert.deepEqual(page.log.moves.slice(before), [
			{ kind: "replace", to: over(["sign-ins"]) },
			{ kind: "replace", to: over(["profile"]) },
		]);
		assert.deepEqual([page.history.urls(), state().roamEntry], [[PAGE, over(["profile"])], screen]);
		page.back();
		assert.equal(page.history.url, PAGE, "one Back closes it");
		page.forward();
		assert.equal(page.history.url, over(["profile"]), "Forward opens it at its last piece");
	});

	it("a step to the same page under another modal route is a step", async () => {
		const { page } = await opened();
		navigate(over());
		navigate(modalRoutePath(PAGE, ids.modalRoute("x-test.other")));
		assert.deepEqual(page.history.urls(), [PAGE, over(), `${PAGE}&modal=x-test.other`]);
	});

	it("its own replace changes its piece over the page's part as the entry has it", async () => {
		const { page } = await opened(over());
		redirect("/w/pi?view=x-test.view");
		replaceModalRoute(MODAL_ROUTE, ["sign-ins"]);
		assert.deepEqual(page.history.urls(), ["/w/pi?view=x-test.view&modal=x-test.modal-route/sign-ins"]);
	});

	it("its own replace after a Close writes nothing, also one asked while the Close is on its way", async () => {
		const { page } = await opened();
		navigate(over());
		closeModalRoute();
		replaceModalRoute(MODAL_ROUTE, ["sign-ins"]);
		await waitFor(() => assert.equal(page.history.index, 0, "back"));
		const before = page.log.moves.length;
		replaceModalRoute(MODAL_ROUTE, ["profile"]);
		assert.deepEqual(page.log.moves.slice(before), [], "nothing written after it");
		assert.deepEqual(page.history.urls(), [PAGE, over()], "nothing written on its way either");
	});

	it("another modal route's replace writes nothing", async () => {
		const { page } = await opened(over());
		const before = page.log.moves.length;
		replaceModalRoute(ids.modalRoute("x-test.other"), ["a"]);
		assert.deepEqual([page.log.moves.slice(before), page.history.url], [[], over()]);
	});
});

describe("closing a modal route", () => {
	it("goes back to the page below it, so Forward opens it again", async () => {
		const { page } = await opened();
		navigate(over());
		const before = page.log.moves.length;
		closeModalRoute();
		await waitFor(() => assert.equal(page.history.index, 0, "back"));
		assert.deepEqual(page.log.moves.slice(before), [{ kind: "traverse", to: PAGE }], "nothing written");
		page.forward();
		assert.equal(page.history.url, over(), "Forward opens it again");
	});

	it("in place where the page came with it (a cold link), keeping its key, never leaving the site", async () => {
		const { page } = await opened(over(["sign-ins"]));
		const screen = drew.screen;
		const before = page.log.moves.length;
		closeModalRoute();
		assert.deepEqual(page.log.moves.slice(before), [{ kind: "replace", to: PAGE }]);
		assert.deepEqual([page.history.urls(), state()], [[PAGE], { roamEntry: screen }]);
	});

	// Review round 2 (A, lower priority): from a sheet over the modal route, Close replaced the sheet's entry, Back
	// reopening it.
	it("closes the sheets over it first, so Back never opens it again", async () => {
		const { page, sheet } = await opened();
		navigate(over());
		sheet().open("s");
		await waitFor(() => assert.ok(document.querySelector("[data-sheet]") !== null, "the sheet open"));
		navigate(PAGE);
		await waitFor(() => assert.equal(page.history.index, 0, "back to the page under it"));
		await waitFor(() => assert.ok(document.querySelector("[data-sheet]") === null, "the sheet closed"));
		assert.equal(page.history.urls()[1], over(), "Forward: the modal route, the sheet's entry after it");
	});

	it("is what a step to the page under it does", async () => {
		const { page } = await opened();
		navigate(over());
		const before = page.log.moves.length;
		navigate(PAGE);
		await waitFor(() => assert.equal(page.history.index, 0, "back"));
		assert.deepEqual(page.log.moves.slice(before), [{ kind: "traverse", to: PAGE }], "no entry pushed");
	});
});

describe("the page's own moves under a modal route", () => {
	it("a step to another page drops it, unless the address names one", async () => {
		const { page } = await opened(over());
		const screen = drew.screen;
		navigate("/w/pi/a?app=x-test.app");
		assert.equal(page.history.url, "/w/pi/a?app=x-test.app", "dropped");
		assert.notEqual(state().roamEntry, screen, "another screen");
		navigate(modalRoutePath("/w/pi/b", MODAL_ROUTE));
		assert.equal(page.history.url, "/w/pi/b?modal=x-test.modal-route", "named, kept");
	});

	it("a correction keeps it, written last, and the key", async () => {
		const { page } = await opened(over(["sign-ins"]));
		const screen = drew.screen;
		redirect("/w/pi?view=x-test.view");
		assert.deepEqual(
			[page.history.urls(), state().roamEntry],
			[["/w/pi?view=x-test.view&modal=x-test.modal-route/sign-ins"], screen],
			"the modal route kept, last, and the key",
		);
	});

	it("a correction asked while a Close is on its way brings none back", async () => {
		const { page } = await opened();
		navigate(over());
		closeModalRoute();
		redirect("/w/pi?view=x-test.view");
		await waitFor(() => assert.equal(page.history.index, 0, "back"));
		assert.deepEqual(
			page.history.urls(),
			["/w/pi?view=x-test.view", over()],
			"corrected without it; Forward keeps it",
		);
	});
});

// Review round 2 (A.1): a host's replace to the page without the modal route kept it, writing nothing, the host left
// waiting.
describe("a host's replace (replaceAddress)", () => {
	it("writes the page without the modal route as given: it closes in place, the key kept", async () => {
		const { page } = await opened(over(["sign-ins"]));
		const screen = drew.screen;
		const before = page.log.moves.length;
		replaceAddress(PAGE);
		assert.deepEqual(page.log.moves.slice(before), [{ kind: "replace", to: PAGE }]);
		assert.deepEqual([page.history.urls(), state().roamEntry], [[PAGE], screen]);
	});

	it("writes a modal route as given, last, and writes also where the page is", async () => {
		const { page } = await opened();
		const before = page.log.moves.length;
		replaceAddress("/w/pi?modal=x-test.modal-route/a&app=x-test.app");
		replaceAddress(over(["a"]));
		assert.deepEqual(page.log.moves.slice(before), [
			{ kind: "replace", to: over(["a"]) },
			{ kind: "replace", to: over(["a"]) },
		]);
	});
});

describe("an address typed with the modal route before the page's query", () => {
	it("is written with the modal route last at the page's start, no step", async () => {
		const { page } = await opened("/w/pi?modal=x-test.modal-route/a&app=x-test.app");
		assert.deepEqual(page.log.moves, [{ kind: "replace", to: over(["a"]) }]);
		assert.deepEqual(page.history.urls(), [over(["a"])]);
	});
});

// A tap on a rail row whose switch seemed stuck did nothing: its arrival address was where the page was already.
describe("a step to the arrival address the page is at", () => {
	/** An arrival address, as a link by a target's ids writes it. */
	const ARRIVAL = "/at/w/pi?from=x-test.app";

	it("renews its entry, a new screen at the same address", async () => {
		const { page } = await opened(ARRIVAL);
		assert.equal(drew.route?.kind, "at");
		const screen = drew.screen;
		const before = page.log.moves.length;
		navigate(ARRIVAL);
		assert.deepEqual(page.log.moves.slice(before), [{ kind: "replace", to: ARRIVAL }]);
		assert.deepEqual(page.history.urls(), [ARRIVAL], "no entry pushed");
		await waitFor(() => assert.notEqual(drew.screen, screen, "a new screen"));
	});

	it("from under an open sheet closes it, then renews the entry under it", async () => {
		const { page, sheet } = await opened(ARRIVAL);
		const screen = drew.screen;
		sheet().open("s");
		await waitFor(() => assert.ok(document.querySelector("[data-sheet]") !== null, "the sheet open"));
		navigate(ARRIVAL);
		await waitFor(() => assert.ok(document.querySelector("[data-sheet]") === null, "the sheet closed"));
		await waitFor(() => assert.notEqual(drew.screen, screen, "a new screen"));
		assert.equal(page.history.index, 0, "on the entry under the sheet");
		assert.equal(page.history.url, ARRIVAL);
	});

	it("a full address the page is at, from under an open sheet, only closes it", async () => {
		const { page, sheet } = await opened();
		const screen = drew.screen;
		sheet().open("s");
		await waitFor(() => assert.ok(document.querySelector("[data-sheet]") !== null, "the sheet open"));
		navigate(PAGE);
		await waitFor(() => assert.ok(document.querySelector("[data-sheet]") === null, "the sheet closed"));
		await waitFor(() => assert.equal(page.history.index, 0, "back on the page's entry"));
		assert.equal(drew.screen, screen, "the same screen");
	});
});
