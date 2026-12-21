// Home's provider marks (`provider-mark.tsx`) on page stand-ins: the providers plugin's `ProviderMark` for the provider
// thing's kind where it is on the page, else the first letter of the provider's name; how Home sizes a kind's mark
// (Radius's models provider and OpenRouter by their own sizes, any other kind alike).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type KindName } from "@earendil-works/pi-roam/v1";
import { builtInKindOf } from "@earendil-works/pi-roam/v1/providers";
import { RadiusModels } from "@earendil-works/pi-roam/v1/radius";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { componentOf } from "@earendil-works/pi-roam/v1/web";
import { ProviderMark, type ProviderMarkProps } from "@earendil-works/pi-roam/v1/web/providers";
import { waitFor } from "@testing-library/dom";
import { Mark, markShapeOf } from "../provider-mark.tsx";

/** A stand-in for the providers plugin's mark: its kind and name, as data. */
function StandInMark({ kind, name }: ProviderMarkProps) {
	return <span data-stand-in-mark={kind}>{name}</span>;
}

const ANTHROPIC = builtInKindOf("anthropic")!.name;

describe("home's provider marks", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	/** A page with the providers plugin's mark (`withToken`) or without it. */
	async function open(withToken: boolean): Promise<PageStandIns> {
		page = await pageStandIns(
			{
				tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Pi" },
				as: { person: ids.person("anna"), name: "Anna", owner: true },
				components: withToken ? [componentOf(ProviderMark, StandInMark)] : [],
			},
			context,
		);
		return page;
	}

	it("draws the providers plugin's mark for the kind", async () => {
		const shown = await open(true);
		shown.render(<Mark kind={ANTHROPIC} name="Anthropic" />);
		await waitFor(() =>
			assert.equal(document.querySelector(`[data-stand-in-mark="${ANTHROPIC}"]`)?.textContent, "Anthropic"),
		);
	});

	it("draws the name's first letter while the providers plugin's mark is absent", async () => {
		const shown = await open(false);
		shown.render(<Mark kind={builtInKindOf("deepseek")!.name} name="deepSeek" />);
		await waitFor(() => assert.equal(shown.screen.getByText("D").getAttribute("aria-hidden"), "true"));
	});

	it("sizes Radius's and OpenRouter's marks by their own, any other kind's alike", () => {
		assert.equal(markShapeOf(RadiusModels.name), "radius");
		assert.equal(markShapeOf(builtInKindOf("openrouter")!.name), "openrouter");
		assert.equal(markShapeOf(ANTHROPIC), "logo");
		assert.equal(markShapeOf("acme.endpoint" as KindName), "logo");
	});
});
