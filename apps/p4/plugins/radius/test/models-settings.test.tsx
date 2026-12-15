// Radius's models in Pi on their Settings face (`models-settings.tsx`, page stand-ins): signed in through Global →
// Radius, their models, and "Open Global → Radius" instead of a sign-in of their own, even with Manage on the provider;
// the row only for a reader let in on the Radius thing; why its models can't be listed while so; the status while
// Global → Radius needs a sign-in; and its prompt cache settings, changed with Manage.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, Pi } from "@earendil-works/p4/v1";
import {
	DEFAULT_PROMPT_CACHE,
	type ModelInfo,
	type ModelProviderInfo,
	ModelProviderPromptCache,
	type PromptCacheTier,
	type ProviderTypeId,
} from "@earendil-works/p4/v1/providers";
import { ModelRows } from "@earendil-works/p4/v1/server/providers";
import { ids } from "@earendil-works/p4/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	standIn,
	standInRows,
	standInValue,
} from "@earendil-works/p4/v1/testing/page";
import { ThingPart } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { RadiusAccount, RadiusModels } from "../contract.ts";
import { messages } from "../messages.ts";
import radiusWeb from "../web.tsx";

const pi = ids.workspace("pi");

/** The prompt cache tiers of Radius's models, as the server reads them. */
const TIERS: PromptCacheTier[] = [
	{ retention: "short", seconds: 300 },
	{ retention: "long", seconds: 3600 },
];
const account = ids.thing("account", RadiusAccount);
const models = ids.thing("models", RadiusModels);

/** The provider's `info` while the Pi is signed in. */
const SIGNED_IN: ModelProviderInfo = {
	// pi-ai's Radius provider id, made here for the stand-in.
	providerType: "radius" as ProviderTypeId,
	providerName: "Radius",
	method: "oauth",
	status: "signedIn",
	catalog: { kind: "listed" },
};

/** Its models while the Pi is signed in: one. */
const MODELS: ModelInfo[] = [
	{
		model: ids.model("radius-1"),
		name: "Radius One",
		reasoning: false,
		contextWindow: 1000,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	},
];

/** The provider's status line and Settings part, as its face shows them. */
function Provider() {
	return (
		<>
			<ThingPart part="Status" thing={models} workspace={pi} />
			<ThingPart part="Settings" thing={models} workspace={pi} />
		</>
	);
}

describe("Radius's models' Settings face", () => {
	let page: PageStandIns;
	let info: ReturnType<typeof standInValue<ModelProviderInfo>>;
	const rows = standInRows("radius-models", ModelRows, MODELS);

	beforeEach(async () => {
		info = standInValue<ModelProviderInfo>(SIGNED_IN);
		rows.set(MODELS);
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: Pi.name,
					name: "Root",
					things: [
						{ thing: account, kind: RadiusAccount.name, name: "Radius", ticks: ["manage"] },
						{ thing: models, kind: RadiusModels.name, name: "Radius", ticks: ["manage", "read"] },
					],
				},
				builtIns: ["things", "mentions", "transcript", "preferences", "providers"],
				facets: [{ name: "radius", facet: radiusWeb }],
				serve: [
					rows,
					{
						// The tiers the server reads from Radius's models (Claude's): the prompt cache rows show.
						serve: (host) =>
							host.serve(ModelProviderPromptCache, () => ({ tiers: constant(TIERS) }), {
								admit: () => constant(allow({})),
							}),
					},
					standIn(RadiusModels, ({ self, answer }) => ({
						info: info.watch(self),
						models: rows.list(self, "models").value,
						modelsRefreshedAt: constant({ kind: "none" as const }),
						authorize: (args, ctx) => answer("authorize", args, ctx),
						signInAgain: (args, ctx) => answer("signInAgain", args, ctx),
						refreshModels: (args, ctx) => answer("refreshModels", args, ctx),
						promptCache: constant(DEFAULT_PROMPT_CACHE),
						setPromptCache: (args, ctx) => answer("setPromptCache", args, ctx),
					})),
				],
				answers: ({ method }) =>
					method === "setPromptCache" ? { ...DEFAULT_PROMPT_CACHE, warm: false } : undefined,
			},
			context,
		);
	});

	afterEach(() => page.close(context));

	it("opens Global → Radius instead of offering a sign-in, even with Manage on the provider", async () => {
		page.render(<Provider />);
		await page.screen.findByText("Signed in through Global → Radius");
		const open = await page.screen.findByRole("link", { name: "Open Global → Radius" });
		assert.equal(open.getAttribute("href"), `/at/w/${pi}/t/${account}/settings`);
		await page.screen.findByText("Models");
		assert.ok(page.screen.queryByText("Sign in again") === null);
		assert.deepEqual(page.errors, []);
	});

	it("drops the row when the reader loses access to the Radius thing, keeping the status and models", async () => {
		page.render(<Provider />);
		await page.screen.findByText("Open Global → Radius");
		page.behavior.setTicks(account, []);
		await waitFor(() => assert.ok(page.screen.queryByText("Open Global → Radius") === null));
		page.screen.getByText("Signed in through Global → Radius");
		page.screen.getByText("Models");
		assert.deepEqual(page.errors, []);
	});

	it("says why Radius's models can't be listed while so", async () => {
		page.render(<Provider />);
		await page.screen.findByText("Models");
		info.set({
			...SIGNED_IN,
			catalog: {
				kind: "failed",
				message: messages.message("modelsUnlisted"),
				details: "pi-ai's provider won't load",
			},
		});
		await page.screen.findByText("Radius's models can't be listed right now.");
		assert.deepEqual(page.errors, []);
	});

	it("says Global → Radius needs a sign-in while the Pi is signed out", async () => {
		page.render(<Provider />);
		await page.screen.findByText("Signed in through Global → Radius");
		info.set({ ...SIGNED_IN, status: "signInAgain" });
		rows.set([]);
		await page.screen.findByText("Global → Radius needs a sign-in");
		assert.deepEqual(page.errors, []);
	});

	it("shows its prompt cache settings, changed with Manage", async () => {
		page.render(<Provider />);
		await page.screen.findByText("Prompt cache");
		await page.user.click(await page.screen.findByRole("switch", { name: /Keep cache warm/ }));
		await waitFor(() =>
			assert.deepEqual(
				page.log.calls.map(({ method, args }) => [method, args]),
				[["setPromptCache", { warm: false }]],
			),
		);
		assert.deepEqual(page.errors, []);
	});
});
