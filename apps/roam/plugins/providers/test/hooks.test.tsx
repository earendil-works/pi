// The page's model hooks (`contract.web.ts`) on page stand-ins, on the picker page asked for what the hooks answer
// (`test/plugins/providers-picker`, its `localStorage` key seeded before the page mounts; the browser's
// `hooks.test.ts`, ERNDL-1768): `useSessionModels(workspace, "new")` answers the rows of the model providers a new
// session's agents there get, once complete; two components asking share one hold per provider for the page (the
// frames it sent); `useSessionModels(session, "own")` of a session that lets the person in on nothing answers
// `undefined` (denied).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, deny, ordered } from "@earendil-works/pi-roam/v1";
import { THINKING_LEVELS } from "@earendil-works/pi-roam/v1/harness";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandIn, standInRows } from "@earendil-works/pi-roam/v1/testing/page";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import pickerPage from "../../../test/plugins/providers-picker/web.tsx";
import { ListedProvider, type ModelId, ModelInfo, type ProviderId, SessionModels } from "../contract.ts";
import { ModelProviderModels } from "../own.ts";

const pi = ids.workspace("pi");

/** Pi's one model provider, its two models. */
const FAUX = "faux" as ProviderId;
const COST = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
const MODELS = standInRows("faux-models", ordered(ModelInfo, { key: ["model"], order: ["name", "model"] }), [
	{
		model: "faux-1" as ModelId,
		name: "faux-1",
		reasoning: false,
		thinkingLevels: ["off"],
		contextWindow: 1000,
		cost: COST,
	},
	{
		model: "faux-thinking" as ModelId,
		name: "faux-thinking",
		reasoning: true,
		thinkingLevels: [...THINKING_LEVELS],
		contextWindow: 1000,
		cost: COST,
	},
]);

/** The listed provider: Faux, named so. */
const LISTED = standInRows("listed", ordered(ListedProvider, { key: ["provider"], order: ["at"] }), [
	{ provider: FAUX, name: "Faux", at: 0 },
]);

/** A new session's models at Pi: Faux's; a session the person isn't let in on refuses them. */
const SERVED: StandIn = {
	serve: (host, calls) => {
		MODELS.serve(host);
		LISTED.serve(host);
		host.serve(
			SessionModels,
			(params, _principal, _admitted, self) => ({
				providers: constant([FAUX]),
				listed: LISTED.list(self, "listed").value,
				complete: constant(true),
				definition: (args, ctx) =>
					calls.answer({ contract: SessionModels.name, params, method: "definition", args }, ctx),
				list: (args, ctx) => calls.answer({ contract: SessionModels.name, params, method: "list", args }, ctx),
				typed: (args, ctx) => calls.answer({ contract: SessionModels.name, params, method: "typed", args }, ctx),
			}),
			{
				admit: ({ workspace }) =>
					constant(workspace === pi ? allow({}) : deny("providers: not let in on the session", undefined)),
			},
		);
		host.serve(
			ModelProviderModels,
			(_params, _principal, _admitted, self) => ({
				providerName: constant("Faux"),
				refreshedAt: constant({ kind: "none" as const }),
				defined: constant(""),
				models: MODELS.list(self, "models").value,
			}),
			{ admit: () => constant(allow({})) },
		);
	},
};

/** The page as a frame draws it: the app its address names. */
function Frame() {
	return <PageView current={true} page={usePageView()} />;
}

describe("the model hooks on stand-ins", () => {
	let page: PageStandIns;
	afterEach(() => page.close(context));

	it("answer a workspace's rows once complete, one hold per provider for the page; a denied session's undefined", async () => {
		page = await pageStandIns(
			{
				tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" },
				builtIns: ["things", "mentions", "transcript", "preferences", "providers"],
				facets: [{ name: "providers-picker", facet: pickerPage }],
				address: "/?app=roam-providers-picker.home",
				storage: { "providers-picker.hooks": JSON.stringify({ workspace: pi, session: "no-such-session" }) },
				serve: [SERVED],
			},
			context,
		);
		page.render(<Frame />);
		const ROWS = JSON.stringify([["faux-1", "faux-thinking"]]);
		for (const id of ["one", "two"])
			await waitFor(() =>
				assert.equal(document.querySelector(`[data-rows="${id}"]`)?.textContent, ROWS, `rows ${id}`),
			);
		await waitFor(() => assert.equal(document.querySelector('[data-rows="session"]')?.textContent, "undefined"));
		assert.deepEqual(
			page.frames
				.holds()
				.filter(({ contract }) => contract === ModelProviderModels.name)
				.map(({ params }) => JSON.parse(params).provider),
			[FAUX],
			"one hold per provider for the page",
		);
		assert.deepEqual(page.errors, []);
	});
});
