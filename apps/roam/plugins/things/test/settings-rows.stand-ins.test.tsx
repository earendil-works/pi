// A workspace's Settings face's rows (`workspace-settings.tsx`, target §20, the one rule for every row) on page
// stand-ins (`things-stand-ins.tsx`: the things probe), at a phone's width: of an override kind only the nearest one
// shows, the one from above with its source until one living here overrides it, live. A kind's things past one as one
// row folding open in place: `workspace-settings.stand-ins.test.tsx`. In a browser (`settings-rows.test.ts`): the rows'
// sheets on the real store, and the desktop's run of the override (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { AgentsFilesKind } from "@earendil-works/pi-roam/v1/prompt";
import { ids, PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns, StandInThing } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { FACE } from "./share-page.ts";
import { PI, PLACE, TEAM, thingsProbe } from "./things-stand-ins.tsx";

const project = ids.workspace("project");
const teamFiles = ids.thing("team-files", AgentsFilesKind);
const localFiles = ids.thing("local-files", AgentsFilesKind);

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

describe("a workspace's Settings rows on stand-ins (phone)", () => {
	it("identifies the source of each disabled item with the same name before enabling it", async () => {
		const draft = (id: string): StandInThing => ({
			thing: ids.thing(id, DocumentKind),
			kind: DocumentKind.name,
			name: "Draft",
			ticks: ["read"],
			hidden: true,
		});
		const globalDraft = draft("global-draft");
		const teamDraft = draft("team-draft");
		page = await thingsProbe(
			"settings",
			{},
			{
				w: project,
				tree: {
					workspace: PI,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					things: [globalDraft],
					children: [
						{
							workspace: TEAM,
							kind: PLACE,
							name: "Team",
							things: [teamDraft],
							children: [{ workspace: project, kind: PLACE, name: "Project", ticks: ["hide"] }],
						},
					],
				},
				kinds: [DocumentKind],
				answers: () => null,
				viewport: PHONE,
			},
		);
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
				page!.log.calls.filter(({ method }) => method === "hideThing").map(({ args }) => args),
				[{ thing: teamDraft.thing, shown: true }],
			),
		);
	});

	it("only the nearest override shows, with its source until overridden locally (phone)", async () => {
		const files = (thing: typeof teamFiles, name: string): StandInThing => ({
			thing,
			kind: AgentsFilesKind.name,
			name,
			ticks: ["read"],
		});
		page = await thingsProbe(
			"settings",
			{},
			{
				w: project,
				tree: {
					workspace: PI,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					children: [
						{
							workspace: TEAM,
							kind: PLACE,
							name: "Team",
							things: [files(teamFiles, "Team files")],
							children: [{ workspace: project, kind: PLACE, name: "Project" }],
						},
					],
				},
				kinds: [AgentsFilesKind],
				viewport: PHONE,
			},
		);
		const inherited = `${FACE} [data-things-row="${teamFiles}"]`;
		await waitFor(() =>
			assert.equal(document.querySelector(inherited)?.textContent, "Team files (from Team)", "Team's, from Team"),
		);
		page.behavior.setThings(project, [files(localFiles, "Local files")]);
		const row = `${FACE} [data-things-row="${localFiles}"]`;
		await waitFor(() => assert.equal(document.querySelector(row)?.textContent, "Local files", "the local one"));
		assert.ok(document.querySelector(inherited) === null, "the one from above no longer shows");
	});
});
