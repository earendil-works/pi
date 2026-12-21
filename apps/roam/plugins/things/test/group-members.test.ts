// A group page's members (`group-view.tsx`) in a browser, on the real store: Add member and Remove for its manager
// alone; its manager's Add member sheet lists only persons, filtered by words, adds the pick live and closes, and Back
// closes it first; Remove takes a person's own rows, and a person in only through a provider has none; a member's name
// opens their person page through the view host; the sheet commits only one pick while its write is on its way, shows a
// stale pick's refusal and takes picks again; on a phone a long name wraps and Remove stays on screen under it, each a
// 48 px tap target; the page reads the plugins' titles once, not per member; Remove takes one press while out and says
// another source keeps them in. Skipped without `PI_ROAM_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, ids, PHONE, pageWorld } from "@earendil-works/pi-roam/v1/testing";
import { gatedFrames, gateFrames, heldFrames, releaseFrames, THINGS_PROBE } from "../../../test/page-tools.ts";
import { closeSheet, memberSheet, withKids } from "./group-page.ts";

describe("a group's manager", { skip: BROWSER_SKIP }, () => {
	it("is the only one offered Add member and Remove (an Editor here is not)", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE] });
		try {
			const { kids, leo } = await withKids(w);
			await w.probe("group", { g: kids });
			await w.shows(`[data-things-member="${leo}"]`);
			await memberSheet(w, leo);
			await w.shows(`[data-things-member-open="${leo}"]`);
			assert.ok(await w.gone(`[data-things-member-remove="${leo}"]`), "Remove only for the group's manager");
			await closeSheet(w);
			assert.ok(await w.gone("[data-things-add-member]"), "Add member only for the group's manager");
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("adds a person from the sheet (persons, by words), removes one; no Remove on a provider's only", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner" });
		try {
			const { kids, leo } = await withKids(w);
			const kim = await w.person("Kim");
			const tom = await w.person("Tom");
			await w.group("Kids club");
			const ann = await w.person("Ann");
			await w.store((store, ctx) =>
				store.addToGroup(
					{
						group: kids,
						person: ids.person(ann),
						source: { kind: "plugin", plugin: ids.plugin("pi.sign-in"), name: "radius" },
					},
					ctx,
				),
			);
			await w.recordFrames();
			await w.probe("group", { g: kids });
			await w.shows(`[data-things-member="${ann}"]`);
			await memberSheet(w, ann);
			assert.ok(await w.gone(`[data-things-member-remove="${ann}"]`), "a provider's row stays: no Remove");
			await closeSheet(w);
			// The picker is held only while the sheet is open.
			assert.ok(!(await w.holds()).some(({ contract }) => contract === "pi.things.picker-list"));
			await w.page.browser.click("[data-things-add-member]");
			await w.shows(`[data-things-add-member-sheet] [data-things-pick="person/${kim}"]`);
			assert.ok(
				await w.page.browser.evaluate(
					`[...document.querySelectorAll("[data-things-add-member-sheet] [data-things-pick]")]
						.every((row) => row.dataset.thingsPick.startsWith("person/"))`,
				),
				"no group offered",
			);
			await w.page.browser.type("[data-things-add-member-sheet] [data-things-picker-query]", "ki");
			await w.page.browser.wait(`document.querySelector('[data-things-pick="person/${tom}"]') === null`);
			await w.page.browser.click(`[data-things-pick="person/${kim}"]`);
			await w.page.browser.wait(`document.querySelector("[data-things-add-member-sheet]") === null`);
			await w.shows(`[data-things-member="${kim}"]`);
			// Back closes a sheet first.
			await w.page.browser.click("[data-things-add-member]");
			await w.shows("[data-things-add-member-sheet]");
			await w.page.browser.back();
			await w.page.browser.wait(`document.querySelector("[data-things-add-member-sheet]") === null`);
			await w.shows(`[data-things-group="${kids}"]`);
			// Remove takes Leo's own row; his provider's keeps him in.
			await memberSheet(w, leo);
			await w.page.browser.click(`[data-things-member-remove="${leo}"]`);
			await w.page.browser.wait(
				`!document.querySelector('[data-things-member="${leo}"]')?.textContent.includes("Added by hand")`,
			);
			await w.page.browser.wait(`document.querySelector("[data-things-member-sheet]") === null`);
			await memberSheet(w, leo);
			assert.ok(await w.gone(`[data-things-member-remove="${leo}"]`));
			assert.deepEqual(w.page.browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("a member's name opens their person page through the view host, rendered through the group", async () => {
		// Opus, ERNDL-1273 round 1 (M1): a member here only through the group opened "Not available".
		const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner" });
		try {
			const { kids, leo } = await withKids(w);
			await w.probe("group", { g: kids });
			await memberSheet(w, leo);
			await w.page.browser.click(`[data-things-member-open="${leo}"]`);
			await w.page.browser.wait(
				`document.querySelector('[data-tab="person"] [data-things-person="${leo}"] [data-things-name]')?.textContent === "Leo"`,
			);
			await w.page.browser.wait(
				`document.querySelector('[data-things-person-through="${kids}"]')?.textContent === "through Kids"`,
			);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});

// Page audit round 2 (things-a P4): Remove stayed live while its call was out, and promised a removal another source
// undid.
describe("a member's Remove", { skip: BROWSER_SKIP }, () => {
	it("takes one press while its call is out, and says another source keeps them in", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner" });
		try {
			const { kids, leo } = await withKids(w);
			const browser = w.page.browser;
			await w.recordFrames();
			await w.probe("group", { g: kids });
			await memberSheet(w, leo);
			await browser.wait(
				`document.querySelector('[data-things-member-sheet="${leo}"]')?.textContent.includes("stays in Kids through another source")`,
			);
			const remove = `[data-things-member-remove="${leo}"]`;
			await gateFrames(w.page, "");
			await browser.click(remove);
			await gatedFrames(w.page);
			// A real second press while the first's call is held back.
			const box = await browser.box(remove);
			for (const type of ["mousePressed", "mouseReleased"])
				await browser.call("Input.dispatchMouseEvent", {
					type,
					x: box.x + box.width / 2,
					y: box.y + box.height / 2,
					button: "left",
					clickCount: 1,
				});
			const calls = (await heldFrames(w.page)).filter((frame) => frame.kind === "call");
			assert.equal(calls.length, 1, "one removal");
			await releaseFrames(w.page);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});
});

describe("the Add member sheet", { skip: BROWSER_SKIP }, () => {
	it("commits only the first pick while its write is on its way", async () => {
		// Astra, ERNDL-1273 round 1: a second pick during a slow write added a second person.
		const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner" });
		try {
			const kids = await w.group("Kids");
			const [leo, kim] = [await w.person("Leo"), await w.person("Kim")];
			const browser = w.page.browser;
			await w.recordFrames();
			await w.probe("group", { g: kids });
			await browser.click("[data-things-add-member]");
			const [first, second] = [`[data-things-pick="person/${leo}"]`, `[data-things-pick="person/${kim}"]`];
			await w.shows(first);
			await gateFrames(w.page, "");
			await browser.click(first);
			await gatedFrames(w.page);
			// A real click on the second row while the first's call is held back.
			const box = await browser.box(second);
			for (const type of ["mousePressed", "mouseReleased"])
				await browser.call("Input.dispatchMouseEvent", {
					type,
					x: box.x + box.width / 2,
					y: box.y + box.height / 2,
					button: "left",
					clickCount: 1,
				});
			await releaseFrames(w.page);
			await w.shows(`[data-things-member="${leo}"]`);
			await browser.wait(`document.querySelector("[data-things-add-member-sheet]") === null`);
			const idList = await w.store(async (store, ctx) =>
				(await store.membersOf(ids.group(kids), ctx)).map(({ person }) => person),
			);
			assert.deepEqual(idList, [leo]);
		} finally {
			await w.close();
		}
	});

	it("shows a stale pick's refusal and takes picks again", async () => {
		// Opus, ERNDL-1273 round 1: the plan's test 4. Crew is Team's; the page's person manages it (Manage people).
		const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin" });
		try {
			const crew = await w.store((store, ctx) => store.makeWorkspaceGroup({ workspace: w.team, name: "Crew" }, ctx));
			// A row at Team, as Share gives it: where its page is found.
			await w.role({ kind: "group", group: crew }, "viewer", { workspace: w.team });
			const [kim, tom] = [await w.person("Kim"), await w.person("Tom")];
			const browser = w.page.browser;
			await w.recordFrames();
			await w.probe("group", { g: crew });
			await browser.click("[data-things-add-member]");
			await w.shows(`[data-things-pick="person/${kim}"]`);
			// The add is the first frame naming Kim; she leaves Team (no longer offered) before it lands.
			await gateFrames(w.page, kim);
			await browser.click(`[data-things-pick="person/${kim}"]`);
			await gatedFrames(w.page);
			await w.role({ kind: "person", person: ids.person(kim) }, undefined, { workspace: w.team });
			await releaseFrames(w.page);
			await w.shows("[data-things-add-member-sheet] [data-error-line]");
			await browser.wait(`document.querySelector('[data-things-pick="person/${tom}"]')?.disabled === false`);
			await browser.click(`[data-things-pick="person/${tom}"]`);
			await w.shows(`[data-things-member="${tom}"]`);
			assert.ok(await w.gone(`[data-things-member="${kim}"]`));
		} finally {
			await w.close();
		}
	});
});

describe("a member's row on a phone", { skip: BROWSER_SKIP }, () => {
	it("keeps a long name within the row and its sheet, Open and Remove on screen, each a 48 px tap target", async () => {
		// Astra, ERNDL-1273 round 1: a 100-character name pushed Remove to x=1,022 at 390 px.
		const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner", viewport: PHONE });
		try {
			const kids = await w.group("Kids");
			const long = await w.person("J".repeat(100));
			await w.store((store, ctx) =>
				store.addToGroup({ group: ids.group(kids), person: ids.person(long), source: { kind: "manual" } }, ctx),
			);
			await w.probe("group", { g: kids });
			await w.shows(`[data-things-member="${long}"]`);
			assert.equal(await w.page.browser.evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
			await memberSheet(w, long);
			await w.shows(`[data-things-member-remove="${long}"]`);
			const fits = await w.page.browser.evaluate<{
				scroll: boolean;
				remove: boolean;
				open: boolean;
				tap: boolean;
			}>(`(() => {
				const open = document.querySelector('[data-things-member-open="${long}"]');
				const remove = document.querySelector('[data-things-member-remove="${long}"]');
				const inside = (element) => {
					const r = element.getBoundingClientRect();
					return r.left >= 0 && r.right <= innerWidth;
				};
				// Each target answers taps 24 px above and below its centre (Elanor's compact touch area, or its own size).
				const taps = (element) => {
					const r = element.getBoundingClientRect();
					const x = r.left + Math.min(r.width / 2, 24);
					const y = r.top + r.height / 2;
					return [y - 23, y, y + 23].every((at) => element.contains(document.elementFromPoint(x, at)));
				};
				return {
					scroll: document.documentElement.scrollWidth <= innerWidth,
					remove: inside(remove),
					open: inside(open),
					tap: taps(open) && taps(remove),
				};
			})()`);
			assert.deepEqual(
				fits,
				{ scroll: true, remove: true, open: true, tap: true },
				"Open and Remove fit the phone and take taps 48 px high",
			);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});

describe("a group page's cost", { skip: BROWSER_SKIP }, () => {
	it("reads the plugins' titles once for the page, not once per member", async () => {
		// Astra, ERNDL-1273 round 1: six members read them seven times.
		const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner" });
		try {
			const kids = await w.group("Kids");
			await w.probe("group", { g: kids });
			await w.shows("[data-things-add-member]");
			const browser = w.page.browser;
			const before = await browser.evaluate<number>("window.titleReads");
			for (const name of ["Pat", "Kim", "Sam", "Ann", "Leo", "Jo"]) {
				const id = await w.person(name);
				await w.store((store, ctx) =>
					store.addToGroup({ group: ids.group(kids), person: ids.person(id), source: { kind: "manual" } }, ctx),
				);
				await w.shows(`[data-things-member="${id}"]`);
			}
			assert.equal(
				(await browser.evaluate<number>("window.titleReads")) - before,
				0,
				"the plugins' titles read once for the page",
			);
		} finally {
			await w.close();
		}
	});
});
