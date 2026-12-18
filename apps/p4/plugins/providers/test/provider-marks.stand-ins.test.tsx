// The providers' marks (`provider-marks.tsx`, the `ProviderMark` token) on page stand-ins, drawn through the token as
// other plugins draw it, by kind: a built-in kind with a logo draws it (hidden, its name beside it; read out under the
// built-in name when labelled), every type of the approved set has one, a built-in kind with no logo and a compatible
// endpoint draw the first letter of their name, the built-in `radius` type draws the Radius plugin's `RadiusMark` (its
// letter while that plugin is off), and another plugin's kind draws the icon its plugin registered (the Radius plugin's
// models provider: Radius's four-colour symbol). A built-in kind's icon is its mark, the brain icon for a type with no
// logo (and for `radius` while the Radius plugin is off).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type KindName } from "@earendil-works/p4/v1";
import { RadiusModels } from "@earendil-works/p4/v1/radius";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { componentOf, NeurologyIcon, useComponent } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { builtInKindOf, CompatibleKind } from "../contract.ts";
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
];

/** Built-in provider type `providerType`'s kind. */
function kindOf(providerType: string): KindName {
	return builtInKindOf(providerType)!.name;
}

/** The marks of `marks`, each drawn through the token, as another plugin draws one. */
function Marks({ marks }: { readonly marks: readonly ProviderMarkProps[] }) {
	const Mark = useComponent(ProviderMark);
	if (Mark === undefined) return null;
	return (
		<>
			{marks.map((props) => (
				<Mark key={props.kind} {...props} />
			))}
		</>
	);
}

describe("the provider marks", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	/** The page with `marks` drawn, once they are. */
	async function drawn(marks: readonly ProviderMarkProps[], builtIns: readonly string[] = []): Promise<PageStandIns> {
		page = await pageStandIns(
			{
				tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Pi" },
				as: { person: ids.person("anna"), name: "Anna", owner: true },
				components: [componentOf(ProviderMark, ProviderMarkView)],
				builtIns,
			},
			context,
		);
		page.render(<Marks marks={marks} />);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-provider-mark]").length, marks.length));
		return page;
	}

	it("draws a type's logo, hidden beside its name, read out under the built-in name when labelled", async () => {
		const shown = await drawn([{ kind: kindOf("anthropic") }, { kind: kindOf("mistral"), labelled: true }]);
		const anthropic = document.querySelector('[data-provider-mark="anthropic"]');
		assert.equal(anthropic?.tagName.toLowerCase(), "svg");
		assert.equal(anthropic?.getAttribute("aria-hidden"), "true");
		assert.ok((anthropic?.querySelectorAll("path").length ?? 0) > 0, "its paths");
		assert.ok(shown.screen.getByRole("img", { name: "Mistral" }) !== null, "labelled: its built-in name");
	});

	it("has a logo for every type of the approved set", async () => {
		await drawn(WITH_LOGOS.map((type) => ({ kind: kindOf(type) })));
		for (const type of WITH_LOGOS)
			assert.equal(document.querySelector(`[data-provider-mark="${type}"]`)?.tagName.toLowerCase(), "svg", type);
	});

	it("draws the first letter of the name for a built-in kind with no logo and a compatible endpoint", async () => {
		await drawn([{ kind: CompatibleKind.name, name: "acme" }, { kind: kindOf("groq") }, { kind: kindOf("radius") }]);
		assert.equal(document.querySelector(`[data-provider-mark="${CompatibleKind.name}"]`)?.textContent, "A");
		assert.equal(document.querySelector('[data-provider-mark="groq"]')?.textContent, "G", "the built-in name's");
		assert.equal(document.querySelector('[data-provider-mark="radius"]')?.textContent, "R", "Radius's plugin off");
	});

	it("draws the Radius plugin's symbol for the built-in radius type, labelled under its built-in name", async () => {
		const shown = await drawn([{ kind: kindOf("radius"), labelled: true }], ["things", "radius"]);
		await waitFor(() =>
			assert.equal(document.querySelectorAll('[data-provider-mark="radius"] [data-radius-symbol] path').length, 4),
		);
		assert.ok(shown.screen.getByRole("img", { name: "Radius" }) !== null);
	});

	it("draws another plugin's kind by the icon its plugin registered: Radius's symbol for its models", async () => {
		await drawn([{ kind: RadiusModels.name }], ["things", "radius"]);
		await waitFor(() =>
			assert.equal(
				document.querySelectorAll(`[data-provider-mark="${RadiusModels.name}"] [data-radius-symbol] path`).length,
				4,
			),
		);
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
		assert.ok(
			document.querySelector('svg[data-provider-mark="openrouter"]')?.hasAttribute("data-provider-icon"),
			"drawn as an icon: optically as big as the icons beside it",
		);
	});

	it("draws a mark through the token as its place sizes it, not as a kind icon", async () => {
		await drawn([{ kind: kindOf("openrouter") }, { kind: RadiusModels.name }], ["things", "radius"]);
		await waitFor(() => assert.ok(document.querySelector("[data-radius-symbol]") !== null));
		assert.equal(document.querySelectorAll("[data-provider-icon]").length, 0);
	});

	it("gives the built-in radius type Radius's symbol as its icon, the brain icon while the Radius plugin is off", async () => {
		const Radius = providerIcon("radius");
		const Brain = () => <NeurologyIcon />;
		page = await pageStandIns(
			{
				tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Pi" },
				as: { person: ids.person("anna"), name: "Anna", owner: true },
			},
			context,
		);
		page.render(
			<>
				<span data-testid="off">
					<Radius />
				</span>
				<span data-testid="brain">
					<Brain />
				</span>
			</>,
		);
		const off = await page.screen.findByTestId("off");
		const brain = await page.screen.findByTestId("brain");
		await waitFor(() => assert.ok(off.querySelector("svg") !== null));
		assert.equal(off.innerHTML, brain.innerHTML);
		await page.close(context);
		page = await pageStandIns(
			{
				tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Pi" },
				as: { person: ids.person("anna"), name: "Anna", owner: true },
				builtIns: ["things", "radius"],
			},
			context,
		);
		page.render(<Radius />);
		await waitFor(() =>
			assert.equal(document.querySelectorAll('[data-provider-mark="radius"] [data-radius-symbol] path').length, 4),
		);
		assert.ok(document.querySelector('[data-provider-mark="radius"]')?.hasAttribute("data-provider-icon"));
	});
});
