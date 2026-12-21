// The add sheet under the round-1 review's traces (ERNDL-1503 step 4a; Astra's repros) on page stand-ins
// (`things-stand-ins.tsx`: the things probe's `add`, `add-closed`, `add-opens` and `add-start`), the make answered by
// the case, held out until it settles: one make per sheet whatever step shows (a second after All kinds waits; none once
// one succeeded and what it made is opening); the last override kind leaving `makes` keeps the form, its draft and the
// make's refusal, and makes emptying keeps the open sheet and its draft (Make waits for the make tick, then makes with
// the draft's name); a sheet narrowed to a kind offers only it; the open list reads the plugins' titles once; a direct
// start's default name is the kind's title. In a browser (`make-sheet.test.ts`): one run of each held make, the
// override kinds' offers waiting on what is in effect above, and refusals the World decides (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, invalid, type Makes } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, ids, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns, StandInAnswers, StandInPlace } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { PLACES_PAGE } from "../../../test/places-page.ts";
import { infoOf, pluginInfoStandIn } from "../../../test/plugin-info-stand-in.ts";
import { PI, PLACE, TEAM, thingsProbe } from "./things-stand-ins.tsx";

/** What Team offers to make: places, documents and session defaults. */
const MAKES: Makes = [PLACE, DocumentKind.name, SessionDefaultsKind.name];

/** Pi > Team, where Anna is an Editor making `MAKES`. */
const TREE: StandInPlace = {
	workspace: PI,
	kind: ids.kind("pi.things.pi"),
	name: "Root",
	children: [{ workspace: TEAM, kind: PLACE, name: "Team", ticks: ["move", "rename", "hide"], makes: MAKES }],
};

/** A make out, settled by the case: made, or refused. */
type Out = { readonly method: string; made(): void; refuse(): void };

/** The makes the page sent, in order, each out until the case settles it. */
const out: Out[] = [];

let page: PageStandIns | undefined;

afterEach(async () => {
	for (const each of out) each.made();
	out.length = 0;
	const opened = page;
	page = undefined;
	if (opened === undefined) return;
	try {
		assert.deepEqual(opened.errors, []);
	} finally {
		await opened.close(context);
	}
});

/** Each make held out until the case settles it: a workspace or thing made by its number, or refused. */
const MAKING: StandInAnswers = ({ method }) =>
	method !== "makeWorkspace" && method !== "makeThing"
		? undefined
		: new Promise((resolve, reject) => {
				const made = ids.workspace(`made-${out.length + 1}`);
				out.push({
					method,
					made: () => resolve(method === "makeWorkspace" ? { workspace: made } : { thing: made }),
					refuse: () => reject(invalid("args", "test: refused")),
				});
			});

/** The probe `probe` with `params` at Team, at `viewport`, its makes answered by `MAKING`. */
async function opened(probe: string, params: Readonly<Record<string, string>>, viewport: Viewport) {
	page = await thingsProbe(probe, params, {
		tree: TREE,
		kinds: [DocumentKind, SessionDefaultsKind],
		// A place's title, make form and Recommended (the places test plugin's), the session defaults' title and form
		// (the sessions plugin's, with the registries it contributes to).
		facets: [PLACES_PAGE],
		builtIns: ["sessions", "transcript", "mentions", "preferences"],
		// The documents' plugin as everyone sees it: a sheet narrowed to its kind is headed by its title.
		serve: [pluginInfoStandIn([infoOf("pi.markdown-documents", "Documents")])],
		answers: MAKING,
		viewport,
	});
	return page;
}

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** Clicks what `selector` finds, once there. */
async function press(selector: string): Promise<void> {
	await page!.user.click(await present(selector));
}

/** Opens the add sheet behind its button: its list. */
async function openList(): Promise<void> {
	await press('[data-open-dialog="add"]');
	await present("[data-things-make-choices]");
}

/** The make step's name as shown: its field's text while it is open, else the title's. */
const nameShown = () =>
	document.querySelector<HTMLInputElement>("[data-things-make-name]")?.value ??
	document.querySelector("[data-things-make-name-open]")?.textContent;

/** Types `text` at the end of the make step's name, opened for it. */
async function typeName(text: string): Promise<void> {
	await press("[data-things-make-name-open]");
	await page!.user.type(await present("[data-things-make-name]"), text);
}

/** The makes sent so far. */
const makes = () => page!.log.calls.filter(({ method }) => method === "makeWorkspace" || method === "makeThing");

for (const viewport of [DESKTOP, PHONE]) {
	const width = viewport.phone ? "phone" : "desktop";

	describe(`the add sheet makes once, on stand-ins (${width})`, () => {
		it("All kinds while a make is out: the next kind's Make waits, one call goes", async () => {
			await opened("add-closed", {}, viewport);
			await openList();
			// A place: a kind with a form, so its make step shows (one without makes at once).
			const place = `[data-things-make-choices] [data-things-make="${PLACE}"]`;
			await press(place);
			await press("[data-things-make-go]:not([disabled])");
			await waitFor(() => assert.equal(out.length, 1, "the make out"));
			await press("[data-things-make-back]");
			await press(place);
			const go = await present("[data-things-make-go]");
			assert.ok(go.matches(":disabled"), "the second kind waits for the first make");
			assert.equal(makes().length, 1, "one make call");
		});

		// Page audit (things.md, React 1): a kind without a make form is made as its step mounts, which bypassed Make's hold.
		async function waitingDocument() {
			await opened("add-closed", {}, viewport);
			await openList();
			await press(`[data-things-make-choices] [data-things-make="${PLACE}"]`);
			await press("[data-things-make-go]:not([disabled])");
			await waitFor(() => assert.equal(out.length, 1, "the make out"));
			await press("[data-things-make-back]");
			await press(`[data-things-make-choices] [data-things-make="${DocumentKind.name}"]`);
			const go = await present(`[data-things-make-step="${DocumentKind.name}"] [data-things-make-go]`);
			assert.ok(go.matches(":disabled"), "Document waits for the first make");
			assert.equal(makes().length, 1, "one make call");
		}

		it("a delayed Document uses the edited name when the earlier make is refused", async () => {
			await waitingDocument();
			await typeName(" draft");
			const draft = nameShown()!;
			await page!.user.keyboard("{Enter}");
			out[0]!.refuse();
			await waitFor(() => assert.equal(makes().length, 2));
			assert.deepEqual(makes()[1]!.args, { kind: DocumentKind.name, name: draft.trim(), input: {} });
		});

		it("a delayed Document never submits a blank name or an unfinished rename", async () => {
			await waitingDocument();
			await press("[data-things-make-name-open]");
			const field = await present("[data-things-make-name]");
			await page!.user.clear(field);
			out[0]!.refuse();
			await page!.user.type(field, "Ideas");
			await present("[data-things-make-go]:not([disabled])");
			assert.equal(makes().length, 1, "the draft is not submitted");
			await press("[data-things-make-go]");
			await waitFor(() => assert.equal(makes().length, 2));
			assert.deepEqual(makes()[1]!.args, { kind: DocumentKind.name, name: "Ideas", input: {} });
		});
	});

	describe(`the add sheet's list, on stand-ins (${width})`, () => {
		it("a sheet narrowed to a kind offers only it", async () => {
			await opened("add", { of: "documents" }, viewport);
			await present("[data-things-make-choices] [data-things-make]");
			const kinds = new Set(
				[...document.querySelectorAll<HTMLElement>("[data-things-make]")].map((e) => e.dataset.thingsMake),
			);
			assert.deepEqual([...kinds], [DocumentKind.name]);
		});

		it("the open list reads the plugins' titles once, not per row", async () => {
			await opened("add-closed", {}, viewport);
			await present('[data-open-dialog="add"]');
			const reads = () => (window as Window & { titleReads?: number }).titleReads ?? 0;
			const before = reads();
			await openList();
			await present(`[data-things-make-choices] [data-things-make="${DocumentKind.name}"]`);
			assert.ok(reads() - before <= 1, `${reads() - before} reads`);
		});

		it("a direct start's default name is the kind's title, not its id", async () => {
			await opened("add-start", { start: SessionDefaultsKind.name }, viewport);
			await present("[data-things-make-go]");
			assert.equal(document.querySelector("[data-things-make-name-open]")?.textContent, "Session defaults");
		});
	});
}

// The browser keeps each one's desktop run.
describe("the add sheet's held makes, on stand-ins (phone)", () => {
	it("a make that succeeded holds Make while what it made opens", async () => {
		await opened("add-opens", {}, PHONE);
		await openList();
		await press(`[data-things-make-choices] [data-things-make="${PLACE}"]`);
		await press("[data-things-make-go]:not([disabled])");
		await waitFor(() => assert.equal(out.length, 1, "the make out"));
		out[0]!.made();
		// The open moves at once to the made workspace's arrival address (a probe page decides nothing), the sheet's
		// entry taken: Make is gone with it, never pressed twice.
		await waitFor(() => assert.ok(page!.history.url.startsWith("/at/w/"), "what it made opens"));
		const go = document.querySelector<HTMLButtonElement>("[data-things-make-go]");
		assert.ok(go === null || go.disabled, "held or gone once the made workspace opens");
		assert.equal(makes().length, 1, "one make");
	});

	it("leaving makes keeps the open form, its draft and the make's refusal", async () => {
		await opened("add-start", { start: SessionDefaultsKind.name }, PHONE);
		await present("[data-things-add-thing] [data-things-make-go]:not([disabled])");
		await typeName(" draft");
		const draft = nameShown();
		// Another page makes Team's Defaults first: the override kind leaves `makes`.
		page!.behavior.setMakes(TEAM, [PLACE, DocumentKind.name]);
		await press("[data-things-add-thing] [data-things-make-go]:not([disabled])");
		await waitFor(() => assert.equal(out.length, 1, "the make out"));
		out[0]!.refuse();
		await present(`[data-things-make-step="${SessionDefaultsKind.name}"] [data-error-line]`);
		assert.equal(nameShown(), draft, "the draft kept");
	});

	it("an open sheet stays with its draft when makes empties; Make waits for the tick", async () => {
		await opened("add-closed", {}, PHONE);
		await openList();
		await press(`[data-things-make-choices] [data-things-make="${PLACE}"]`);
		await present("[data-things-make-go]:not([disabled])");
		await typeName(" draft");
		const draft = nameShown()!;
		// Offered nothing there: the open sheet stays, Make waits for the make tick.
		page!.behavior.setMakes(TEAM, []);
		await present("[data-things-make-go][disabled]");
		assert.equal(nameShown(), draft, "the draft kept");
		// Offered again: the same sheet makes the workspace with the draft's name.
		page!.behavior.setMakes(TEAM, MAKES);
		await press("[data-things-make-go]:not([disabled])");
		await waitFor(() => assert.equal(out.length, 1, "the make out"));
		assert.equal((makes()[0]!.args as { readonly name: string }).name, draft.trim(), "made with the draft's name");
	});
});
