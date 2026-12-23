// The Models act's rows (`models-act.tsx`) in a page: the Session defaults row names their model and the thinking level it
// runs at, which may not be the one saved, and writes nothing.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { idOf, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { builtInKindOf, type ModelId, type ModelInfo } from "@earendil-works/pi-roam/v1/providers";
import { SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import { SettingsIcon } from "@earendil-works/pi-roam/v1/web";
import { useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { waitFor } from "@testing-library/dom";
import { apiKeyProvider } from "../../../test/api-key-provider.node.ts";
import { ownerCalls } from "../../../test/owner-calls.node.ts";
import { worldPage } from "../../../test/world-page.tsx";
import type { GlobalThing } from "../contract.web.ts";
import { ModelsRows } from "../models-act.tsx";

/** DeepSeek V4.1 Flash on OpenCode Go (#13464): it has no medium. */
const FLASH = "deepseek-v4.1-flash" as ModelId;

/** The Session defaults thing `thing` as Home lists it. */
const shown = (thing: ThingId): GlobalThing => ({
	thing,
	kind: SessionDefaultsKind.name,
	name: "Session defaults",
	Icon: SettingsIcon,
	effect: { kind: "on" },
	badge: "none",
	defaults: true,
});

/** The model as the page has it, once it has. */
let flash: ModelInfo | undefined;
function Flash({ pi }: { readonly pi: WorkspaceId }) {
	const offered = useSessionModels(pi, "new");
	if (offered.kind === "ready")
		flash = offered.rows.flatMap(({ models }) => models).find(({ model }) => model === FLASH);
	return null;
}

describe("the Models act's Session defaults row", () => {
	it("names the level the model runs at, writing nothing", async () => {
		const { page, defaults } = await worldPage({ as: "owner", builtIns: ["things"] }, async ({ pi, things }) => {
			const provider = await apiKeyProvider(pi, builtInKindOf("opencode-go")!.name, "OpenCode");
			const defaults = (await things.placesIn(pi))
				.map((place) => idOf(SessionDefaultsKind, place))
				.find((id) => id !== undefined)!;
			await ownerCalls(SessionDefaultsKind.name, { workspace: pi, thing: defaults }, "setFields", {
				model: { provider, model: FLASH, thinking: "medium" },
			});
			return { defaults };
		});
		page.render(
			<>
				<Flash pi={page.pi} />
				<ModelsRows defaults={shown(defaults)} onDefaults={() => {}} pi={page.pi} providers={[]} />
			</>,
		);
		// The model's id and saved level show until the models load.
		await waitFor(() => assert.ok(flash !== undefined, "the models loaded"));
		assert.deepEqual(flash!.thinkingLevels, ["low", "high", "max"], "no medium");
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-home-defaults-row] [id]")?.textContent,
				`${flash!.name} ·\u00a0high`,
			),
		);
		assert.deepEqual(
			page.calls.log.filter(({ method }) => method === "setFields"),
			[],
		);
	});
});
