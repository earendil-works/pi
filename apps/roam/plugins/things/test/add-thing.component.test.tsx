// The add sheet's steps (`add-thing.tsx`) in a page (`things-page.tsx`: the things probe's `add` and
// `add-start`), in Team, a place: Recommended (document, session, place, as the places test plugin names them), then
// Places and Things apart, each kind once; one search over both, kept across the steps; a session picked goes to where
// it is made (the coding app's start screen, `MakeElsewhere`), no make step, the sheet closed; a kind's make step's All
// kinds goes back to the list; Back closes the sheet whatever step it shows. A make form whose kind leaves `makes`
// meanwhile keeps its form and shows the make's refusal. Each kind's row names its plugin by its manifest's title
// (`PluginInfo`, held once per plugin the list shows, none for a folded Configuration's), in German through the
// plugins' texts; a sheet narrowed to one kind whose kinds come from one plugin lists them under that plugin's title, not
// Things, no row naming the plugin.
// The whole app's page (`add-thing.test.ts`): what the World lets each page person make, the make itself,
// an interface's one row, the fold in a session, focus and history across documents (ERNDL-1768).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import { FIRST_DEFAULTS, SessionDefaultsKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { Place } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage, ComponentPageOptions } from "@earendil-works/pi-roam/v1/testing/component";
import { Components, componentOf, SheetFrame } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { PLACES_PAGE } from "../../../test/places-page.ts";
import { press } from "./share-steps.tsx";
import { absent, gone, Makes, present, thingsPage } from "./things-page.tsx";

/** A session made where the coding app starts one; the session defaults' title and form; the registries they feed. */
const BUILT_INS = ["coding", "layout", "sessions", "transcript", "mentions", "preferences"];

/** The probe `probe` with `params` at Team, for its Editor; a place's title, form and Recommended the places plugin's. */
async function opened(
	probe: string,
	params: Readonly<Record<string, string>> = {},
	options: Omit<ComponentPageOptions, "address"> = {},
): Promise<ComponentPage> {
	const { page } = await thingsPage({ facets: [PLACES_PAGE], builtIns: BUILT_INS, ...options }, async ({ team }) => ({
		probe,
		params,
		beside: <Makes workspace={team} />,
	}));
	return page;
}

/** The kinds `part` lists, in order. */
const listed = (part: string) =>
	[...document.querySelectorAll<HTMLElement>(`${part} [data-things-make]`)].map((row) => row.dataset.thingsMake!);

/** Types `text` into the sheet's search, as it is. */
async function search(page: ComponentPage, text: string): Promise<void> {
	const field = await present("[data-things-add-query]");
	await page.user.clear(field);
	await page.user.type(field, text);
}

/** The plugins whose info the page holds, in name order. */
const infoHeld = (page: ComponentPage) =>
	page.frames
		.holds()
		.filter(({ contract }) => contract === "pi.things.plugin-info")
		.map(({ params }) => (JSON.parse(params) as { readonly name: string }).name)
		.sort();

/** The plugin that declares `kind`: a kind's name is its plugin's and one part more. */
const pluginOf = (kind: string) => kind.slice(0, kind.lastIndexOf("."));

describe("the add sheet's steps", () => {
	it("lists Recommended, then Places and Things apart; one search over both, kept; All kinds goes back; Back closes it", async () => {
		const page = await opened("add");
		await present("[data-things-recommended] [data-things-make]");
		assert.deepEqual(listed("[data-things-recommended]"), [DocumentKind.name, SessionWorkspace.name, Place.name]);
		// Places and Things: what else the Editor may make here, each kind once (what Recommended shows, they leave
		// out).
		const places = listed("[data-things-places]");
		assert.ok(places.includes(Project.name) && !places.includes(Place.name), places.join());
		assert.ok(!listed("[data-things-things]").includes(DocumentKind.name), "documents once, in Recommended");
		await search(page, "ses");
		await waitFor(() => assert.deepEqual(listed("[data-things-recommended]"), [SessionWorkspace.name]));
		assert.deepEqual(listed("[data-things-places]"), [], "no place kind matches");
		await search(page, "place");
		await waitFor(() => assert.equal(listed("[data-things-recommended]")[0], Place.name));
		await press(page, `[data-things-recommended] [data-things-make="${Place.name}"]`);
		await present(`[data-things-make-step="${Place.name}"]`);
		assert.equal(document.querySelector("[data-things-make-back]")?.getAttribute("aria-label"), "Back to All kinds");
		await press(page, "[data-things-make-back]");
		await present("[data-things-make-choices]");
		// The search kept across the steps.
		assert.equal(document.querySelector<HTMLInputElement>("[data-things-add-query]")?.value, "place");
		// Back closes the sheet whatever step it shows.
		await press(page, `[data-things-recommended] [data-things-make="${Place.name}"]`);
		await present(`[data-things-make-step="${Place.name}"]`);
		assert.ok(!absent("[data-sheet-frame]"));
		history.back();
		await gone("[data-sheet-frame]");
	});

	it("keeps Back inside a replacement frame with only title, children and close", async () => {
		const frame = defineFacet((_host, self) => {
			self.contribute(Components, [
				componentOf(
					SheetFrame,
					({ title, onClose, children }) => (
						<section data-test-frame="">
							<h1>{title}</h1>
							<button type="button" onClick={onClose}>
								Close
							</button>
							{children}
						</section>
					),
					{ replaces: true },
				),
			]);
		});
		const page = await opened(
			"add",
			{},
			{ builtIns: [], facets: [PLACES_PAGE, { name: "test-frame", facet: frame }] },
		);
		await press(page, `[data-test-frame] [data-things-make="${Place.name}"]`);
		await present("[data-things-make-step]");
		const back = document.querySelector<HTMLElement>("[data-test-frame] [data-things-make-back]");
		assert.ok(back, "a replacement frame keeps the step's Back control");
		await page.user.click(back);
		await present("[data-things-make-choices]");
	});

	it("goes, for a session, to where the coding app makes one: no make step, the sheet closed", async () => {
		const page = await opened("add");
		await press(page, `[data-things-recommended] [data-things-make="${SessionWorkspace.name}"]`);
		await waitFor(() => assert.ok(location.pathname.includes("/~new/"), "the start screen"));
		await gone("[data-sheet-frame]");
		assert.ok(absent("[data-things-make-step]"), "no make step");
	});

	it("keeps its form and shows the refusal when its kind leaves makes meanwhile (the last override kind made elsewhere)", async () => {
		const page = await opened("add-start", { start: SessionDefaultsKind.name });
		await present("[data-things-add-thing] [data-things-make-go]:not([disabled])");
		// Another page makes Team's Defaults first: Defaults leaves `makes`.
		await page.make(SessionDefaultsKind, { name: "Defaults", input: { defaults: FIRST_DEFAULTS } });
		await waitFor(() => {
			const makes = document.querySelector<HTMLElement>("[data-makes]")?.dataset.makes?.split(" ") ?? [];
			assert.ok(makes.includes(DocumentKind.name) && !makes.includes(SessionDefaultsKind.name), "left makes");
		});
		assert.ok(!absent(`[data-things-make-step="${SessionDefaultsKind.name}"]`), "the open form kept");
		await press(page, "[data-things-add-thing] [data-things-make-go]:not([disabled])");
		await present(`[data-things-make-step="${SessionDefaultsKind.name}"] [data-error-line]`);
	});

	it("names each kind's plugin by its manifest's title, in the reader's language", async () => {
		const page = await opened(
			"add",
			{},
			{
				builtIns: [...BUILT_INS, "translations"],
				expectErrors: "the places test plugin has no German texts: each fallback is reported",
			},
		);
		// The documents plugin as everyone sees it, titled apart from its kind.
		const documents = () =>
			document.querySelector(`[data-things-recommended] [data-things-make="${DocumentKind.name}"]`)?.textContent ??
			"";
		await waitFor(() => assert.ok(documents().includes("Markdown documents"), "the plugin's own title"));
		assert.equal(page.errors.length, 0, "nothing in English");
		page.setLanguage("de");
		await waitFor(() => {
			const text = documents();
			assert.ok(
				text.includes("Markdown-Dokumente") && !text.includes("Markdown documents"),
				`the plugin's German title: ${text}`,
			);
		});
		assert.deepEqual(
			page.errors.filter(
				(error) =>
					!(
						typeof error === "object" &&
						error !== null &&
						"namespace" in error &&
						error.namespace === "pi.test-places"
					),
			),
			[],
		);
	});

	it("narrowed to one kind, heads its kinds with their one plugin's title, no row naming it", async () => {
		// No Recommended here (no places test plugin): the document is More's only row.
		const page = await opened("add", { of: "documents" }, { builtIns: [], facets: [] });
		const row = await present(`[data-things-things] [data-things-make="${DocumentKind.name}"]`);
		assert.equal(document.querySelector("[data-things-things] h4")?.textContent, "Markdown documents");
		assert.equal(row.textContent?.includes("Markdown documents"), false, row.textContent ?? "");
		assert.deepEqual(infoHeld(page), ["pi.markdown-documents"], "the one plugin's info held, for the heading");
	});

	// Astra, post-landing review of 1c-2: a session folds Configuration, and the folded tools' plugin was held anyway.
	it("holds the plugin info of the rows that name their plugin only: none for a folded Configuration", async () => {
		const { page } = await thingsPage({ builtIns: BUILT_INS }, async ({ team, place }) => ({
			probe: "add",
			w: await place("Chat", team, SessionWorkspace),
		}));
		await present('[data-things-configuration-fold="folded"]');
		await waitFor(() => assert.ok(document.body.textContent?.includes("Markdown documents")));
		await page.loaded();
		assert.equal(document.body.textContent?.includes("MCP servers"), false);
		const plugins = [...new Set(listed("[data-things-make-choices]").map(pluginOf))].sort();
		assert.ok(plugins.includes("pi.markdown-documents"), plugins.join());
		assert.deepEqual(infoHeld(page), plugins, "each listed row's plugin once");
		// Unfolded, the MCP servers are among them: they are offered here.
		await press(page, '[data-things-configuration-fold="folded"]');
		await present(`[data-things-make="${McpServerKind.name}"]`);
		await waitFor(() => assert.ok(infoHeld(page).includes("pi.mcp"), "held once shown"));
	});
});
