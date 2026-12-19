// The add sheet (`add-thing.tsx`) in a browser, on the real store: the sheet offers what `makes` offers (documents, for
// an Editor), filtered by the search; a kind without a make form (a document) made at once on its pick, through
// `onAdded`, the sheet closed, its maker's Admin row on the new thing; a paste past the search's wire bound stops at
// it; Back closes the sheet first; an `onAdded` navigating to the thing made stays there; More lists the model
// providers as one row, its kinds a step of their own (back to the list, a kind's make step back to the step), the
// search finding a kind by name; narrowed to the model providers, "Model providers" (their one plugin) heads them, not
// Things, and neither there nor in their step does a row name it: each ends with a chevron. Its steps in Team (a place): a Session picked the moment its row shows goes to the
// start screen; on a phone a drawer; a blank name holds Make with its line and the name stops at its bound; `opens`:
// what was made opens in the sheet's entry (Back lands where the person was), a make answered after Back opens nothing.
// In a session (its workspace kind folds configuration): Document and Board recommended, configuration kinds under
// one folded row with its line, opened in place and kept open across a make step, the HTML widget in Things (a thing, as a
// document is), a search showing a folded kind in Things marked "Configuration"; in Team nothing folded. Recommended,
// Places and Things, the search kept across the steps and a refused make's form kept: `add-thing.stand-ins.test.tsx`.
// Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { QUERY_MAX } from "@earendil-works/p4/v1";
import { AgentToolsV1 } from "@earendil-works/p4/v1/harness";
import { BROWSER_SKIP, ids, type PageWorld, PHONE, pageWorld } from "@earendil-works/p4/v1/testing";
import { TRACK_TRAVERSALS, TRAVERSALS_SETTLED } from "../../../test/held-traversals.ts";
import {
	EVERY_ROLE,
	gatedFrames,
	gateFrames,
	heldFrames,
	onPages,
	PAINTED,
	releaseFrames,
	THINGS_PROBE,
} from "../../../test/page-tools.ts";
import { eventually } from "../../../test/until.ts";

describe("the add dialog", { skip: BROWSER_SKIP }, () => {
	it("makes what makes offers, its maker Admin of it; Back closes it", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE] });
		try {
			await w.probe("add");
			await w.shows(`[data-things-add-thing][data-things-held] [data-things-make="pi.markdown-documents.document"]`);
			await w.page.browser.type("[data-things-add-query]", "zzz");
			await w.page.browser.wait(
				`document.querySelector('[data-things-make="pi.markdown-documents.document"]') === null`,
			);
			await w.probe("add");
			// A document has no make form: a pick makes one at once, named by the kind.
			await w.page.browser.click(`[data-things-make="pi.markdown-documents.document"]`);
			await w.page.browser.wait(`document.querySelector("[data-added]").textContent !== ""`);
			assert.ok(await w.gone("[data-sheet-frame]"), "the sheet closed");
			const made = await w.page.browser.text("[data-added]");
			const rows = await w.store(async (store, ctx) => await store.rolesAt(made as never, ctx));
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
			const w = await pageWorld({ plugins: [THINGS_PROBE], ...(viewport === undefined ? {} : { viewport }) });
			try {
				const { browser } = w.page;
				await w.probe("add");
				const row = `[data-things-things] [data-things-interface="${PROVIDER}"]`;
				await w.shows(row);
				assert.equal(await browser.text(row), "Model provider");
				// Its kinds are no rows of their own in More.
				assert.ok(await w.gone(`[data-things-things] [data-things-make="${ANTHROPIC}"]`));
				await browser.click(row);
				const step = `[data-things-interface-step="${PROVIDER}"]`;
				await w.shows(`${step} [data-things-make="${ANTHROPIC}"]`);
				assert.ok((await listed(w, step, "data-things-make")).length > 1);
				// Its kinds all come from the providers plugin: no row names it, each ends with a chevron.
				assert.equal(await browser.text(`${step} [data-things-make="${ANTHROPIC}"]`), "Anthropic");
				assert.equal(
					await svgs(w, `${step} [data-things-make="${ANTHROPIC}"] svg`),
					2,
					"its icon, then a chevron at its end",
				);
				await browser.click(`${step} [data-things-make="${ANTHROPIC}"]`);
				await w.shows(`[data-things-make-step="${ANTHROPIC}"]`);
				await w.shows(`[data-things-make-back][aria-label="Back to Model provider"]`);
				await w.shows(`[data-things-make-name-open][aria-label="Rename: Anthropic"]`);
				// Its sign-in's rows shown first: the centred dialog grows as they come, moving its back control.
				await w.shows(`[data-things-make-step="${ANTHROPIC}"] [data-providers-method-item]`);
				await w.shows("[data-things-make-go]:disabled");
				await backThroughGroup(w, PROVIDER);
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

	it("narrowed to the model providers, heads them with their plugin's title, each row ending with a chevron", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE] });
		try {
			const { browser } = w.page;
			await w.probe("add", { of: "providers" });
			const anthropic = `[data-things-things] [data-things-make="${ANTHROPIC}"]`;
			await w.shows(anthropic);
			assert.ok((await listed(w, "[data-things-things]", "data-things-make")).length > 1);
			assert.equal(await browser.text("[data-things-things] h4"), "Model providers");
			assert.equal(await browser.text(anthropic), "Anthropic");
			assert.equal(await svgs(w, `${anthropic} svg`), 2, "its icon, then a chevron at its end");
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("a paste past the search's wire bound stops at it: the dialog stays usable, nothing refused", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE] });
		try {
			await w.probe("add");
			await w.shows(`[data-things-make="pi.markdown-documents.document"]`);
			await w.page.browser.type("[data-things-add-query]", "x".repeat(QUERY_MAX + 1));
			assert.equal(
				await w.page.browser.evaluate(`document.querySelector("[data-things-add-query]").value.length`),
				QUERY_MAX,
			);
			await w.page.browser.wait(
				`document.querySelector('[data-things-make="pi.markdown-documents.document"]') === null`,
			);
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
		const w = await pageWorld({ plugins: [THINGS_PROBE] });
		try {
			const { browser } = w.page;
			await w.probe("add-and-open");
			await browser.evaluate(TRACK_TRAVERSALS);
			// A document has no make form: the pick makes one at once.
			await browser.click(`[data-things-make="pi.markdown-documents.document"]`);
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
	onPages("add-thing", EVERY_ROLE, async (w, role) => {
		await w.probe("add");
		// Absence is read only once the workspace's reference and its `makes` are in.
		await w.shows("[data-things-add-thing][data-things-held]");
		// Documents are made from Editor up (the owner is Admin at Pi); a guest (a Viewer) makes nothing.
		if (role === "guest") assert.ok(await w.gone("[data-things-make]"));
		else await w.shows(`[data-things-make="pi.markdown-documents.document"]`);
	});
});

const SESSION = "pi.sessions.session";
const PLACE = "pi.test-places.place";
const PROVIDER = "pi.providers.model-provider";
const ANTHROPIC = "pi.providers.anthropic";
const TOOLS = "pi.tools.coding";
const AGENT_TOOLS = `[data-things-interface="${AgentToolsV1.name}"]`;
const BOARD = "pi.canvas.board";
const WIDGET = "pi.html-widgets.widget";
const DOCUMENT = "pi.markdown-documents.document";

/** Back from a make step returns to its group, not straight to the top-level list. */
async function backThroughGroup(w: PageWorld, group: string) {
	const { browser } = w.page;
	await browser.settled("[data-things-make-back]");
	await browser.click("[data-things-make-back]");
	await browser.wait('document.querySelector("[data-things-make-step]") === null');
	assert.equal(
		await browser.evaluate('document.querySelector("[data-things-interface-step]")?.dataset.thingsInterfaceStep'),
		group,
		"Back returns to the group that offered the kind",
	);
	await w.shows('[data-things-interface-back][aria-label="Back to All kinds"]');
	await browser.settled("[data-things-interface-back]");
	await browser.click("[data-things-interface-back]");
}

/** How many icons `selector` finds in the open page. */
function svgs(w: PageWorld, selector: string): Promise<number> {
	return w.page.browser.evaluate<number>(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
}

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

describe("the add sheet's steps", { skip: BROWSER_SKIP }, () => {
	it("a Session picked the moment its row shows goes to the start screen, never to a make step", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE] });
		try {
			const { browser } = w.page;
			await w.probe("add-closed");
			// Picked in the same task its row is drawn in, before any effect of the sheet's has run.
			await browser.evaluate(`(() => {
				new MutationObserver(() => {
					if (document.querySelector("[data-things-make-step]") !== null) window.madeStepShown = true;
					const row = document.querySelector('[data-things-make="${SESSION}"]');
					if (row === null || window.sessionPicked === true) return;
					window.sessionPicked = true;
					row.click();
				}).observe(document.body, { childList: true, subtree: true });
			})()`);
			await browser.click('[data-open-dialog="add"]');
			await browser.wait(`location.pathname.includes("/~new/")`);
			assert.equal(await browser.evaluate("window.madeStepShown === true"), false, "no make step on the way");
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("phone: a drawer, Recommended then the rest; Back closes it", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE], viewport: PHONE });
		try {
			const { browser } = w.page;
			await w.probe("add-closed");
			const before = await at(w);
			await browser.click('[data-open-dialog="add"]');
			await w.shows("[data-things-recommended]");
			await w.shows("[data-things-places]");
			await browser.back();
			await browser.wait(`document.querySelector("[data-sheet-frame]") === null`);
			assert.deepEqual(await at(w), before);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("a blank name holds Make with its line; the name stops at its bound", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE] });
		try {
			const { browser } = w.page;
			await w.probe("add-start", { start: PLACE });
			await w.shows("[data-things-make-name-open]");
			assert.ok(await w.gone("[data-things-make-back]"), "a direct start has no earlier step");
			// Pressed once the sheet's open has put the focus on its close button (coming after the press, it would take
			// the focus from the field, which then closes).
			await browser.wait(`document.activeElement?.hasAttribute("data-sheet-close") === true`);
			// A name made empty: Make waits with its line, the name typed again makes it; the press puts the cursor in it.
			await browser.click("[data-things-make-name-open]");
			await browser.wait(`document.activeElement === document.querySelector("[data-things-make-name]")`);
			await browser.evaluate(`document.querySelector("[data-things-make-name]").select()`);
			await browser.call("Input.insertText", { text: "  " });
			await w.shows("[data-things-make-go][disabled]");
			await w.shows("[data-things-make-missing]");
			// The field stops at the name's wire bound (200): what a paste puts past it never reaches Make.
			await browser.call("Input.insertText", { text: "n".repeat(260) });
			assert.equal(await browser.evaluate(`document.querySelector("[data-things-make-name]").value.length`), 200);
		} finally {
			await w.close();
		}
	});

	it("opens: what was made opens in the sheet's entry, so Back lands where the person was", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE] });
		try {
			const { browser } = w.page;
			await w.probe("add-opens");
			const start = await browser.evaluate<string>("location.href");
			const before = await browser.history();
			await browser.click('[data-open-dialog="add"]');
			await browser.evaluate(TRACK_TRAVERSALS);
			// A document: made at once on the pick, then opened.
			await browser.click(`[data-things-recommended] [data-things-make="${DOCUMENT}"]`);
			// A probe page decides nothing: the open stays at the thing's arrival address (testing.md, `pageWorld`).
			const at = `/at/w/${w.team}/t/`;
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

	it("one Document pick sends one make even when resizing replaces the frame", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE] });
		try {
			const { browser } = w.page;
			await w.recordFrames();
			await w.probe("add");
			const pick = `[data-things-recommended] [data-things-make="${DOCUMENT}"]`;
			await w.shows(pick);
			await gateFrames(w.page, DOCUMENT);
			await browser.click(pick);
			await gatedFrames(w.page);
			await browser.size(PHONE);
			await w.shows('[data-sheet-frame="drawer"] [data-things-make-step]');
			// Give the new step's effects a turn while the first call is still held.
			await browser.evaluate(PAINTED);
			const calls = (await heldFrames(w.page)).filter((frame) => frame.kind === "call");
			assert.equal(calls.length, 1, "one pick, one make");
			await releaseFrames(w.page);
			await browser.wait('document.querySelector("[data-added]").textContent !== ""');
			assert.equal((await w.store((store, ctx) => store.madeBy(w.party, ids.kind(DOCUMENT), ctx))).length, 1);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("opens: a make answered after Back opens nothing", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE] });
		try {
			const { browser } = w.page;
			// The gate holds back the make's frame until Back has ended the sheet.
			await w.recordFrames();
			await w.probe("add-opens");
			const start = await browser.evaluate<string>("location.href");
			await browser.click('[data-open-dialog="add"]');
			// A place: its make step's Make, held back.
			await browser.click(`[data-things-recommended] [data-things-make="${PLACE}"]`);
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
				() => w.store(async (store, ctx) => await store.children(w.team, ctx)),
				(rows) => rows.length === 1,
			);
			// The answer came after the sheet ended: the page stays where Back took it.
			await browser.wait(`document.querySelector("[data-added]") !== null`);
			assert.equal(await browser.evaluate<string>("location.href"), start);
		} finally {
			await w.close();
		}
	});
});

describe("the add sheet in a session", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [undefined, PHONE]) {
		const form = viewport === undefined ? "desktop" : "phone";
		it(`recommends Document and Board and keeps configuration folded until opened or searched (${form})`, async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], ...(viewport === undefined ? {} : { viewport }) });
			try {
				const { browser } = w.page;
				const session = await w.workspace("S", w.team, ids.kind(SESSION));
				await w.probe("add", { w: session });
				const sheet = `[data-things-add-thing="${session}"][data-things-held]`;
				await w.shows(`${sheet} [data-things-recommended] [data-things-make="${DOCUMENT}"]`);
				await w.shows(`${sheet} [data-things-recommended] [data-things-make="${BOARD}"]`);
				// Folded: one row, its count, none of its kinds drawn. Things lists the rest: an HTML widget, a thing as a
				// document is, never configuration.
				const fold = `${sheet} [data-things-configuration-fold]`;
				await w.shows(`${fold}[data-things-configuration-fold="folded"][aria-expanded="false"]`);
				assert.ok(await w.gone(`${sheet} ${AGENT_TOOLS}`), "agent tools folded away");
				await w.shows(`${sheet} [data-things-things] [data-things-make="${WIDGET}"]`);
				assert.deepEqual(
					await listed(w, `${sheet} [data-things-things]`, "data-things-make"),
					[WIDGET],
					"the widget alone in Things",
				);
				const text = await browser.text(fold);
				assert.match(text, /^Configuration/);
				assert.match(text, /Usually set on a place above/);
				const count = await browser.evaluate<number>(
					`document.querySelectorAll(${JSON.stringify(`${sheet} [data-things-make], ${sheet} [data-things-interface]`)}).length`,
				);
				assert.equal(count, 3, "the document, board and widget drawn, the configuration folded");
				await browser.click(fold);
				const tools = `${sheet} [data-things-configuration] ${AGENT_TOOLS}`;
				await w.shows(tools);
				await w.shows(`${fold}[data-things-configuration-fold="open"][aria-expanded="true"]`);
				assert.ok(await w.gone(`${tools}[data-things-configuration-mark]`), "no mark inside the fold");
				assert.ok(
					await w.gone(`${sheet} [data-things-configuration] [data-things-make="${WIDGET}"]`),
					"the widget not in the fold",
				);
				// Through Agent tools to a kind's make step and back: the fold still open.
				await browser.click(tools);
				await browser.click(`[data-things-interface-step="${AgentToolsV1.name}"] [data-things-make="${TOOLS}"]`);
				// As with sign-in, wait for the form to load before aiming at the centred dialog's Back button.
				await w.shows(`[data-things-make-step="${TOOLS}"] [data-things-make-go]:enabled`);
				assert.ok(
					await browser.evaluate(`(() => {
						const frame = document.querySelector("[data-sheet-frame]");
						const make = frame.querySelector("[data-things-make-go]");
						const foot = make.parentElement;
						return foot.offsetWidth === frame.clientWidth && make.offsetWidth < foot.offsetWidth;
					})()`),
					"the Make footer spans the sheet, its button stays inset",
				);
				await backThroughGroup(w, AgentToolsV1.name);
				await w.shows(tools);
				// The search ignores the fold: the matching kind in Things, marked; the fold's row gone.
				await browser.type("[data-things-add-query]", "coding");
				const found = `${sheet} [data-things-things] [data-things-make="${TOOLS}"][data-things-configuration-mark]`;
				await w.shows(found);
				assert.match(await browser.text(found), /Configuration · /);
				assert.ok(await w.gone(fold), "no fold while searching");
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("folds nothing in Team, which lists configuration with the rest", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE] });
		try {
			await w.probe("add");
			await w.shows(`[data-things-things] ${AGENT_TOOLS}`);
			assert.ok(await w.gone("[data-things-configuration-fold]"));
			assert.ok(await w.gone("[data-things-configuration-mark]"));
			await w.page.browser.click(AGENT_TOOLS);
			await w.shows(`[data-things-make="${TOOLS}"]`);
		} finally {
			await w.close();
		}
	});
});
