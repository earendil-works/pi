// A workspace's Settings face's rows (`workspace-settings.tsx`, target §20, the one rule for every row) in a page (`things-page.tsx`: the things probe), at a phone's width: of an override kind only the nearest one
// shows, the one from above with its source until one living here overrides it, live. A kind's things past one as one
// row folding open in place: `workspace-settings.component.test.tsx`. In a browser (`settings-rows.test.ts`): the rows'
// sheets on the real store, and the desktop's run of the override (ERNDL-1768).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { AgentsFilesKind } from "@earendil-works/pi-roam/v1/prompt";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import { waitFor } from "@testing-library/dom";
import { FACE } from "./share-selectors.ts";
import { BY, thingsPage } from "./things-page.tsx";

describe("a workspace's Settings rows (phone)", () => {
	it("identifies the source of each disabled item with the same name before enabling it", async () => {
		const { page, teamDraft } = await thingsPage({ viewport: PHONE }, async ({ pi, team, things, thing, place }) => {
			const w = await place("Project");
			const draft = async (workspace: WorkspaceId) => {
				const made = await thing(DocumentKind, "Draft", workspace);
				await things.setSwitch({ workspace: w, item: { kind: "thing", thing: made }, shown: false });
				return made;
			};
			await draft(pi);
			return { probe: "settings", w, teamDraft: await draft(team) };
		});
		const open = await waitFor(() => {
			const button = document.querySelector('[data-things-hidden-here="2"] [data-things-hidden-open]');
			assert.ok(button);
			return button;
		});
		await page.user.click(open);
		await waitFor(() => assert.ok(document.querySelector("[data-things-show]")));
		const team = page.screen.getByRole("button", { name: "Enable: Draft (from Team)" });
		const global = page.screen.getByRole("button", { name: "Enable: Draft (from Global)" });
		assert.match(team.closest("li")!.textContent, /from Team/);
		assert.match(global.closest("li")!.textContent, /from Global/);
		await page.user.click(team);
		await waitFor(() =>
			assert.deepEqual(
				page.calls.log.filter(({ method }) => method === "hideThing").map(({ args }) => args),
				[[{ thing: teamDraft, shown: true }]],
			),
		);
	});

	it("only the nearest override shows, with its source until overridden locally (phone)", async () => {
		const { page, w, teamFiles } = await thingsPage({ viewport: PHONE }, async ({ thing, place }) => ({
			probe: "settings",
			w: await place("Project"),
			teamFiles: await thing(AgentsFilesKind, "Team files"),
		}));
		const inherited = `${FACE} [data-things-row="${teamFiles}"]`;
		await waitFor(() =>
			assert.equal(document.querySelector(inherited)?.textContent, "Team files (from Team)", "Team's, from Team"),
		);
		const { name: kind } = AgentsFilesKind;
		const localFiles = await page.things.make({ kind, workspace: w, name: "Local files", input: {}, by: BY });
		const row = `${FACE} [data-things-row="${localFiles}"]`;
		await waitFor(() => assert.equal(document.querySelector(row)?.textContent, "Local files", "the local one"));
		assert.ok(document.querySelector(inherited) === null, "the one from above no longer shows");
	});
});
