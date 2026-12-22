// Radius's models in Pi on their Settings face (`models-settings.tsx`, page stand-ins): signed in through Global →
// Radius, their models, and "Open Global → Radius connection" instead of a sign-in of their own, even with Manage on the provider;
// the row only for a reader let in on the Radius thing; why its models can't be listed while so; the status while
// Global → Radius needs a sign-in; when the gateway's list was last fetched, live, with Refresh for Manage only, and a
// refused Refresh saying why under the list; neither while the Pi has no usable sign-in; and its prompt cache settings,
// changed with Manage.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, Pi, PluginError } from "@earendil-works/pi-roam/v1";
import {
	DEFAULT_PROMPT_CACHE,
	type ModelInfo,
	type ModelProviderInfo,
	ModelProviderPromptCache,
	type ModelsRefreshedAt,
	type PromptCacheTier,
	type ProviderTypeId,
	messages as providersMessages,
} from "@earendil-works/pi-roam/v1/providers";
import { ModelRows } from "@earendil-works/pi-roam/v1/server/providers";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	standIn,
	standInRows,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { ThingPart } from "@earendil-works/pi-roam/v1/web";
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
		thinkingLevels: ["off"],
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

/** The gateway's list not fetched yet. */
const NOT_YET: ModelsRefreshedAt = { kind: "never" };

let page: PageStandIns;
let info: ReturnType<typeof standInValue<ModelProviderInfo>>;
/** When the gateway's list was last fetched. */
const refreshedAt = standInValue<ModelsRefreshedAt>(NOT_YET);
/** What `refreshModels` answers: `null`, or refused as the server refuses a Refresh that failed. */
let refreshes: "ok" | "refused" = "ok";
const rows = standInRows("radius-models", ModelRows, MODELS);

/** The page, its reader holding `ticks` on Radius's models (Manage on the Radius thing). */
async function opened(ticks: readonly string[]): Promise<PageStandIns> {
	return pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: Pi.name,
				name: "Root",
				things: [
					{ thing: account, kind: RadiusAccount.name, name: "Radius", ticks: ["manage"] },
					{ thing: models, kind: RadiusModels.name, name: "Radius", ticks },
				],
			},
			builtIns: ["things", "mentions", "transcript", "preferences", "providers", "environments"],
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
					modelsRefreshedAt: refreshedAt.watch(self),
					authorize: (args, ctx) => answer("authorize", args, ctx),
					signInAgain: (args, ctx) => answer("signInAgain", args, ctx),
					refreshModels: (args, ctx) => answer("refreshModels", args, ctx),
					promptCache: constant(DEFAULT_PROMPT_CACHE),
					setPromptCache: (args, ctx) => answer("setPromptCache", args, ctx),
				})),
			],
			answers: ({ method }) => {
				if (method === "setPromptCache") return { ...DEFAULT_PROMPT_CACHE, warm: false };
				if (method !== "refreshModels") return undefined;
				if (refreshes === "ok") return null;
				throw new PluginError("pi.radius.problem", "radius: refreshFailed: 503", {
					message: providersMessages.message("refreshFailed"),
					details: "503",
				});
			},
		},
		context,
	);
}

/** The stand-ins' values as each case starts. */
function reset(): void {
	info = standInValue<ModelProviderInfo>(SIGNED_IN);
	rows.set(MODELS);
	refreshedAt.set(NOT_YET);
	refreshes = "ok";
}

// Hooks inside each describe: the stand-in files share one process (testing.md "Running the suite"), and a root hook
// would run after every other file's cases too.
describe("Radius's models' Settings face", () => {
	beforeEach(async () => {
		reset();
		page = await opened(["manage", "read"]);
	});

	afterEach(() => page.close(context));

	it("opens Global → Radius instead of offering a sign-in, even with Manage on the provider", async () => {
		page.render(<Provider />);
		await page.screen.findByText("Signed in through Global → Radius connection");
		const open = await page.screen.findByRole("link", { name: "Open Global → Radius connection" });
		assert.equal(open.getAttribute("href"), `/at/w/${pi}/t/${account}/settings`);
		await page.screen.findByText("Models");
		assert.ok(page.screen.queryByText("Sign in again") === null);
		assert.deepEqual(page.errors, []);
	});

	it("drops the row when the reader loses access to the Radius thing, keeping the status and models", async () => {
		page.render(<Provider />);
		await page.screen.findByText("Open Global → Radius connection");
		page.behavior.setTicks(account, []);
		await waitFor(() => assert.ok(page.screen.queryByText("Open Global → Radius connection") === null));
		page.screen.getByText("Signed in through Global → Radius connection");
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
		assert.ok(page.screen.queryByText("pi-ai's provider won't load") === null);
		await page.user.click(await page.screen.findByRole("button", { name: "Details" }));
		await page.screen.findByText("pi-ai's provider won't load");
		assert.deepEqual(page.errors, []);
	});

	it("says Global → Radius needs a sign-in while the Pi is signed out", async () => {
		page.render(<Provider />);
		await page.screen.findByText("Signed in through Global → Radius connection");
		info.set({ ...SIGNED_IN, status: "signInAgain" });
		rows.set([]);
		await page.screen.findByText("Not signed in. Sign in under Global → Radius connection");
		assert.deepEqual(page.errors, []);
	});

	it("shows its prompt cache settings, changed with Manage", async () => {
		page.render(<Provider />);
		await page.screen.findByText("Prompt cache");
		await page.user.click(await page.screen.findByRole("combobox", { name: /Cache retention/ }));
		await page.user.click(await page.screen.findByRole("option", { name: "Long (1 hour)" }));
		await page.user.click(await page.screen.findByRole("switch", { name: /Keep cache warm/ }));
		await waitFor(() =>
			assert.deepEqual(
				page.log.calls.map(({ method, args }) => [method, args]),
				[
					["setPromptCache", { retention: "long" }],
					["setPromptCache", { warm: false }],
				],
			),
		);
		assert.deepEqual(page.errors, []);
	});
});

describe("when Radius's models were last refreshed", () => {
	beforeEach(reset);

	afterEach(() => page.close(context));

	/** The refresh time's row's value now. */
	const refreshed = () => document.querySelector("[data-providers-models-refreshed]")?.textContent ?? "";

	it("says the gateway's list wasn't fetched yet, then when it was, live, with no Refresh without Manage", async () => {
		page = await opened(["read"]);
		page.render(<Provider />);
		await waitFor(() => assert.match(refreshed(), /Models last refreshedNot yet/u));
		refreshedAt.set({ kind: "refreshed", at: ids.epochMs(Date.parse("2026-12-14T13:03:00Z")) });
		await waitFor(() => assert.match(refreshed(), /Models last refreshed.*2026/u));
		assert.ok(page.screen.queryByText("Refresh models") === null, "no Refresh models without Manage");
		await page.screen.findByText("Short (5 minutes)");
		assert.ok(page.screen.queryByRole("combobox") === null);
		assert.deepEqual(page.errors, []);
	});

	it("refreshes with Manage", async () => {
		page = await opened(["manage", "read"]);
		page.render(<Provider />);
		await page.user.click(await page.screen.findByText("Refresh models"));
		await waitFor(() =>
			assert.deepEqual(
				page.log.calls.map(({ method }) => method),
				["refreshModels"],
			),
		);
		assert.deepEqual(page.errors, []);
	});

	it("shows neither the time nor Refresh while the Pi has no usable sign-in", async () => {
		page = await opened(["manage", "read"]);
		page.render(<Provider />);
		await page.screen.findByText("Refresh models");
		info.set({ ...SIGNED_IN, status: "signInAgain" });
		refreshedAt.set({ kind: "none" });
		await page.screen.findByText("Not signed in. Sign in under Global → Radius connection");
		await waitFor(() => assert.ok(page.screen.queryByText("Models last refreshed") === null, "no time"));
		assert.ok(page.screen.queryByText("Refresh models") === null, "no Refresh models");
		assert.deepEqual(page.errors, []);
	});

	it("says why under the list when a Refresh is refused", async () => {
		refreshes = "refused";
		page = await opened(["manage", "read"]);
		page.render(<Provider />);
		await page.user.click(await page.screen.findByText("Refresh models"));
		const error = await page.screen.findByText("Couldn't refresh the models. Try again later.");
		const cache = await page.screen.findByText("Prompt cache");
		assert.ok(
			error.compareDocumentPosition(cache) & Node.DOCUMENT_POSITION_FOLLOWING,
			"the failure belongs to Refresh, before the cache",
		);
		refreshes = "ok";
		await page.user.click(await page.screen.findByText("Refresh models"));
		await waitFor(() => assert.ok(!error.isConnected));
		assert.deepEqual(page.errors, []);
	});
});
