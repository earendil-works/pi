// The add sheet's steps (`add-thing.tsx`) on page stand-ins (`things-stand-ins.tsx`: the things probe's `add` and
// `add-start`), in Team, a place: Recommended (document, session, place, as the places test plugin names them), then
// Places and Things apart, each kind once; one search over both, kept across the steps; a session picked goes to where
// it is made (the coding app's start screen, `MakeElsewhere`), no make step, the sheet closed; a kind's make step's All
// kinds goes back to the list; Back closes the sheet whatever step it shows. A make form whose kind leaves `makes`
// meanwhile keeps its form and shows the make's refusal. Each kind's row names its plugin by its manifest's title
// (`PluginInfo`, held once per plugin the list shows, none for a folded Configuration's), in German through the
// plugins' texts; a sheet narrowed to one kind whose kinds come from one plugin lists them under that plugin's title, not
// Things, each row ending with a chevron instead of the plugin.
// In a browser (`add-thing.test.ts`): what the World lets each page person make, the make itself on the
// real store, an interface's one row (no interface owner on stand-ins), the fold in a session, focus and history across
// documents (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, invalid, type Makes } from "@earendil-works/p4/v1";
import { Project } from "@earendil-works/p4/v1/coding";
import { DocumentKind } from "@earendil-works/p4/v1/markdown-documents";
import { SessionDefaultsKind, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { ids } from "@earendil-works/p4/v1/testing";
import type { PageStandIns, StandIn, StandInPlace } from "@earendil-works/p4/v1/testing/page";
import { CodingToolsKind } from "@earendil-works/p4/v1/tools";
import { Components, componentOf, SheetFrame } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { PLACES_PAGE } from "../../../test/places-page.ts";
import { infoOf, pluginInfoStandIn } from "../../../test/plugin-info-stand-in.ts";
import { PI, PLACE, TEAM, thingsProbe } from "./things-stand-ins.tsx";

/** What Team offers to make: documents, sessions, places, projects and session defaults. */
const MAKES: Makes = [DocumentKind.name, SessionWorkspace.name, PLACE, Project.name, SessionDefaultsKind.name];

/** Pi > Team, where Anna is an Editor making `MAKES`. */
const TREE: StandInPlace = {
	workspace: PI,
	kind: ids.kind("pi.things.pi"),
	name: "Root",
	children: [{ workspace: TEAM, kind: PLACE, name: "Team", ticks: ["move", "rename", "hide"], makes: MAKES }],
};

let page: PageStandIns | undefined;

afterEach(async () => {
	const opened = page;
	page = undefined;
	if (opened === undefined) return;
	try {
		assert.deepEqual(opened.errors, []);
	} finally {
		await opened.close(context);
	}
});

/**
 * The probe `probe` with `params` at Team; a make refused, as the things layer refuses one `makes` no longer offers;
 * `beside` the stand-ins and built-ins a case adds.
 */
async function opened(
	probe: string,
	params: Readonly<Record<string, string>> = {},
	beside: { readonly serve?: readonly StandIn[]; readonly builtIns?: readonly string[] } = {},
): Promise<PageStandIns> {
	page = await thingsProbe(probe, params, {
		tree: TREE,
		kinds: [DocumentKind, SessionDefaultsKind],
		workspaceKinds: [SessionWorkspace, Project],
		// A place's title, make form and Recommended (the places test plugin's); a session made where the coding app
		// starts one (its `MakeElsewhere`); the session defaults' title and form; the registries they contribute to.
		facets: [PLACES_PAGE],
		builtIns: ["coding", "sessions", "transcript", "mentions", "preferences", ...(beside.builtIns ?? [])],
		...(beside.serve === undefined ? {} : { serve: beside.serve }),
		answers: ({ method }) =>
			method === "makeThing" || method === "makeWorkspace"
				? Promise.reject(invalid("args", "test: not offered here"))
				: undefined,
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

/** The kinds `part` lists, in order. */
const listed = (part: string) =>
	[...document.querySelectorAll<HTMLElement>(`${part} [data-things-make]`)].map((row) => row.dataset.thingsMake);

/** Types `text` into the sheet's search, as it is. */
async function search(text: string): Promise<void> {
	const field = await present("[data-things-add-query]");
	await page!.user.clear(field);
	await page!.user.type(field, text);
}

describe("the add sheet's steps on stand-ins", () => {
	it("lists Recommended, then Places and Things apart; one search over both, kept; All kinds goes back; Back closes it", async () => {
		await opened("add");
		await present("[data-things-recommended] [data-things-make]");
		assert.deepEqual(listed("[data-things-recommended]"), [DocumentKind.name, SessionWorkspace.name, PLACE]);
		// Places and Things: what else the Editor may make here, each kind once (what Recommended shows, they leave
		// out).
		const places = listed("[data-things-places]");
		assert.ok(places.includes(Project.name) && !places.includes(PLACE), places.join());
		assert.ok(!listed("[data-things-things]").includes(DocumentKind.name), "documents once, in Recommended");
		await search("ses");
		await waitFor(() => assert.deepEqual(listed("[data-things-recommended]"), [SessionWorkspace.name]));
		assert.deepEqual(listed("[data-things-places]"), [], "no place kind matches");
		await search("place");
		await waitFor(() => assert.equal(listed("[data-things-recommended]")[0], PLACE));
		await press(`[data-things-recommended] [data-things-make="${PLACE}"]`);
		await present(`[data-things-make-step="${PLACE}"]`);
		assert.equal(document.querySelector("[data-things-make-back]")?.getAttribute("aria-label"), "Back to All kinds");
		await press("[data-things-make-back]");
		await present("[data-things-make-choices]");
		// The search kept across the steps.
		assert.equal(document.querySelector<HTMLInputElement>("[data-things-add-query]")?.value, "place");
		// Back closes the sheet whatever step it shows.
		await press(`[data-things-recommended] [data-things-make="${PLACE}"]`);
		await present(`[data-things-make-step="${PLACE}"]`);
		page!.back();
		await waitFor(() => assert.ok(document.querySelector("[data-sheet-frame]") === null, "closed"));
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
		page = await thingsProbe(
			"add",
			{},
			{
				tree: TREE,
				workspaceKinds: [SessionWorkspace, Project],
				kinds: [DocumentKind, SessionDefaultsKind],
				facets: [PLACES_PAGE, { name: "test-frame", facet: frame }],
			},
		);
		await press(`[data-test-frame] [data-things-make="${PLACE}"]`);
		await present("[data-things-make-step]");
		const back = document.querySelector<HTMLElement>("[data-test-frame] [data-things-make-back]");
		assert.ok(back, "a replacement frame keeps the step's Back control");
		await page.user.click(back);
		await present("[data-things-make-choices]");
	});

	it("goes, for a session, to where the coding app makes one: no make step, the sheet closed", async () => {
		await opened("add");
		await press(`[data-things-recommended] [data-things-make="${SessionWorkspace.name}"]`);
		await waitFor(() => assert.ok(page!.history.url.includes("/~new/"), "the start screen"));
		await waitFor(() => assert.ok(document.querySelector("[data-sheet-frame]") === null, "closed"));
		assert.ok(document.querySelector("[data-things-make-step]") === null, "no make step");
	});

	it("keeps its form and shows the refusal when its kind leaves makes meanwhile (the last override kind made elsewhere)", async () => {
		await opened("add-start", { start: SessionDefaultsKind.name });
		await present("[data-things-add-thing] [data-things-make-go]:not([disabled])");
		// Another page makes Team's Defaults first: Defaults leaves `makes`.
		page!.behavior.setMakes(
			TEAM,
			MAKES.filter((kind) => kind !== SessionDefaultsKind.name),
		);
		await press("[data-things-add-thing] [data-things-make-go]:not([disabled])");
		await present(`[data-things-make-step="${SessionDefaultsKind.name}"] [data-error-line]`);
	});

	it("names each kind's plugin by its manifest's title, in the reader's language", async () => {
		// The documents plugin as everyone sees it, titled apart from its kind; its German title is translations-de's.
		const info = infoOf("pi.markdown-documents", "Writing");
		await opened("add", {}, { serve: [pluginInfoStandIn([info])], builtIns: ["translations-de"] });
		const documents = () =>
			document.querySelector(`[data-things-recommended] [data-things-make="${DocumentKind.name}"]`);
		await waitFor(() => assert.ok(documents()?.textContent?.includes("Writing"), "the plugin's own title"));
		page!.behavior.setLanguage("de");
		await waitFor(() => {
			const text = documents()?.textContent ?? "";
			assert.ok(
				text.includes("Markdown-Dokumente") && !text.includes("Writing"),
				`the plugin's German title: ${text}`,
			);
		});
		// The places test plugin has no German texts: its fallbacks are the only errors; closed here, not checked
		// after.
		const german = page!;
		page = undefined;
		try {
			assert.deepEqual(
				german.errors.filter(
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
		} finally {
			await german.close(context);
		}
	});

	it("narrowed to one kind, heads its kinds with their one plugin's title, each row ending with a chevron", async () => {
		// No Recommended here (no places test plugin): the document is More's only row.
		page = await thingsProbe(
			"add",
			{ of: "documents" },
			{
				tree: TREE,
				kinds: [DocumentKind, SessionDefaultsKind],
				serve: [pluginInfoStandIn([infoOf("pi.markdown-documents", "Writing")])],
			},
		);
		const row = await present(`[data-things-things] [data-things-make="${DocumentKind.name}"]`);
		assert.equal(document.querySelector("[data-things-things] h4")?.textContent, "Writing");
		assert.equal(row.textContent?.includes("Writing"), false, row.textContent ?? "");
		assert.equal(row.querySelectorAll("svg").length, 2, "its icon, then a chevron at its end");
		assert.deepEqual(
			page.frames
				.holds()
				.filter(({ contract }) => contract === "pi.things.plugin-info")
				.map(({ params }) => params),
			['{"name":"pi.markdown-documents"}'],
			"the one plugin's info held, for the heading",
		);
	});

	// Astra, post-landing review of 1c-2: a session folds Configuration, and the folded tools' plugin was held anyway.
	it("holds the plugin info of the rows that name their plugin only: none for a folded Configuration", async () => {
		page = await thingsProbe(
			"add",
			{},
			{
				tree: {
					workspace: PI,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					children: [
						{
							workspace: TEAM,
							kind: SessionWorkspace.name,
							name: "Team",
							ticks: ["move", "rename", "hide"],
							makes: [DocumentKind.name, CodingToolsKind.name],
						},
					],
				},
				kinds: [DocumentKind, CodingToolsKind],
				workspaceKinds: [SessionWorkspace],
				builtIns: ["coding", "sessions", "transcript", "mentions", "preferences", "tools"],
				serve: [pluginInfoStandIn([infoOf("pi.markdown-documents", "Writing"), infoOf("pi.tools", "Tooling")])],
			},
		);
		await waitFor(() => assert.ok(document.querySelector('[data-things-configuration-fold="folded"]') !== null));
		await waitFor(() => assert.ok(document.body.textContent?.includes("Writing")));
		assert.equal(document.body.textContent?.includes("Tooling"), false);
		const held = page.frames
			.holds()
			.filter(({ contract }) => contract === "pi.things.plugin-info")
			.map(({ params }) => params);
		assert.deepEqual(held, ['{"name":"pi.markdown-documents"}']);
	});
});
