// A model provider's Settings face: its own sign-in, its models' count following its models list, why they can't be
// listed while so, and a Sign in again in place whose finished attempt `signInAgain` refuses says why under it; when its models were refreshed and Refresh, with Manage, for a provider with a live catalog (none for one
// without), a refused Refresh saying why; its prompt cache settings, pi-ai's tiers named with the lifetimes the
// provider's models give them (`ModelProviderPromptCache`), changed at once with Manage, unchangeable without, and
// none while its models have no prompt cache tiers, whatever its kind. On real
// providers a person made (`provider-case.node.ts`), pi.dev and the Radius gateway a stand-in's (`catalog-service.ts`).
// roam-test: server plugins/providers/test/catalog-service.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PluginError, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { componentOf, ThingPart } from "@earendil-works/pi-roam/v1/web";
import { SignInForm, type SignInFormProps } from "@earendil-works/pi-roam/v1/web/auth";
import { waitFor } from "@testing-library/dom";
import { present, worldPage } from "../../../test/world-page.tsx";
import { builtInKindOf, CompatibleKind, type ProviderId } from "../contract.ts";
import { messages } from "../messages.ts";
import {
	type Configuration,
	configured,
	gatewayModels,
	liveCatalogs,
	modelsJson,
	promptCached,
	refreshed,
	signedIn,
} from "./provider-case.node.ts";

const Radius = builtInKindOf("radius")!;
const Anthropic = builtInKindOf("anthropic")!;

/** The Settings part and status line of `provider` at `workspace`. */
function Provider({ provider, workspace }: { readonly provider: ProviderId; readonly workspace: WorkspaceId }) {
	return (
		<>
			<ThingPart part="Status" thing={provider} workspace={workspace} />
			<ThingPart part="Settings" thing={provider} workspace={workspace} />
		</>
	);
}

/** The sign-in form's place: its press's words, and a press that hands on an attempt nobody finished (the form is Auth's). */
function UnknownSignIn({ label, onDone }: SignInFormProps) {
	return (
		<button data-finished-sign-in="" onClick={() => onDone("attempt-1" as AttemptId)} type="button">
			{label} (Finish)
		</button>
	);
}

/**
 * The page of a provider of `kind` somebody made in Team and signed in to (`by`), set to `set`, drawn for its Admin there
 * or a Viewer; `before` runs on it first.
 */
async function opened({
	kind,
	by = "key",
	as = "admin",
	set,
	before,
}: {
	readonly kind: { readonly name: typeof Radius.name };
	readonly by?: "key" | "oauth";
	readonly as?: "admin" | "viewer";
	readonly set?: Configuration;
	readonly before?: (provider: ProviderId) => Promise<void>;
}) {
	const { page, provider } = await worldPage(
		{
			as,
			builtIns: ["things", "mentions", "transcript", "preferences", "providers", "auth"],
			components: [componentOf(SignInForm, UnknownSignIn, { replaces: true })],
		},
		async ({ team, someone }) => {
			const person = await someone("Leo", "admin");
			const provider = await signedIn(kind.name, { workspace: team, person, name: "Personal" }, by);
			if (set !== undefined) await configured(provider, set);
			await before?.(provider);
			return { provider };
		},
	);
	page.render(<Provider provider={provider} workspace={page.team} />);
	await present("[data-providers-settings]");
	await page.loaded();
	return { page, provider };
}

/** The calls the page made on the provider, each its method and argument. */
const callsOf = (page: ComponentPage, { contract }: { readonly contract: { readonly name: string } }) =>
	page.calls.log.filter((call) => call.contract === contract.name).map(({ method, args }) => [method, ...args]);

describe("a Radius model provider", () => {
	const OWN = { kind: Radius, by: "oauth" } as const;

	it("keeps a provider's own sign-in", async () => {
		const { page } = await opened(OWN);
		await page.screen.findByText("Signed in · subscription");
		await page.screen.findByText("Sign in again (Finish)");
		await page.screen.findByText("Models");
	});

	it("counts its models as its models list has them", async () => {
		const { provider } = await opened(OWN);
		const count = () => document.querySelector("[data-providers-models-open]")?.textContent ?? "";
		await waitFor(() => assert.match(count(), /Models\s*1$/));
		await gatewayModels(["org-chat", "org-other"]);
		await refreshed(provider, Radius.name);
		await waitFor(() => assert.match(count(), /Models\s*2$/));
	});

	it("says a refused Sign in again in place, under its form, no sheet", async () => {
		const { page } = await opened(OWN);
		await page.user.click(await page.screen.findByRole("button", { name: "Sign in again (Finish)" }));
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-providers-sign-in-again] [data-error-line]")?.textContent,
				"That attempt to sign in isn't yours, was used, or ran out. Try signing in again.",
				"the refusal shows under the form",
			),
		);
		assert.ok(document.querySelector("[role='dialog']") === null, "no sheet");
		// Its Admin's sign-in is bound to the configuration they saw.
		assert.deepEqual(
			callsOf(page, Radius).map(([method]) => method),
			["signInAt"],
		);
	});
});

describe("a compatible endpoint", () => {
	it("shows no refresh time and no Refresh for models without a live catalog", async () => {
		const { page } = await opened({ kind: CompatibleKind });
		await page.screen.findByText("Sign in again (Finish)");
		assert.ok(page.screen.queryByText("Models last refreshed") === null, "no refresh time");
		assert.ok(page.screen.queryByText("Refresh models") === null, "no Refresh models");
	});
});

describe("a provider the Pi's models.json keeps", () => {
	it("says why its models can't be listed while so", async () => {
		const good = { anthropic: { apiKey: "sk-file" } };
		const { page, provider } = await worldPage(
			{
				as: "owner",
				builtIns: ["things", "mentions", "transcript", "preferences", "providers", "auth"],
				components: [componentOf(SignInForm, UnknownSignIn, { replaces: true })],
			},
			async () => ({ provider: await modelsJson(good, "anthropic") }),
		);
		page.render(<Provider provider={provider} workspace={page.pi} />);
		await waitFor(() =>
			assert.match(document.querySelector("[data-providers-models-open]")?.textContent ?? "", /[1-9]/),
		);
		await modelsJson({ anthropic: { ...good.anthropic, baseUrl: 5 } }, "anthropic");
		await page.screen.findByText("Its entry in models.json isn't in force now: see `pi-roam config check`.");
		assert.ok(page.screen.queryByRole("button", { name: "Details" }) === null, "no details: there are none");
	});
});

describe("a provider with a live catalog", () => {
	/** The refresh time's row's value now. */
	const last = () => document.querySelector("[data-providers-models-refreshed]")?.textContent ?? "";
	const year = new Date().getFullYear();

	it("says it wasn't refreshed yet, then when it was, live", async () => {
		const { page, provider } = await opened({ kind: Anthropic, as: "viewer", before: () => liveCatalogs("down") });
		await waitFor(() => assert.match(last(), /Models last refreshedNot yet/u));
		await liveCatalogs(["claude-new"]);
		await refreshed(provider, Anthropic.name);
		await waitFor(() => assert.match(last(), new RegExp(`Models last refreshed.*${year}`, "u")));
		assert.ok(page.screen.queryByText("Refresh models") === null, "no Refresh models without Manage");
	});

	it("refreshes with Manage", async () => {
		const { page } = await opened({ kind: Anthropic, before: () => liveCatalogs("down") });
		await liveCatalogs(["claude-new"]);
		await page.user.click(await page.screen.findByText("Refresh models"));
		await waitFor(() => assert.deepEqual(callsOf(page, Anthropic), [["refreshModels", {}]]));
		await waitFor(() => assert.match(last(), new RegExp(`Models last refreshed.*${year}`, "u")));
	});

	it("says why under the list when a Refresh is refused", async () => {
		const { page } = await opened({ kind: Anthropic, before: () => liveCatalogs("down") });
		await page.user.click(await page.screen.findByText("Refresh models"));
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-providers-settings] > [data-error-line]")?.textContent,
				"Couldn't refresh the models. Try again later.",
			),
		);
	});
});

describe("a provider's prompt cache settings", () => {
	/** The retention row's words now. */
	const retention = () => document.querySelector("[data-providers-cache-retention]")?.textContent ?? "";
	/** The switch's state now. */
	const warm = () => document.querySelector("[data-providers-keep-warm]")?.getAttribute("aria-checked");
	/** Picks retention `name`. */
	const pick = async (page: ComponentPage, name: string) => {
		await page.user.click(await page.screen.findByRole("combobox", { name: /Cache retention/ }));
		await page.user.click(await page.screen.findByRole("option", { name }));
	};

	it("changes the retention and turns warming off at once, with Manage", async () => {
		const { page } = await opened({ kind: Anthropic });
		await waitFor(() => assert.match(retention(), /Cache retention\s*Short \(5 minutes\)/));
		await pick(page, "Long (1 hour)");
		await waitFor(() => assert.match(retention(), /Long \(1 hour\)/));
		assert.equal(warm(), "true");
		await page.user.click(await present("[data-providers-keep-warm]"));
		await waitFor(() => assert.equal(warm(), "false"));
		assert.deepEqual(callsOf(page, Anthropic), [
			["setPromptCache", { retention: "long" }],
			["setPromptCache", { warm: false }],
		]);
	});

	it("keeps the saved retention during a refused pick without blocking warming, and allows retry", async () => {
		const { page } = await opened({ kind: Anthropic });
		await waitFor(() => assert.match(retention(), /Short/));
		const change = page.calls.hold(Anthropic.contract, "setPromptCache");
		await pick(page, "Long (1 hour)");
		await change.made;
		assert.match(retention(), /Short/);
		await page.user.click(await page.screen.findByRole("switch"));
		await waitFor(() => assert.equal(warm(), "false"));
		change.refuse(
			new PluginError("pi.providers.config-stale", "providers: refused", {
				message: messages.message("configStale"),
			}),
		);
		await page.screen.findByText("This model's configuration changed meanwhile. Try again.");
		assert.match(retention(), /Short/);
		await pick(page, "Long (1 hour)");
		await waitFor(() => assert.match(retention(), /Long/));
	});

	it("shows them unchangeable without Manage", async () => {
		const before = (provider: ProviderId) => promptCached(provider, { retention: "long", warm: false });
		await opened({ kind: Anthropic, as: "viewer", before });
		await waitFor(() => assert.match(retention(), /Cache retention\s*Long \(1 hour\)/));
		assert.equal(warm(), "false");
		assert.ok(
			document.querySelector("[data-providers-keep-warm]")?.hasAttribute("data-disabled"),
			"the switch read only",
		);
		assert.notEqual(
			document.querySelector("[data-providers-cache-retention]")?.tagName,
			"BUTTON",
			"the retention a value",
		);
	});

	it("shows them once the provider's models have tiers, and none while they have none, whatever its kind", async () => {
		const plain = { id: "local" };
		const { page, provider } = await opened({ kind: CompatibleKind, set: { models: [plain] } });
		assert.ok(page.screen.queryByText("Prompt cache") === null, "no Prompt cache row");
		await configured(provider, { models: [{ ...plain, promptCache: { short: 300 } }] });
		await waitFor(() => assert.match(retention(), /Cache retention\s*Short \(5 minutes\)/));
		await page.user.click(await page.screen.findByRole("combobox", { name: /Cache retention/ }));
		assert.ok((await page.screen.findAllByText("Long")).length > 0, "a tier no model gives: its name alone");
		await page.user.keyboard("{Escape}");
		await configured(provider, { models: [plain] });
		await waitFor(() => assert.ok(page.screen.queryByText("Prompt cache") === null, "gone with the tiers"));
	});
});
