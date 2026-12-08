// The add sheet (`add-thing.tsx`) and "+ New" (`new-button.tsx`) in a browser, on the real store: the sheet offers what
// `makes` offers (notes, for an Editor), filtered by the search; the make answered through `onAdded` and the sheet
// closed, its maker's Admin row on the new thing; a paste past the search's wire bound stops at it; Back closes the
// sheet first; an `onAdded` navigating to the thing made stays there; More lists the model providers as one row, its
// kinds a step of their own (back to the list, a kind's make step back to the step), the search finding a kind by name.
// "+ New" in Team (a plain workspace): on a desktop a menu of Recommended here (notes, session, plain workspace, in
// plugin order) and More… (the browser's Back closes it as it goes back), drawn once what it offers is known; a pick on
// its make form (Cancel closes), More… on the list (Recommended, Places, Things; the make step's All kinds back to it);
// on a phone the drawer at once; a refusal shown above Make, the name kept; `opens`: what was made opens in the sheet's
// entry (Back lands where the person was), a make answered after Back opens nothing; nothing offered to a reader whose
// `makes` is empty. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { QUERY_MAX } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import { TRACK_TRAVERSALS, TRAVERSALS_SETTLED } from "../../../test/held-traversals.ts";
import { eventually } from "../../../test/until.ts";
import { BY } from "./kind-server.ts";
import { gatedFrames, gateFrames, onEveryPage, type PageWorld, pageWorld, releaseFrames } from "./page-world.ts";

describe("the add dialog", { skip: BROWSER_SKIP }, () => {
	it("makes what makes offers, its maker Admin of it; Back closes it", async () => {
		const w = await pageWorld();
		try {
			await w.probe("add");
			await w.shows(`[data-things-add-thing][data-things-held] [data-things-make="p4.notes.notes"]`);
			await w.page.browser.type("[data-things-add-query]", "zzz");
			await w.page.browser.wait(`document.querySelector('[data-things-make="p4.notes.notes"]') === null`);
			await w.probe("add");
			await w.page.browser.click(`[data-things-make="p4.notes.notes"]`);
			await w.shows("[data-things-make-go]:not([disabled])");
			await w.page.browser.click("[data-things-make-go]");
			await w.page.browser.wait(`document.querySelector("[data-added]").textContent !== ""`);
			assert.ok(await w.gone("[data-sheet-frame]"), "the sheet closed");
			const made = await w.page.browser.text("[data-added]");
			const rows = await w.store(
				async (store, ctx) => (await store.roles.at.page({ at: made as never }, 10, ctx)).items,
			);
			assert.deepEqual(
				rows.map((row) => [row.party, row.role, row.source]),
				[[w.party, "admin", { kind: "system", as: "maker" }]],
				"the maker's row written",
			);
			// Back closes a dialog first: the address stays.
			await w.page.browser.click("[data-open-dialog]");
			await w.shows("[data-things-add-thing]");
			const at = await w.page.browser.evaluate("location.href");
			await w.page.browser.back();
			await w.page.browser.wait(`document.querySelector("[data-things-add-thing]") === null`);
			assert.equal(await w.page.browser.evaluate("location.href"), at);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	// Mario, 2026-12-08: More listed every model provider kind as its own row.
	for (const viewport of [undefined, PHONE]) {
		const form = viewport === undefined ? "desktop" : "phone";
		it(`More lists an interface of several kinds as one row; its kinds a step; each step's back returns (${form})`, async () => {
			const w = await pageWorld(viewport === undefined ? {} : { viewport });
			try {
				const { browser } = w.page;
				await w.probe("add");
				const row = `[data-things-things] [data-things-interface="${PROVIDER}"]`;
				await w.shows(row);
				assert.equal(await browser.text(row), "Model providers");
				// Its kinds are no rows of their own in More.
				assert.ok(await w.gone(`[data-things-things] [data-things-make="${ANTHROPIC}"]`));
				await browser.click(row);
				const step = `[data-things-interface-step="${PROVIDER}"]`;
				await w.shows(`${step} [data-things-make="${ANTHROPIC}"]`);
				assert.ok((await listed(w, step, "data-things-make")).length > 1);
				await browser.click(`${step} [data-things-make="${ANTHROPIC}"]`);
				await w.shows(`[data-things-make-step="${ANTHROPIC}"]`);
				assert.equal(await browser.text("[data-things-make-back]"), "Model providers");
				await browser.click("[data-things-make-back]");
				await w.shows(step);
				await browser.click("[data-things-interface-back]");
				await w.shows(row);
				// The search still finds a kind by its own name.
				await browser.type("[data-things-add-query]", "anthropic");
				await w.shows(`[data-things-things] [data-things-make="${ANTHROPIC}"]`);
				// Back closes the sheet whatever step it shows.
				await browser.back();
				await browser.wait(`document.querySelector("[data-things-add-thing]") === null`);
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("a paste past the search's wire bound stops at it: the dialog stays usable, nothing refused", async () => {
		const w = await pageWorld();
		try {
			await w.probe("add");
			await w.shows(`[data-things-make="p4.notes.notes"]`);
			await w.page.browser.type("[data-things-add-query]", "x".repeat(QUERY_MAX + 1));
			assert.equal(
				await w.page.browser.evaluate(`document.querySelector("[data-things-add-query]").value.length`),
				QUERY_MAX,
			);
			await w.page.browser.wait(`document.querySelector('[data-things-make="p4.notes.notes"]') === null`);
			assert.equal(await w.page.browser.evaluate(`document.querySelectorAll("[data-things-add-query]").length`), 1);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});

// Astra, ERNDL-1271 polish round 4: `onAdded`'s navigation ran inside the sheet's close, before its traversal, and
// the close took the page back.
describe("the add dialog's onAdded", { skip: BROWSER_SKIP }, () => {
	it("navigating to the thing just made, stays there: the close's step back goes first", async () => {
		const w = await pageWorld();
		try {
			const { browser } = w.page;
			await w.probe("add-and-open");
			await browser.evaluate(TRACK_TRAVERSALS);
			await browser.click(`[data-things-make="p4.notes.notes"]`);
			await w.shows("[data-things-make-go]:not([disabled])");
			await browser.click("[data-things-make-go]");
			// The navigation leaves the probe's page at once: the thing's id is read from the address.
			const thing = `/w/${w.team}/t/`;
			await browser.wait(
				`location.pathname.startsWith(${JSON.stringify(thing)}) && location.pathname.length > ${thing.length}`,
			);
			const to = await browser.evaluate<string>("location.pathname");
			await browser.evaluate(TRAVERSALS_SETTLED);
			assert.deepEqual(
				[
					await browser.evaluate("location.pathname"),
					await browser.evaluate("history.state?.p4sheet === undefined"),
				],
				[to, true],
			);
		} finally {
			await w.close();
		}
	});
});

describe("the add dialog on every page", { skip: BROWSER_SKIP }, () => {
	onEveryPage("add-thing", async (w, role) => {
		await w.probe("add");
		// Absence is read only once the workspace's reference and its `makes` are in.
		await w.shows("[data-things-add-thing][data-things-held]");
		// Notes are made from Editor up (the owner is Admin at Pi); a guest (a Viewer) makes nothing.
		if (role === "guest") assert.ok(await w.gone("[data-things-make]"));
		else await w.shows(`[data-things-make="p4.notes.notes"]`);
	});
});

const NOTES = "p4.notes.notes";
const SESSION = "p4.sessions.session";
const PLAIN = "p4.things.plain";
const DEFAULTS = "p4.sessions.defaults";
const PROVIDER = "p4.providers.model-provider";
const ANTHROPIC = "p4.providers.anthropic";

/** The kinds a part of the open sheet or menu lists, in order (`part`: its selector). */
function listed(w: PageWorld, part: string, attribute: string): Promise<readonly string[]> {
	return w.page.browser.evaluate<string[]>(
		`[...document.querySelectorAll(${JSON.stringify(`${part} [${attribute}]`)})].map((e) => e.getAttribute(${JSON.stringify(attribute)}))`,
	);
}

/** Where the page's history is: its index and the entry shown (entries after it are the browser's Forward). */
async function at(w: PageWorld): Promise<{ readonly index: number; readonly url: string | undefined }> {
	const { index, urls } = await w.page.browser.history();
	return { index, url: urls[index] };
}

/** The notes Team holds now, as the server. */
async function notesInTeam(w: PageWorld): Promise<number> {
	return w.store(
		async (store, ctx) =>
			(await store.places.here.page({ workspace: w.team }, 50, ctx)).items.filter((row) => row.kind === NOTES)
				.length,
	);
}

describe("+ New", { skip: BROWSER_SKIP }, () => {
	it("desktop: a menu of Recommended here and More…; Back closes it; a pick opens the sheet on its make form", async () => {
		const w = await pageWorld();
		try {
			const { browser } = w.page;
			await w.probe("new");
			await w.shows(`[data-things-new="${w.team}"]`);
			const before = await at(w);
			await browser.click(`[data-things-new="${w.team}"]`);
			await w.shows(`[data-things-new-menu="${w.team}"] [data-things-new-pick="${NOTES}"]`);
			assert.deepEqual(await listed(w, "[data-things-new-menu]", "data-things-new-pick"), [NOTES, SESSION, PLAIN]);
			await w.shows("[data-things-new-more]");
			await browser.click(`[data-things-new-pick="${NOTES}"]`);
			await w.shows(`[data-things-make-step="${NOTES}"]`);
			// Started on one kind: no list behind it, its back control is Cancel.
			assert.ok(await w.gone("[data-things-make-choices]"));
			assert.equal(await browser.text("[data-things-make-back]"), "Cancel");
			await w.shows("[data-things-make-go]:not([disabled])");
			await browser.click("[data-things-make-go]");
			await browser.wait(`document.querySelector("[data-added]").textContent !== ""`);
			assert.ok(await w.gone("[data-sheet-frame]"), "the sheet closed");
			assert.deepEqual(await at(w), before, "back on the entry the sheet was opened from");
			assert.equal(await notesInTeam(w), 1);
			// The menu is no history entry of its own: the browser's Back closes it as it goes back (`usePopup`).
			await browser.click(`[data-things-new="${w.team}"]`);
			await w.shows("[data-things-new-menu]");
			await browser.back();
			await browser.wait(`document.querySelector("[data-things-new-menu]") === null`);
			assert.equal((await at(w)).index, before.index - 1);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("desktop: More… lists Recommended, then Places and Things apart; All kinds goes back; one search over both, kept", async () => {
		const w = await pageWorld();
		try {
			const { browser } = w.page;
			await w.probe("new");
			await browser.click(`[data-things-new="${w.team}"]`);
			await browser.click("[data-things-new-more]");
			await w.shows("[data-things-recommended]");
			assert.deepEqual(await listed(w, "[data-things-recommended]", "data-things-make"), [NOTES, SESSION, PLAIN]);
			// Places: every workspace kind the Editor may make here (the coding plugin's project too), by title.
			const places = await listed(w, "[data-things-places]", "data-things-make");
			assert.ok(places.includes(PLAIN) && places.includes(SESSION), places.join());
			assert.ok((await listed(w, "[data-things-things]", "data-things-make")).includes(NOTES));
			await browser.type("[data-things-add-query]", "ses");
			await browser.wait(
				`document.querySelector('[data-things-recommended] [data-things-make="${NOTES}"]') === null`,
			);
			assert.deepEqual(await listed(w, "[data-things-recommended]", "data-things-make"), [SESSION]);
			assert.deepEqual(await listed(w, "[data-things-places]", "data-things-make"), [SESSION]);
			assert.ok(!(await listed(w, "[data-things-things]", "data-things-make")).includes(NOTES));
			await browser.click(`[data-things-places] [data-things-make="${SESSION}"]`);
			await w.shows(`[data-things-make-step="${SESSION}"]`);
			assert.equal(await browser.text("[data-things-make-back]"), "All kinds");
			await browser.click("[data-things-make-back]");
			await w.shows("[data-things-make-choices]");
			// The search kept across the steps.
			assert.equal(await browser.evaluate(`document.querySelector("[data-things-add-query]").value`), "ses");
			// Back closes the sheet whatever step it shows.
			await browser.click(`[data-things-recommended] [data-things-make="${SESSION}"]`);
			await w.shows(`[data-things-make-step="${SESSION}"]`);
			await browser.back();
			await browser.wait(`document.querySelector("[data-sheet-frame]") === null`);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("phone: the drawer at once, Recommended then More; Back closes it", async () => {
		const w = await pageWorld({ viewport: PHONE });
		try {
			const { browser } = w.page;
			await w.probe("new");
			const before = await at(w);
			await browser.click(`[data-things-new="${w.team}"]`);
			await w.shows("[data-things-recommended]");
			assert.ok(await w.gone("[data-things-new-menu]"));
			await w.shows("[data-things-places]");
			await browser.back();
			await browser.wait(`document.querySelector("[data-sheet-frame]") === null`);
			assert.deepEqual(await at(w), before);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("a refusal shows above Make and the form keeps what was typed", async () => {
		const w = await pageWorld();
		try {
			const { browser } = w.page;
			await w.probe("add-start", { start: NOTES });
			await w.shows("[data-things-make-name]");
			// A name past the wire bound (200, after the kind's title it starts with): refused at the boundary.
			const typed = await browser.evaluate<number>(`document.querySelector("[data-things-make-name]").value.length`);
			await browser.type("[data-things-make-name]", "n".repeat(201));
			await browser.click("[data-things-make-go]");
			await w.shows(`[data-things-make-step="${NOTES}"] [data-things-error]`);
			assert.equal(
				await browser.evaluate(`document.querySelector("[data-things-make-name]").value.length`),
				typed + 201,
			);
			assert.equal(await notesInTeam(w), 0);
		} finally {
			await w.close();
		}
	});

	it("keeps its form and shows the refusal when its kind leaves makes meanwhile (the last override kind made elsewhere)", async () => {
		const w = await pageWorld();
		try {
			const { browser } = w.page;
			// Coding tools made here: Defaults is the one override kind left in Team's `makes`.
			await w.store((store, ctx) =>
				store.make(
					{ kind: ids.kind("p4.tools.coding"), workspace: w.team, name: "Tools", input: { disabled: [] }, by: BY },
					ctx,
				),
			);
			await w.probe("add-start", { start: DEFAULTS });
			await w.shows("[data-things-add-thing] [data-sessions-defaults-done]:not([disabled])");
			// Another page makes Team's Defaults first: Defaults leaves `makes`, so no override kind is left there.
			await w.store((store, ctx) =>
				store.make(
					{
						kind: ids.kind(DEFAULTS),
						workspace: w.team,
						name: "Defaults",
						input: { defaults: { model: null, location: null, shared: true, opensWith: null } },
						by: BY,
					},
					ctx,
				),
			);
			await browser.wait(`document.querySelector("[data-things-add-thing] [data-sessions-defaults-done]") !== null`);
			await browser.click("[data-things-add-thing] [data-sessions-defaults-done]");
			await w.shows(`[data-things-make-step="${DEFAULTS}"] [data-things-error]`);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("opens: what was made opens in the sheet's entry, so Back lands where the person was", async () => {
		const w = await pageWorld();
		try {
			const { browser } = w.page;
			await w.probe("new-opens");
			const start = await browser.evaluate<string>("location.href");
			const before = await browser.history();
			await browser.click(`[data-things-new="${w.team}"]`);
			await browser.click(`[data-things-new-pick="${NOTES}"]`);
			await w.shows("[data-things-make-go]:not([disabled])");
			await browser.evaluate(TRACK_TRAVERSALS);
			await browser.click("[data-things-make-go]");
			const at = `/w/${w.pi}/${w.team}/t/`;
			await browser.wait(`location.pathname.startsWith(${JSON.stringify(at)})`);
			await browser.evaluate(TRAVERSALS_SETTLED);
			const after = await browser.history();
			// One step from where the person was: the sheet's entry became the thing's.
			assert.equal(after.index, before.index + 1);
			assert.deepEqual(after.urls.slice(0, before.index + 1), before.urls.slice(0, before.index + 1));
			await browser.back();
			await browser.wait(`location.href === ${JSON.stringify(start)}`);
			assert.ok(await w.gone("[data-sheet-frame]"));
		} finally {
			await w.close();
		}
	});

	it("opens: a make answered after Back opens nothing", async () => {
		const w = await pageWorld();
		try {
			const { browser } = w.page;
			// The gate holds back the make's frame until Back has ended the sheet.
			await w.recordFrames();
			await w.probe("new-opens");
			const start = await browser.evaluate<string>("location.href");
			await browser.click(`[data-things-new="${w.team}"]`);
			await browser.click(`[data-things-new-pick="${NOTES}"]`);
			await w.shows("[data-things-make-go]:not([disabled])");
			await gateFrames(w.page, "");
			await browser.click("[data-things-make-go]");
			await gatedFrames(w.page);
			// One make at a time: Make is held while this one is out.
			assert.equal(await browser.evaluate(`document.querySelector("[data-things-make-go]").disabled`), true);
			await browser.back();
			await browser.wait(`document.querySelector("[data-sheet-frame]") === null`);
			await releaseFrames(w.page);
			await eventually(
				() => notesInTeam(w),
				(count) => count === 1,
			);
			// The answer came after the sheet ended: the page stays where Back took it.
			await browser.wait(`document.querySelector("[data-added]") !== null`);
			assert.equal(await browser.evaluate<string>("location.href"), start);
		} finally {
			await w.close();
		}
	});

	it("is offered only while makes offers something: a guest (a Viewer) sees no + New", async () => {
		const w = await pageWorld({ as: "guest" });
		try {
			await w.probe("new");
			await w.shows("[data-added]");
			assert.ok(await w.gone("[data-things-new]"));
		} finally {
			await w.close();
		}
	});
});
