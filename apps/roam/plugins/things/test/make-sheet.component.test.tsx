// The add sheet under the round-1 review's traces (ERNDL-1503 step 4a; Astra's repros) in a page
// (`things-page.tsx`: the things probe's `add`, `add-closed`, `add-opens` and `add-start`), a make held
// back until the case settles it: one make per sheet whatever step shows (a second after All kinds waits; none once
// one succeeded and what it made is opening); the last override kind leaving `makes` keeps the form, its draft and the
// make's refusal, and makes emptying keeps the open sheet and its draft (Make waits for the make tick, then makes with
// the draft's name); a sheet narrowed to a kind offers only it; the open list reads the plugins' titles once; a direct
// start's default name is the kind's title. The whole app's page (`make-sheet.test.ts`): one run of each held make, the
// override kinds' offers waiting on what is in effect above, and refusals the World decides (ERNDL-1768).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { invalid, Workspace } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { FIRST_DEFAULTS, SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, PHONE, Place, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { PLACES_PAGE } from "../../../test/places-page.ts";
import { press } from "./share-steps.tsx";
import { Makes, present, thingsPage } from "./things-page.tsx";

/** The probe `probe` with `params` at Team, whose Editor may make places, documents and session defaults there. */
async function opened(
	probe: string,
	params: Readonly<Record<string, string>>,
	viewport: Viewport,
): Promise<ComponentPage> {
	const { page } = await thingsPage(
		{
			viewport,
			// A place's title, make form and Recommended (the places test plugin's), the session defaults' title and form
			// (the sessions plugin's, with the registries it contributes to).
			facets: [PLACES_PAGE],
			builtIns: ["sessions", "transcript", "mentions", "preferences"],
		},
		async ({ team }) => ({ probe, params, beside: <Makes workspace={team} /> }),
	);
	return page;
}

/** Opens the add sheet behind its button: its list. */
async function openList(page: ComponentPage): Promise<void> {
	await press(page, '[data-open-dialog="add"]');
	await present("[data-things-make-choices]");
	await page.loaded();
}

/** The row of `kind` in the open list. */
const choice = (kind: string) => `[data-things-make-choices] [data-things-make="${kind}"]`;

/** Opens the list's make step of a place (a kind with a form, so its step shows) and presses Make, the make held back. */
async function placeOut(page: ComponentPage) {
	await openList(page);
	await press(page, choice(Place.name));
	const make = page.calls.hold(Workspace, "makeWorkspace");
	await press(page, "[data-things-make-go]:not([disabled])");
	await make.made;
	return make;
}

/** The make step's name as shown: its field's text while it is open, else the title's. */
const nameShown = () =>
	document.querySelector<HTMLInputElement>("[data-things-make-name]")?.value ??
	document.querySelector("[data-things-make-name-open]")?.textContent;

/** Types `text` at the end of the make step's name, opened for it. */
async function typeName(page: ComponentPage, text: string): Promise<void> {
	await press(page, "[data-things-make-name-open]");
	await page.user.type(await present("[data-things-make-name]"), text);
}

/** The makes the page asked for so far. */
const makes = (page: ComponentPage) =>
	page.calls.log.filter(({ method }) => method === "makeWorkspace" || method === "makeThing");

const REFUSED = invalid("args", "test: refused");

for (const viewport of [DESKTOP, PHONE]) {
	const width = viewport.phone ? "phone" : "desktop";

	describe(`the add sheet makes once (${width})`, () => {
		it("All kinds while a make is out: the next kind's Make waits, one call goes", async () => {
			const page = await opened("add-closed", {}, viewport);
			const make = await placeOut(page);
			await press(page, "[data-things-make-back]");
			await press(page, choice(Place.name));
			const go = await present("[data-things-make-go]");
			assert.ok(go.matches(":disabled"), "the second kind waits for the first make");
			assert.equal(makes(page).length, 1, "one make call");
			make.release();
			await waitFor(() => assert.notEqual(document.querySelector("[data-added]:not(:empty)"), null));
			assert.equal(makes(page).length, 1, "and none after it");
		});

		// Page audit (things.md, React 1): a kind without a make form is made as its step mounts, which bypassed Make's hold.
		async function waitingDocument() {
			const page = await opened("add-closed", {}, viewport);
			const make = await placeOut(page);
			await press(page, "[data-things-make-back]");
			await press(page, choice(DocumentKind.name));
			const go = await present(`[data-things-make-step="${DocumentKind.name}"] [data-things-make-go]`);
			assert.ok(go.matches(":disabled"), "Document waits for the first make");
			assert.equal(makes(page).length, 1, "one make call");
			return { page, make };
		}

		it("a delayed Document uses the edited name when the earlier make is refused", async () => {
			const { page, make } = await waitingDocument();
			await typeName(page, " draft");
			const draft = nameShown()!;
			await page.user.keyboard("{Enter}");
			make.refuse(REFUSED);
			await waitFor(() => assert.equal(makes(page).length, 2));
			assert.deepEqual(makes(page)[1]!.args, [{ kind: DocumentKind.name, name: draft.trim(), input: {} }]);
		});

		it("a delayed Document never submits a blank name or an unfinished rename", async () => {
			const { page, make } = await waitingDocument();
			await press(page, "[data-things-make-name-open]");
			const field = await present("[data-things-make-name]");
			await page.user.clear(field);
			make.refuse(REFUSED);
			await page.loaded();
			assert.equal(makes(page).length, 1, "a blank name is not submitted");
			await page.user.type(field, "Ideas");
			await present("[data-things-make-go]:not([disabled])");
			assert.equal(makes(page).length, 1, "the draft is not submitted");
			await press(page, "[data-things-make-go]");
			await waitFor(() => assert.equal(makes(page).length, 2));
			assert.deepEqual(makes(page)[1]!.args, [{ kind: DocumentKind.name, name: "Ideas", input: {} }]);
		});
	});

	describe(`the add sheet's list (${width})`, () => {
		it("a sheet narrowed to a kind offers only it", async () => {
			await opened("add", { of: "documents" }, viewport);
			await present("[data-things-make-choices] [data-things-make]");
			const kinds = new Set(
				[...document.querySelectorAll<HTMLElement>("[data-things-make]")].map((e) => e.dataset.thingsMake),
			);
			assert.deepEqual([...kinds], [DocumentKind.name]);
		});

		it("the open list reads the plugins' titles once, not per row", async () => {
			const page = await opened("add-closed", {}, viewport);
			await present('[data-open-dialog="add"]');
			const reads = () => (window as Window & { titleReads?: number }).titleReads ?? 0;
			const before = reads();
			await openList(page);
			await present(choice(DocumentKind.name));
			assert.ok(reads() - before <= 1, `${reads() - before} reads`);
		});

		it("a direct start's default name is the kind's title, not its id", async () => {
			await opened("add-start", { start: SessionDefaultsKind.name }, viewport);
			await present("[data-things-make-go]");
			assert.equal(document.querySelector("[data-things-make-name-open]")?.textContent, "Session defaults");
		});
	});
}

// The whole app's page keeps each one's desktop run.
describe("the add sheet's held makes (phone)", () => {
	it("a make that succeeded holds Make while what it made opens", async () => {
		const page = await opened("add-opens", {}, PHONE);
		const make = await placeOut(page);
		make.release();
		// The open moves at once to the made workspace's arrival address (a probe page decides nothing), the sheet's
		// entry taken: Make is gone with it, never pressed twice.
		await waitFor(() => assert.ok(location.pathname.startsWith("/at/w/"), "what it made opens"));
		const go = document.querySelector<HTMLButtonElement>("[data-things-make-go]");
		assert.ok(go === null || go.disabled, "held or gone once the made workspace opens");
		assert.equal(makes(page).length, 1, "one make");
	});

	it("leaving makes keeps the open form, its draft and the make's refusal", async () => {
		const page = await opened("add-start", { start: SessionDefaultsKind.name }, PHONE);
		await present("[data-things-add-thing] [data-things-make-go]:not([disabled])");
		await typeName(page, " draft");
		const draft = nameShown();
		// Another page makes Team's Defaults first: the override kind leaves `makes`.
		await page.make(SessionDefaultsKind, { name: "Defaults", input: { defaults: FIRST_DEFAULTS } });
		await waitFor(() => {
			const makes = document.querySelector<HTMLElement>("[data-makes]")?.dataset.makes?.split(" ") ?? [];
			assert.ok(makes.includes(DocumentKind.name) && !makes.includes(SessionDefaultsKind.name), "left makes");
		});
		await present(`[data-things-make-step="${SessionDefaultsKind.name}"]`);
		assert.equal(nameShown(), draft, "the open form and its draft kept");
		await press(page, "[data-things-add-thing] [data-things-make-go]:not([disabled])");
		await present(`[data-things-make-step="${SessionDefaultsKind.name}"] [data-error-line]`);
		assert.equal(makes(page).length, 1, "asked, and refused by the server");
		assert.equal(nameShown(), draft, "the draft kept");
	});

	it("an open sheet stays with its draft when makes empties; Make waits for the tick", async () => {
		const page = await opened("add-closed", {}, PHONE);
		await openList(page);
		await press(page, choice(Place.name));
		await present("[data-things-make-go]:not([disabled])");
		await typeName(page, " draft");
		const draft = nameShown()!;
		// Offered nothing there: the open sheet stays, Make waits for the make tick.
		await page.setRole("viewer");
		await present("[data-things-make-go][disabled]");
		assert.equal(nameShown(), draft, "the draft kept");
		// Offered again: the same sheet makes the workspace with the draft's name.
		await page.setRole("editor");
		await press(page, "[data-things-make-go]:not([disabled])");
		await waitFor(() => assert.equal(makes(page).length, 1, "the make asked for"));
		assert.equal((makes(page)[0]!.args[0] as { readonly name: string }).name, draft.trim(), "with the draft's name");
	});
});
