// Home's provider marks (`provider-mark.tsx`) on page stand-ins: the providers plugin's `ProviderMark` where it is on
// the page, else the first letter of the provider's name; a provider thing's kind names its type (a built-in kind's,
// Radius's models provider as Radius, any other kind its own name).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type KindName } from "@earendil-works/p4/v1";
import { builtInKindOf } from "@earendil-works/p4/v1/providers";
import { RadiusModels } from "@earendil-works/p4/v1/radius";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { componentOf } from "@earendil-works/p4/v1/web";
import { ProviderMark, type ProviderMarkProps } from "@earendil-works/p4/v1/web/providers";
import { waitFor } from "@testing-library/dom";
import { Mark, markTypeOf } from "../provider-mark.tsx";

/** A stand-in for the providers plugin's mark: its type and name, as data. */
function StandInMark({ providerType, name }: ProviderMarkProps) {
	return <span data-stand-in-mark={providerType}>{name}</span>;
}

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

	it("draws the providers plugin's mark for the type", async () => {
		const shown = await open(true);
		shown.render(<Mark name="Anthropic" providerType="anthropic" />);
		await waitFor(() =>
			assert.equal(document.querySelector('[data-stand-in-mark="anthropic"]')?.textContent, "Anthropic"),
		);
	});

	it("draws the name's first letter while the providers plugin's mark is absent", async () => {
		const shown = await open(false);
		shown.render(<Mark name="deepSeek" providerType="deepseek" />);
		await waitFor(() => assert.equal(shown.screen.getByText("D").getAttribute("aria-hidden"), "true"));
	});

	it("names a provider thing's type by its kind", () => {
		assert.equal(markTypeOf(builtInKindOf("openai-codex")!.name), "openai-codex");
		assert.equal(markTypeOf(RadiusModels.name), "radius");
		assert.equal(markTypeOf("acme.endpoint" as KindName), "acme.endpoint");
	});
});
