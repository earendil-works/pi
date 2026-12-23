// The page's model hooks (`contract.web.ts`) on the picker page asked for what the hooks answer
// (`test/plugins/providers-picker`, its `localStorage` key seeded before the page mounts), on the real server's model
// providers: `useSessionModels(workspace, "new")` answers the rows of the model providers a new session's agents there
// get, once complete; two components asking share one hold per provider for the page (the frames it sent);
// `useSessionModels(session, "own")` of a session that lets the person in on nothing answers `undefined` (denied).
// roam-test: plugins src/api/v1/testing/faux-model-provider

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { modelProvider } from "../../../test/component-world.node.ts";
import pickerPage from "../../../test/plugins/providers-picker/web.tsx";
import { worldPage } from "../../../test/world-page.tsx";
import { ModelProviderModels } from "../own.ts";

/** The page as a frame draws it: the app its address names. */
function Frame() {
	return <PageView current={true} page={usePageView()} />;
}

describe("the model hooks", () => {
	it("answer a workspace's rows once complete, one hold per provider for the page; a denied session's undefined", async () => {
		const { page, faux, session } = await worldPage(
			{
				builtIns: ["things", "mentions", "transcript", "preferences", "providers"],
				facets: [{ name: "providers-picker", facet: pickerPage }],
			},
			async ({ pi, team, person, place }) => ({
				faux: await modelProvider(team, person, "Faux"),
				// A session of somebody else's in Pi, where the reader is in nothing.
				session: await place("Not hers", pi, SessionWorkspace),
				address: "/?app=roam-providers-picker.home",
			}),
		);
		localStorage.setItem("providers-picker.hooks", JSON.stringify({ workspace: page.team, session }));
		page.render(<Frame />);
		const ROWS = JSON.stringify([["faux-1", "faux-thinking"]]);
		for (const id of ["one", "two"])
			await waitFor(() =>
				assert.equal(document.querySelector(`[data-rows="${id}"]`)?.textContent, ROWS, `rows ${id}`),
			);
		await page.loaded();
		assert.equal(document.querySelector('[data-rows="session"]')?.textContent, "undefined");
		assert.deepEqual(
			page.frames
				.holds()
				.filter(({ contract }) => contract === ModelProviderModels.name)
				.map(({ params }) => JSON.parse(params).provider),
			[faux],
			"one hold per provider for the page",
		);
	});
});
