// Home's Connected act (`connected-act.tsx`) on page stand-ins: its providers in the order they came, a provider added
// since under the ones before it, whatever order Pi's list gives.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type KindName } from "@earendil-works/pi-roam/v1";
import { builtInKindOf } from "@earendil-works/pi-roam/v1/providers";
import { RadiusModels } from "@earendil-works/pi-roam/v1/radius";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { sessionModelsStandIn } from "../../../test/session-models-stand-in.ts";
import { ConnectedAct } from "../connected-act.tsx";
import type { GlobalThing } from "../global-things.ts";

const pi = ids.workspace("pi");

/** A provider as Home lists it. */
function provider(name: string, kind: KindName): GlobalThing {
	return {
		thing: ids.thing(name),
		kind,
		name,
		Icon: () => null,
		effect: { kind: "on" },
		badge: "none",
		defaults: false,
	};
}

const radius = provider("Radius", RadiusModels.name);
const anthropic = provider("Anthropic", builtInKindOf("anthropic")!.name);

const shown = () =>
	[...document.querySelectorAll("[data-home-connected] [data-home-provider]")].map((row) =>
		row.getAttribute("data-home-provider"),
	);

describe("Home's Connected act", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("lists a provider added since under the one connected first", async () => {
		page = await pageStandIns(
			{
				builtIns: ["things"],
				as: { person: ids.person("anna"), name: "Anna", owner: true },
				tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Pi", things: [] },
				// No models listed: the rows' counts don't matter here.
				serve: [sessionModelsStandIn([])],
			},
			context,
		);
		page.render(<ConnectedAct onContinue={() => {}} pi={pi} providers={[radius]} />);
		await waitFor(() => assert.deepEqual(shown(), [radius.thing]));
		// Pi's list puts the new one first.
		page.render(<ConnectedAct onContinue={() => {}} pi={pi} providers={[anthropic, radius]} />);
		await waitFor(() => assert.deepEqual(shown(), [radius.thing, anthropic.thing]));
	});
});
