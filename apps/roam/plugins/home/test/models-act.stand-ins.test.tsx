// The Models act's rows (`models-act.tsx`) on page stand-ins: the Session defaults row names their model and the
// thinking level it runs at, which may not be the one saved, and writes nothing.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ModelProvider, type ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { FIRST_DEFAULTS, SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn } from "@earendil-works/pi-roam/v1/testing/page";
import { SettingsIcon } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { sessionModelsStandIn } from "../../../test/session-models-stand-in.ts";
import type { GlobalThing } from "../contract.web.ts";
import { ModelsRows } from "../models-act.tsx";

const PI = ids.workspace("pi");
const DEFAULTS = ids.thing("defaults", SessionDefaultsKind);
const provider = ids.thing("opencode", ModelProvider);

/** DeepSeek V4.1 Flash's levels on OpenCode Go (#13464): no medium. */
const ROWS: readonly ProviderRows[] = [
	{
		provider,
		name: "OpenCode",
		providerName: "OpenCode",
		models: [
			{
				model: ids.model("flash"),
				name: "DeepSeek Flash",
				reasoning: true,
				thinkingLevels: ["low", "high", "max"],
				contextWindow: 1000,
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
			},
		],
	},
];

const SHOWN: GlobalThing = {
	thing: DEFAULTS,
	kind: SessionDefaultsKind.name,
	name: "Session defaults",
	Icon: SettingsIcon,
	effect: { kind: "on" },
	badge: "none",
	defaults: true,
};

describe("the Models act's Session defaults row", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("names the level the model runs at, writing nothing", async () => {
		page = await pageStandIns(
			{
				tree: {
					workspace: PI,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					things: [{ thing: DEFAULTS, kind: SessionDefaultsKind.name, name: "Defaults", ticks: ["read", "edit"] }],
				},
				builtIns: ["things"],
				serve: [
					sessionModelsStandIn(ROWS),
					standIn(SessionDefaultsKind, ({ answer }) => ({
						defaults: () =>
							constant({
								...FIRST_DEFAULTS,
								model: { provider, model: ids.model("flash"), thinking: "medium" as const },
							}),
						setFields: (args, ctx) => answer("setFields", args, ctx),
					})),
				],
			},
			context,
		);
		page.render(<ModelsRows defaults={SHOWN} onDefaults={() => {}} pi={PI} providers={[]} />);
		// The model's id and saved level show until the models load.
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-home-defaults-row] [id]")?.textContent,
				"DeepSeek Flash ·\u00a0high",
			),
		);
		assert.deepEqual(
			page.log.calls.filter(({ method }) => method === "setFields"),
			[],
		);
		assert.deepEqual(page.errors, []);
	});
});
