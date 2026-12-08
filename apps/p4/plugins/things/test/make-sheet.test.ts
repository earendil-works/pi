// The add sheet and "+ New" under the round-1 review's traces (ERNDL-1503 step 4a; Astra's repros), in a browser on the
// real store, at both widths: one make per sheet whatever step shows (a second after All kinds waits; none once one
// succeeded and what it made is opening); an override kind's offer waits for the one in effect above (Coding tools with
// bash off above start with bash off, a slow list never makes them look plain); the last override kind leaving `makes`
// keeps the form, its draft and the make's refusal, and makes emptying keeps the open sheet and its draft (only "+ New"
// goes; Make waits for the make tick); a form started from the nearest defaults stays, with its draft, while another
// page's Defaults made there become the nearest, and Make shows the refusal; a narrowed What is here's "+ New" offers
// only its kind; the open list reads the plugins' titles once; a direct start's default name is the kind's title; the
// menu's More… waits with the picks. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CodingToolsKind, SessionDefaultsKind, type WorkspaceId } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { BY } from "./kind-server.ts";
import { gatedFrames, gateFrames, heldFrames, type PageWorld, pageWorld, releaseFrames } from "./page-world.ts";

const NOTES = "p4.notes.notes";
const PLAIN = "p4.things.plain";

/** Session defaults made in `workspace` (Team unless named) as the store (`name`). */
function makeDefaults(w: PageWorld, name: string, workspace: WorkspaceId = w.team) {
	const defaults = { model: null, shared: true, location: null, opensWith: null };
	return w.store((store, ctx) =>
		store.make({ kind: SessionDefaultsKind.name, name, workspace, by: BY, input: { defaults } }, ctx),
	);
}

/** Coding tools made in `workspace` as the store, with `disabled` switched off. */
function makeTools(w: PageWorld, workspace: WorkspaceId, disabled: readonly string[]) {
	return w.store((store, ctx) =>
		store.make({ kind: CodingToolsKind.name, name: "Tools", workspace, by: BY, input: { disabled } }, ctx),
	);
}

/** The make calls the gate holds back now. */
async function heldCalls(w: PageWorld): Promise<number> {
	return (await heldFrames(w.page)).filter((frame) => frame.kind === "call").length;
}

/** Opens "+ New"'s list: on a desktop through the menu's More…, on a phone at once. */
async function openList(w: PageWorld, phone: boolean): Promise<void> {
	await w.page.browser.click("[data-things-new]");
	if (!phone) await w.page.browser.click("[data-things-new-more]");
	await w.shows("[data-things-make-choices]");
}

describe("the add sheet makes once", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const width = viewport.phone ? "phone" : "desktop";

		it(`All kinds while a make is out: the next kind's Make waits, one call goes (${width})`, async () => {
			const w = await pageWorld({ viewport });
			try {
				const { browser } = w.page;
				await w.recordFrames();
				await w.probe("new");
				await openList(w, viewport.phone);
				const notes = `[data-things-recommended] [data-things-make="${NOTES}"]`;
				await browser.click(notes);
				await w.shows("[data-things-make-go]:not([disabled])");
				await gateFrames(w.page, "");
				try {
					await browser.click("[data-things-make-go]");
					await gatedFrames(w.page);
					await browser.click("[data-things-make-back]");
					await browser.click(notes);
					await w.shows("[data-things-make-go]");
					assert.equal(await browser.evaluate(`document.querySelector("[data-things-make-go]").disabled`), true);
					assert.equal(await heldCalls(w), 1, "one make call");
				} finally {
					await releaseFrames(w.page);
				}
			} finally {
				await w.close();
			}
		});

		it(`a make that succeeded holds Make while what it made opens (${width})`, async () => {
			const w = await pageWorld({ viewport });
			try {
				const { browser } = w.page;
				await w.recordFrames();
				await w.probe("new-opens");
				await browser.click("[data-things-new]");
				await browser.click(
					viewport.phone
						? `[data-things-recommended] [data-things-make="${PLAIN}"]`
						: `[data-things-new-pick="${PLAIN}"]`,
				);
				await w.shows("[data-things-plain-make-go]:not([disabled])");
				await gateFrames(w.page, "p4.things.locate");
				try {
					await browser.click("[data-things-plain-make-go]");
					await gatedFrames(w.page);
					assert.equal(
						await browser.evaluate(`document.querySelector("[data-things-plain-make-go]").disabled`),
						true,
						"held while the made workspace opens",
					);
					assert.equal(await heldCalls(w), 0, "no second make");
				} finally {
					await releaseFrames(w.page);
				}
			} finally {
				await w.close();
			}
		});
	}
});

describe("an override kind's offer", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const width = viewport.phone ? "phone" : "desktop";

		it(`waits for the one in effect above: Team's bash-off tools start below it with bash off (${width})`, async () => {
			const w = await pageWorld({ as: "owner", viewport });
			try {
				const { browser } = w.page;
				await makeTools(w, w.team, ["bash"]);
				const inner = await w.workspace("Inner", w.team);
				await w.recordFrames();
				await w.probe("new", { w: inner });
				await w.shows("[data-things-new]");
				await gateFrames(w.page, "p4.things.things-list");
				try {
					await browser.click("[data-things-new]");
					await gatedFrames(w.page);
					// While the list is out, the coding tools are no plain offer: nothing to pick yet.
					assert.ok(await w.gone(`[data-things-make="${CodingToolsKind.name}"]:not([data-things-overriding])`));
				} finally {
					await releaseFrames(w.page);
				}
				if (!viewport.phone) await browser.click("[data-things-new-more]");
				await browser.click(`[data-things-make="${CodingToolsKind.name}"][data-things-overriding]`);
				await w.shows('[data-tools-switch="bash"]');
				assert.equal(
					await browser.evaluate(
						`document.querySelector('[data-tools-switch="bash"]').getAttribute("aria-checked")`,
					),
					"false",
				);
			} finally {
				await w.close();
			}
		});

		it(`leaving makes keeps the open form, its draft and the make's refusal (${width})`, async () => {
			const w = await pageWorld({ viewport });
			try {
				const { browser } = w.page;
				// Coding tools here: Defaults is the one override kind left in Team's `makes`.
				await makeTools(w, w.team, []);
				await w.probe("add-start", { start: SessionDefaultsKind.name });
				await w.shows("[data-things-add-thing] [data-sessions-defaults-done]:not([disabled])");
				await browser.type("[data-things-make-name]", " draft");
				const draft = await browser.evaluate<string>(`document.querySelector("[data-things-make-name]").value`);
				// Another page makes Team's Defaults first: no override kind is left in `makes`.
				await makeDefaults(w, "competing");
				await browser.click("[data-things-add-thing] [data-sessions-defaults-done]");
				await w.shows(`[data-things-make-step="${SessionDefaultsKind.name}"] [data-things-error]`);
				assert.equal(await browser.evaluate(`document.querySelector("[data-things-make-name]").value`), draft);
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it(`an open sheet stays with its draft when makes empties: only the button goes; Make waits for the tick (${width})`, async () => {
			const w = await pageWorld({ viewport });
			try {
				const { browser } = w.page;
				await w.probe("new");
				await browser.click("[data-things-new]");
				await browser.click(
					viewport.phone
						? `[data-things-recommended] [data-things-make="${NOTES}"]`
						: `[data-things-new-pick="${NOTES}"]`,
				);
				await w.shows("[data-things-make-go]:not([disabled])");
				await browser.type("[data-things-make-name]", " draft");
				const draft = await browser.evaluate<string>(`document.querySelector("[data-things-make-name]").value`);
				// A Participant of Team is offered nothing there: + New goes, the open sheet stays.
				await w.role(w.party, "participant");
				await browser.wait(`document.querySelector("[data-things-new]") === null`);
				assert.equal(await browser.evaluate(`document.querySelector("[data-things-make-name]")?.value`), draft);
				// Without the make tick Make waits; Editor again, the same sheet makes the notebook with the draft's name.
				await w.shows("[data-things-make-go][disabled]");
				await w.role(w.party, "editor");
				await w.shows("[data-things-new]");
				await browser.click("[data-things-make-go]");
				await browser.wait(`document.querySelector("[data-added]").textContent !== ""`);
				const thing = ids.thing(await browser.text("[data-added]"));
				const [made] = await w.store(async (store, ctx) => (await store.things.one.page({ thing }, 1, ctx)).items);
				assert.equal(made?.name, draft.trim());
			} finally {
				await w.close();
			}
		});

		it(`a form started from the nearest defaults stays while new nearest ones come, and Make shows the refusal (${width})`, async () => {
			const w = await pageWorld({ viewport });
			try {
				const { browser } = w.page;
				// A quiet place: Pi's defaults are hidden there, so the form starts from the nearest the person reads (none).
				const quiet = await w.workspace("Quiet", w.team);
				await w.store((store, ctx) => store.setDefaults({ workspace: quiet, showsThings: false }, ctx));
				await w.recordFrames();
				await w.probe("add-start", { w: quiet, start: SessionDefaultsKind.name });
				await w.shows("[data-things-add-thing] [data-sessions-defaults-done]:not([disabled])");
				await browser.type("[data-things-make-name]", " draft");
				const draft = await browser.evaluate<string>(`document.querySelector("[data-things-make-name]").value`);
				// Another page makes the quiet place's Defaults first; the page's read of them is held back.
				await gateFrames(w.page, "");
				const made = await makeDefaults(w, "competing", quiet);
				await eventually(
					() => heldFrames(w.page),
					(frames) => frames.some((frame) => frame.kind === "hold" && frame.params.includes(made)),
				);
				// The new nearest defaults are listed, not read yet: the form and its draft stay.
				await w.shows("[data-things-add-thing] [data-sessions-defaults-done]");
				assert.equal(await browser.evaluate(`document.querySelector("[data-things-make-name]").value`), draft);
				await releaseFrames(w.page);
				await browser.click("[data-things-add-thing] [data-sessions-defaults-done]");
				await w.shows(`[data-things-make-step="${SessionDefaultsKind.name}"] [data-things-error]`);
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});

describe("+ New's list", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const width = viewport.phone ? "phone" : "desktop";

		it(`a narrowed What is here offers only its kind (${width})`, async () => {
			const w = await pageWorld({ viewport });
			try {
				await w.probe("what", { of: "notes" });
				await openList(w, viewport.phone);
				const kinds = await w.page.browser.evaluate<string[]>(
					`[...new Set([...document.querySelectorAll("[data-things-make]")].map((e) => e.dataset.thingsMake))]`,
				);
				assert.deepEqual(kinds, [NOTES]);
			} finally {
				await w.close();
			}
		});

		it(`the open list reads the plugins' titles once, not per row (${width})`, async () => {
			const w = await pageWorld({ viewport });
			try {
				const { browser } = w.page;
				await w.probe("new");
				await w.shows("[data-things-new]");
				const before = await browser.evaluate<number>("window.titleReads");
				await openList(w, viewport.phone);
				await w.shows("[data-things-places]");
				assert.ok((await browser.evaluate<number>("window.titleReads")) - before <= 1);
			} finally {
				await w.close();
			}
		});

		it(`a direct start's default name is the kind's title, not its id (${width})`, async () => {
			const w = await pageWorld({ viewport });
			try {
				await w.probe("add-start", { start: SessionDefaultsKind.name });
				await w.shows("[data-sessions-defaults-done]");
				const name = await w.page.browser.evaluate<string>(
					`document.querySelector("[data-things-make-name]").value`,
				);
				assert.equal(name, "Session defaults");
			} finally {
				await w.close();
			}
		});
	}

	it("the desktop menu's More… waits with the picks: nothing moves under the pointer", async () => {
		const w = await pageWorld();
		try {
			const { browser } = w.page;
			await w.recordFrames();
			await w.probe("new");
			await w.shows("[data-things-new]");
			await gateFrames(w.page, "p4.things.things-list");
			try {
				await browser.click("[data-things-new]");
				await gatedFrames(w.page);
				assert.ok(await w.gone("[data-things-new-more]"), "More… waits for the picks");
			} finally {
				await releaseFrames(w.page);
			}
			await w.shows("[data-things-new-pick]");
			await w.shows("[data-things-new-more]");
		} finally {
			await w.close();
		}
	});

	it("desktop with nothing recommended (narrowed to model providers): the sheet at once, no menu", async () => {
		const w = await pageWorld();
		try {
			await w.probe("what", { of: "providers" });
			await w.page.browser.click("[data-things-new]");
			await w.shows("[data-things-make-choices]");
			assert.ok(await w.gone("[data-things-new-menu]"));
		} finally {
			await w.close();
		}
	});
});
