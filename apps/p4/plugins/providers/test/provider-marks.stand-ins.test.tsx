// The providers' marks (`provider-marks.tsx`, the `ProviderMark` token) on page stand-ins, drawn through the token as
// other plugins draw it: a type with a logo draws it (hidden, its name beside it; read out under the built-in type's
// name when labelled), every type of the approved set has one, Radius draws its four-colour symbol, and a type with no
// logo draws the first letter of its name. A built-in kind's icon is its mark, the brain icon for a type with no logo.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { componentOf, NeurologyIcon, useComponent } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { ProviderMark, type ProviderMarkProps } from "../contract.web.ts";
import { ProviderMarkView, providerIcon } from "../provider-marks.tsx";

/** The provider types the person approved logos for (the token's set, with the second round's five). */
const WITH_LOGOS = [
	"anthropic",
	"openai",
	"openai-codex",
	"google",
	"google-vertex",
	"github-copilot",
	"openrouter",
	"xai",
	"deepseek",
	"mistral",
	"moonshotai",
	"moonshotai-cn",
	"zai",
	"zai-coding-cn",
	"minimax",
	"minimax-cn",
	"azure",
	"cloudflare-ai-gateway",
	"cloudflare-workers-ai",
	"meta",
	"vercel-ai-gateway",
	"radius",
];

/** The marks of `marks`, each drawn through the token, as another plugin draws one. */
function Marks({ marks }: { readonly marks: readonly ProviderMarkProps[] }) {
	const Mark = useComponent(ProviderMark);
	if (Mark === undefined) return null;
	return (
		<>
			{marks.map((props) => (
				<Mark key={props.providerType} {...props} />
			))}
		</>
	);
}

describe("the provider marks", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	/** The page with `marks` drawn, once they are. */
	async function drawn(marks: readonly ProviderMarkProps[]): Promise<PageStandIns> {
		page = await pageStandIns(
			{
				tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Pi" },
				as: { person: ids.person("anna"), name: "Anna", owner: true },
				components: [componentOf(ProviderMark, ProviderMarkView)],
			},
			context,
		);
		page.render(<Marks marks={marks} />);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-provider-mark]").length, marks.length));
		return page;
	}

	it("draws a type's logo, hidden beside its name, read out under the built-in name when labelled", async () => {
		const shown = await drawn([{ providerType: "anthropic" }, { providerType: "mistral", labelled: true }]);
		const anthropic = document.querySelector('[data-provider-mark="anthropic"]');
		assert.equal(anthropic?.tagName.toLowerCase(), "svg");
		assert.equal(anthropic?.getAttribute("aria-hidden"), "true");
		assert.ok((anthropic?.querySelectorAll("path").length ?? 0) > 0, "its paths");
		assert.ok(shown.screen.getByRole("img", { name: "Mistral" }) !== null, "labelled: its built-in name");
	});

	it("has a logo for every type of the approved set, Radius in its four colours", async () => {
		await drawn(WITH_LOGOS.map((providerType) => ({ providerType })));
		for (const type of WITH_LOGOS)
			assert.equal(document.querySelector(`[data-provider-mark="${type}"]`)?.tagName.toLowerCase(), "svg", type);
		assert.equal(document.querySelectorAll('[data-provider-mark="radius"] path').length, 4);
	});

	it("draws the first letter of the name for a type with no logo", async () => {
		await drawn([{ providerType: "acme-gateway", name: "acme" }, { providerType: "groq" }]);
		assert.equal(document.querySelector('[data-provider-mark="acme-gateway"]')?.textContent, "A");
		assert.equal(document.querySelector('[data-provider-mark="groq"]')?.textContent, "G", "the built-in name's");
	});

	it("gives a built-in kind its mark as its icon, the brain icon for a type with no logo", async () => {
		assert.equal(providerIcon("groq"), NeurologyIcon);
		const Icon = providerIcon("openrouter");
		assert.notEqual(Icon, NeurologyIcon);
		page = await pageStandIns(
			{
				tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Pi" },
				as: { person: ids.person("anna"), name: "Anna", owner: true },
			},
			context,
		);
		page.render(<Icon />);
		await waitFor(() => assert.ok(document.querySelector('svg[data-provider-mark="openrouter"]') !== null));
	});
});
