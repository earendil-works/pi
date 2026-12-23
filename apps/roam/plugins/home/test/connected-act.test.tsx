// Home's Connected act (`connected-act.tsx`) in a page: Global's providers in the order they came, a provider added since
// under the ones before it, whatever order Pi's list gives.
// roam-test: plugins src/api/v1/testing/faux-model-provider

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { modelProvider } from "../../../test/component-world.node.ts";
import { ConnectedAct } from "../connected-act.tsx";
import { useGlobalThings } from "../global-things.ts";

/** The act over Pi's providers, their list's own order beside it. */
function Connected({ pi }: { readonly pi: WorkspaceId }) {
	const things = useGlobalThings(pi);
	if (things.kind !== "ready") return null;
	const listed = things.providers.map(({ thing }) => thing);
	return (
		<>
			<output data-listed={listed.join(" ")} />
			<ConnectedAct onContinue={() => {}} pi={pi} providers={things.providers} />
		</>
	);
}

const listed = () => document.querySelector<HTMLElement>("[data-listed]")?.dataset.listed?.split(" ");

const shown = () =>
	[...document.querySelectorAll("[data-home-connected] [data-home-provider]")].map((row) =>
		row.getAttribute("data-home-provider"),
	);

describe("Home's Connected act", () => {
	it("lists a provider added since under the one connected first", async () => {
		const page = await componentPage({ builtIns: ["things"], as: "owner" });
		// Older than Radius and in Team: moved into Pi later, it comes since, and Pi's list, by age, puts it first.
		const anthropic = await modelProvider(page.team, page.person, "Anthropic");
		const radius = await modelProvider(page.pi, page.person, "Radius");
		page.render(<Connected pi={page.pi} />);
		await waitFor(() => assert.deepEqual(shown(), [radius]));
		await page.things.move({ thing: anthropic as ThingId, from: page.team, workspace: page.pi });
		await waitFor(() => assert.equal(shown().length, 2));
		assert.deepEqual(listed(), [anthropic, radius]);
		assert.deepEqual(shown(), [radius, anthropic]);
	});
});
