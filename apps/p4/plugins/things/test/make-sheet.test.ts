// The add sheet under the round-1 review's traces (ERNDL-1503 step 4a; Astra's repros), in a browser on the real store,
// at both widths: one make per sheet whatever step shows (a second after All kinds waits; none once one succeeded and
// what it made is opening); an override kind's offer waits for the one in effect above (Coding tools with bash off
// above start with bash off, a slow list never makes them look plain); the last override kind leaving `makes` keeps the
// form, its draft and the make's refusal, and makes emptying keeps the open sheet and its draft (Make waits for the
// make tick); a form started from the nearest defaults stays, with its draft, while another page's Defaults made there
// become the nearest, and Make shows the refusal; a sheet narrowed to a kind offers only it; the open list reads the
// plugins' titles once; a direct start's default name is the kind's title. A kind without a form picked while a make is
// out waits as Make does; an interface's step lists its kinds as `makes` offers them now (page audit). Skipped without `P4_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WorkspaceId } from "@earendil-works/p4/v1";
import { SessionDefaultsKind } from "@earendil-works/p4/v1/sessions";
import { BROWSER_SKIP, DESKTOP, ids, type PageWorld, PHONE, pageWorld } from "@earendil-works/p4/v1/testing";
import { CodingToolsKind } from "@earendil-works/p4/v1/tools";
import {
	gatedFrames,
	gateFrames,
	heldFrames,
	releaseFrames,
	sentFrames,
	THINGS_PROBE,
} from "../../../test/page-tools.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";

const NOTES = "pi.notes.notes";
const PLACE = "pi.test-places.place";
const PROVIDER = "pi.providers.model-provider";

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

/** Opens the add sheet behind its button (probe `add-closed` or `add-opens`): its list. */
async function openList(w: PageWorld): Promise<void> {
	await w.page.browser.click('[data-open-dialog="add"]');
	await w.shows("[data-things-make-choices]");
}

/** The make step's name as shown: its field's text while it is open, else the title's. */
const NAME_SHOWN = `(document.querySelector("[data-things-make-name]")?.value ?? document.querySelector("[data-things-make-name-open]")?.textContent)`;

/** Types `text` at the end of the make step's name, opened for it (its field focused, `[data-things-make-name]`). */
async function typeName(w: PageWorld, text: string): Promise<void> {
	const { browser } = w.page;
	await browser.click("[data-things-make-name-open]");
	await browser.wait(`document.querySelector("[data-things-make-name]") !== null`);
	await browser.evaluate(`document.querySelector("[data-things-make-name]").focus()`);
	await browser.evaluate(
		`(() => { const f = document.activeElement; f.setSelectionRange(f.value.length, f.value.length); })()`,
	);
	await browser.call("Input.insertText", { text });
}

describe("the add sheet makes once", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const width = viewport.phone ? "phone" : "desktop";

		it(`All kinds while a make is out: the next kind's Make waits, one call goes (${width})`, async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
			try {
				const { browser } = w.page;
				await w.recordFrames();
				await w.probe("add-closed");
				await openList(w);
				// A place: a kind with a form, so its make step shows (one without makes at once).
				const place = `[data-things-recommended] [data-things-make="${PLACE}"]`;
				await browser.click(place);
				await w.shows("[data-things-make-go]:not([disabled])");
				await gateFrames(w.page, "");
				try {
					await browser.click("[data-things-make-go]");
					await gatedFrames(w.page);
					await browser.click("[data-things-make-back]");
					await browser.click(place);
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

		// Page audit (things.md, React 1): a kind without a make form is made as its step mounts, which bypassed Make's hold.
		it(`All kinds while a make is out: a kind without a form waits too, one call goes (${width})`, async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
			try {
				const { browser } = w.page;
				await w.recordFrames();
				await w.probe("add-closed");
				await openList(w);
				await browser.click(`[data-things-recommended] [data-things-make="${PLACE}"]`);
				await w.shows("[data-things-make-go]:not([disabled])");
				await gateFrames(w.page, "");
				try {
					await browser.click("[data-things-make-go]");
					await gatedFrames(w.page);
					await browser.click("[data-things-make-back]");
					await browser.click(`[data-things-make-choices] [data-things-make="${NOTES}"]`);
					await w.shows(`[data-things-make-step="${NOTES}"] [data-things-make-go][disabled]`);
					assert.equal(await heldCalls(w), 1, "one make call");
				} finally {
					await releaseFrames(w.page);
				}
			} finally {
				await w.close();
			}
		});

		// Page audit (things.md, React 1): the sheet's one action showed its last refusal on every step.
		it(`a make's refusal stays on its step: a step picked again starts clean (${width})`, async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
			try {
				const { browser } = w.page;
				await w.recordFrames();
				await w.probe("add-closed");
				await openList(w);
				await browser.click(`[data-things-recommended] [data-things-make="${PLACE}"]`);
				await w.shows("[data-things-make-go]:not([disabled])");
				// Make pressed, then (before its make lands) a Participant of Team: the make is refused.
				await gateFrames(w.page, "");
				await browser.click("[data-things-make-go]");
				await gatedFrames(w.page);
				await w.role(w.party, "participant");
				await releaseFrames(w.page);
				await w.shows(`[data-things-make-step="${PLACE}"] [data-error-line]`);
				await browser.click("[data-things-make-back]");
				await w.role(w.party, "editor");
				await browser.click(`[data-things-make-choices] [data-things-make="${PLACE}"]`);
				await w.shows(`[data-things-make-step="${PLACE}"] [data-things-make-go]`);
				assert.ok(await w.gone("[data-error-line]"), "no refusal of another try shown");
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});

		// Page audit (things.md, React 1): the step kept the kinds as the row was picked.
		it(`an interface's step lists its kinds as makes offers them now (${width})`, async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
			try {
				const { browser } = w.page;
				await w.probe("add");
				await browser.click(`[data-things-things] [data-things-interface="${PROVIDER}"]`);
				const step = `[data-things-interface-step="${PROVIDER}"]`;
				await w.shows(`${step} [data-things-make]`);
				// A Participant of Team is offered nothing there: the step lists no kind to pick.
				await w.role(w.party, "participant");
				await browser.wait(`document.querySelector(${JSON.stringify(`${step} [data-things-make]`)}) === null`);
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it(`a make that succeeded holds Make while what it made opens (${width})`, async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
			try {
				const { browser } = w.page;
				await w.recordFrames();
				await w.probe("add-opens");
				await openList(w);
				await browser.click(`[data-things-recommended] [data-things-make="${PLACE}"]`);
				await w.shows("[data-things-make-go]:not([disabled])");
				// The open moves at once to the made workspace's arrival address (a probe page decides nothing: testing.md,
				// `pageWorld`), the sheet's entry taken: Make is gone with it, never pressed twice.
				const calls = async () => (await sentFrames(w.page)).filter((frame) => frame.kind === "call").length;
				const before = await calls();
				await browser.click("[data-things-make-go]");
				await browser.wait(`location.pathname.startsWith("/at/w/")`);
				assert.equal(
					await browser.evaluate(`document.querySelector("[data-things-make-go]")?.disabled ?? true`),
					true,
					"held or gone once the made workspace opens",
				);
				assert.equal((await calls()) - before, 1, "one make");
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
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner", viewport });
			try {
				const { browser } = w.page;
				await makeTools(w, w.team, ["bash"]);
				const inner = await w.workspace("Inner", w.team);
				await w.recordFrames();
				await w.probe("add-closed", { w: inner });
				await w.shows('[data-open-dialog="add"]');
				await gateFrames(w.page, "pi.things.things-list");
				try {
					await browser.click('[data-open-dialog="add"]');
					await gatedFrames(w.page);
					// While the list is out, the coding tools are no plain offer: nothing to pick yet.
					assert.ok(await w.gone(`[data-things-make="${CodingToolsKind.name}"]:not([data-things-overriding])`));
				} finally {
					await releaseFrames(w.page);
				}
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
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
			try {
				const { browser } = w.page;
				// Coding tools here: Defaults is the one override kind left in Team's `makes`.
				await makeTools(w, w.team, []);
				await w.probe("add-start", { start: SessionDefaultsKind.name });
				await w.shows("[data-things-add-thing] [data-things-make-go]:not([disabled])");
				await typeName(w, " draft");
				const draft = await browser.evaluate<string>(NAME_SHOWN);
				// Another page makes Team's Defaults first: no override kind is left in `makes`.
				await makeDefaults(w, "competing");
				await browser.click("[data-things-add-thing] [data-things-make-go]");
				await w.shows(`[data-things-make-step="${SessionDefaultsKind.name}"] [data-error-line]`);
				assert.equal(await browser.evaluate(NAME_SHOWN), draft);
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it(`an open sheet stays with its draft when makes empties; Make waits for the tick (${width})`, async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
			try {
				const { browser } = w.page;
				await w.probe("add-closed");
				await openList(w);
				await browser.click(`[data-things-recommended] [data-things-make="${PLACE}"]`);
				await w.shows("[data-things-make-go]:not([disabled])");
				await typeName(w, " draft");
				const draft = await browser.evaluate<string>(NAME_SHOWN);
				// A Participant of Team is offered nothing there: the open sheet stays.
				await w.role(w.party, "participant");
				assert.equal(await browser.evaluate(NAME_SHOWN), draft);
				// Without the make tick Make waits; Editor again, the same sheet makes the workspace with the draft's name.
				await w.shows("[data-things-make-go][disabled]");
				await w.role(w.party, "editor");
				await browser.click("[data-things-make-go]");
				await browser.wait(`document.querySelector("[data-added]").textContent !== ""`);
				const workspace = ids.workspace(await browser.text("[data-added]"));
				const made = await w.store((store, ctx) => store.workspace(workspace, ctx));
				assert.equal(made?.name, draft.trim());
			} finally {
				await w.close();
			}
		});

		it(`a form started from the nearest defaults stays while new nearest ones come, and Make shows the refusal (${width})`, async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
			try {
				const { browser } = w.page;
				// A quiet place: Pi's defaults are hidden there, so the form starts from the nearest the person reads (none).
				const quiet = await w.workspace("Quiet", w.team);
				await w.store((store, ctx) => store.setDefaults({ workspace: quiet, showsThings: false }, ctx));
				await w.recordFrames();
				await w.probe("add-start", { w: quiet, start: SessionDefaultsKind.name });
				await w.shows("[data-things-add-thing] [data-things-make-go]:not([disabled])");
				await typeName(w, " draft");
				const draft = await browser.evaluate<string>(NAME_SHOWN);
				// Another page makes the quiet place's Defaults first; the page's read of them is held back.
				await gateFrames(w.page, "");
				const made = await makeDefaults(w, "competing", quiet);
				await eventually(
					() => heldFrames(w.page),
					(frames) => frames.some((frame) => frame.kind === "hold" && frame.params.includes(made)),
				);
				// The new nearest defaults are listed, not read yet: the form and its draft stay.
				await w.shows("[data-things-add-thing] [data-things-make-go]");
				assert.equal(await browser.evaluate(NAME_SHOWN), draft);
				await releaseFrames(w.page);
				await browser.click("[data-things-add-thing] [data-things-make-go]");
				await w.shows(`[data-things-make-step="${SessionDefaultsKind.name}"] [data-error-line]`);
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});

describe("the add sheet's list", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const width = viewport.phone ? "phone" : "desktop";

		it(`a sheet narrowed to a kind offers only it (${width})`, async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
			try {
				await w.probe("add", { of: "notes" });
				await w.shows("[data-things-make-choices]");
				const kinds = await w.page.browser.evaluate<string[]>(
					`[...new Set([...document.querySelectorAll("[data-things-make]")].map((e) => e.dataset.thingsMake))]`,
				);
				assert.deepEqual(kinds, [NOTES]);
			} finally {
				await w.close();
			}
		});

		it(`the open list reads the plugins' titles once, not per row (${width})`, async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
			try {
				const { browser } = w.page;
				await w.probe("add-closed");
				await w.shows('[data-open-dialog="add"]');
				const before = await browser.evaluate<number>("window.titleReads");
				await openList(w);
				await w.shows("[data-things-places]");
				assert.ok((await browser.evaluate<number>("window.titleReads")) - before <= 1);
			} finally {
				await w.close();
			}
		});

		it(`a direct start's default name is the kind's title, not its id (${width})`, async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
			try {
				await w.probe("add-start", { start: SessionDefaultsKind.name });
				await w.shows("[data-things-make-go]");
				const name = await w.page.browser.text("[data-things-make-name-open]");
				assert.equal(name, "Session defaults");
			} finally {
				await w.close();
			}
		});
	}
});
