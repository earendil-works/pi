// What a Settings face shows by its kind and its host (`thing-settings.tsx`, `workspace-settings.tsx`,
// `settings-up.tsx`; target §18 `Settings`, §20 "A place's Settings") in a page (`things-page.tsx`: the things probe),
// for an owner (every tick): a document (a view of its own) shows Share, Move and Delete but no Opens
// with (one view); a card (two views) offers Opens with; a tag (configuration) shows no Share; a host offering only
// Opens with and Inherit things leaves out a thing's Move and Delete (its Manage Rename alone), and a place's Move,
// Archive and Delete; Inherit things follows the list; the way up: a thing's face to its place's Settings, a place's to
// its parent's ("Global Settings"), none at Pi. The whole app's page (`settings-kind-face.test.ts`): Inherit things off
// and on again over the rows from above (ERNDL-1768).
// roam-test: plugins test/plugins/chrome-kinds test/plugins/test-app

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { waitFor } from "@testing-library/dom";
import { CardKind, TagKind } from "../../../test/plugins/chrome-kinds/contract.ts";
import chromeKinds from "../../../test/plugins/chrome-kinds/web.tsx";
import testApp from "../../../test/plugins/test-app/web.tsx";
import { FACE } from "./share-selectors.ts";
import { absent, present, type Shown, thingsPage } from "./things-page.tsx";

/** The first probe `shown` of the case's things: Team's document, card and tag; or Pi's one document. */
const opened = (of: "team" | "pi", shown: (things: Readonly<Record<string, string>>) => Shown) =>
	thingsPage(
		{
			as: "owner",
			// The document's page facet, with the registries it contributes to.
			builtIns: ["markdown-documents", "mentions", "transcript", "preferences"],
			facets: [
				{ name: "chrome-kinds", facet: chromeKinds },
				// A registered app, which a place's Opens with offers.
				{ name: "test-app", facet: testApp },
			],
		},
		async ({ pi, thing }) => {
			const things: Record<string, string> =
				of === "pi"
					? { piPlan: await thing(DocumentKind, "Pi plan", pi) }
					: {
							plan: await thing(DocumentKind, "Plan"),
							card: await thing(CardKind, "Card"),
							tag: await thing(TagKind, "Tag"),
						};
			return { ...shown(things), things };
		},
	);

/** Waits until the thing's face of the one named `name` shows, whole. */
async function face(name: string): Promise<void> {
	await waitFor(() =>
		assert.equal(
			document.querySelector("[data-things-thing-settings]:not([data-drawing]) [data-things-name]")?.textContent,
			name,
		),
	);
}

describe("a Settings face by its kind and its host", () => {
	it("shows Share where the kind has a view, Opens with with two, Move and Delete unless the host leaves them out", async () => {
		const { go, things } = await opened("team", ({ plan }) => ({
			probe: "settings-thing",
			params: { t: plan! },
		}));
		await face("Plan");
		for (const shown of ["[data-things-delete]", "[data-things-share]", "[data-things-move-open]"])
			assert.ok(!absent(shown), shown);
		assert.ok(absent("[data-things-opens-with]"), "one view: nothing to choose");
		await go({ probe: "settings-thing", params: { t: things.card! } });
		await face("Card");
		await present("[data-things-manage] [data-things-opens-with]");
		await go({ probe: "settings-thing", params: { t: things.tag! } });
		await face("Tag");
		assert.ok(!absent("[data-things-delete]"), "its Delete");
		assert.ok(absent("[data-things-share]"), "configuration: shared through its place");
		// Hosted by an app with its own Move and Delete: Manage holds Rename alone for a document (one view).
		await go({ probe: "settings-thing-hosted", params: { t: things.plan! } });
		await face("Plan");
		assert.ok(!absent("[data-things-share]"), "its Share");
		assert.ok(!absent("[data-things-manage] [data-things-rename-start]"), "its Rename");
		for (const gone of ["[data-things-opens-with]", "[data-things-move-open]", "[data-things-delete]"])
			assert.ok(absent(gone), `[data-things-manage] holds no ${gone}`);
	});

	it("a place's face hosted: Inherit things after New here, no Move, Archive or Delete", async () => {
		const { page, go, things } = await opened("pi", () => ({ probe: "settings-hosted" }));
		const row = `[data-things-row="${things.piPlan}"]`;
		const toggle = "[data-things-shows-things]";
		await present(`${FACE} [data-things-list] ${row} [data-things-from="${page.pi}"]`);
		await present(`${FACE} [data-things-inherit] ${toggle}`);
		assert.match(
			document.querySelector(FACE)?.textContent ?? "",
			/Things.*Pi plan.*Inherit things/,
			"after the list",
		);
		assert.equal(document.querySelector("[data-things-inherit]")?.textContent, "Inherit things", "Inherit things");
		await present(`${FACE} [data-things-manage] [data-things-opens-with]`);
		for (const gone of ["[data-things-move-open]", "[data-things-archive]", "[data-things-delete-place]"])
			assert.ok(absent(gone), `no ${gone}`);
		// Switched off: Team shows nothing from Global, and the switch says so.
		await page.user.click(await present(toggle));
		await waitFor(() =>
			assert.match(
				document.querySelector("[data-things-inherit]")?.textContent ?? "",
				/Off: nothing from Global/,
				"says it is off",
			),
		);
		assert.deepEqual(
			page.calls.log.map(({ method, params, args }) => ({ method, params, args })),
			[{ method: "setShowsThings", params: { workspace: page.team }, args: [{ shown: false }] }],
			"Team's things from above switched off",
		);
		// Every Manage row for a host that names none.
		await go({ probe: "settings" });
		await present(`${FACE} [data-things-delete-place]`);
	});

	it("goes up: a thing's face to its place's Settings, a place's to its parent's, none at Pi", async () => {
		const { page, go } = await opened("team", ({ plan }) => ({ probe: "settings-thing", params: { t: plan! } }));
		const up = await present(`[data-things-settings-up="${page.team}"]`);
		assert.equal(up.textContent, "Team Settings", "to Team's Settings");
		assert.equal(
			up.getAttribute("href"),
			`/at/w/${page.team}/settings`,
			"a link to Team's Settings by its arrival address",
		);
		await go({ probe: "settings" });
		const top = await present(`[data-things-settings-up="${page.pi}"]`);
		assert.equal(top.textContent, "Global Settings", "the root is Global");
		await go({ probe: "settings", w: page.pi });
		await present(`${FACE} [data-things-top-fixed]`);
		assert.ok(absent("[data-things-settings-up]"), "nothing above Pi");
	});
});
