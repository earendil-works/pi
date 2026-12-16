// A model provider's Settings face: its own sign-in, its models' count following its models list, why they can't be
// listed while so, and a Sign in again in place whose finished attempt `signInAgain` refuses says why under it; when its models were refreshed and Refresh, with Manage, for a provider with a live catalog (none for one
// without), a refused Refresh saying why; its prompt cache settings, pi-ai's tiers named with the lifetimes the
// provider's models give them (`ModelProviderPromptCache`), changed at once with Manage, unchangeable without, and
// none while its models have no prompt cache tiers, whatever its kind.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { allow, type Context, constant, BACKGROUND_CONTEXT as context, Pi, PluginError } from "@earendil-works/p4/v1";
import type { AttemptId } from "@earendil-works/p4/v1/auth";
import { ids } from "@earendil-works/p4/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	standIn,
	standInRows,
	standInValue,
} from "@earendil-works/p4/v1/testing/page";
import { componentOf, ThingPart } from "@earendil-works/p4/v1/web";
import { SignInForm, type SignInFormProps } from "@earendil-works/p4/v1/web/auth";
import { waitFor } from "@testing-library/dom";
import {
	builtInKindOf,
	DEFAULT_PROMPT_CACHE,
	type ModelInfo,
	type ModelProviderInfo,
	ModelProviderPromptCache,
	type ModelsRefreshedAt,
	NO_CONFIG,
	type PromptCache,
	type PromptCacheTier,
} from "../contract.ts";
import { messages } from "../messages.ts";
import { ModelRows } from "../model-rows.ts";
import { own } from "./own-ids.ts";

/** A stand-in's configuration members (a built-in kind's Configure and Sign in): none set, each call answered as told. */
function configStandIn(answer: (method: string, args: unknown, context: Context) => Promise<never>) {
	return {
		problem: constant(null),
		config: () => constant(NO_CONFIG_VIEW),
		model: (args: unknown, ctx: Context) => answer("model", args, ctx),
		setConnection: (args: unknown, ctx: Context) => answer("setConnection", args, ctx),
		setHeader: (args: unknown, ctx: Context) => answer("setHeader", args, ctx),
		setModel: (args: unknown, ctx: Context) => answer("setModel", args, ctx),
		setOverride: (args: unknown, ctx: Context) => answer("setOverride", args, ctx),
		replaceConfig: (args: unknown, ctx: Context) => answer("replaceConfig", args, ctx),
		signInAt: (args: unknown, ctx: Context) => answer("signInAt", args, ctx),
	};
}

/** No configuration, as Configure shows it. */
const NO_CONFIG_VIEW = {
	connection: {},
	headers: [],
	models: [],
	modelOverrides: {},
	problems: [],
	revision: NO_CONFIG,
};

const pi = ids.workspace("pi");

/** Pi-ai's tiers of Claude's models, as the server reads them: 5 minutes and 1 hour. */
const TIERS: PromptCacheTier[] = [
	{ retention: "short", seconds: 300 },
	{ retention: "long", seconds: 3600 },
];

/** No tiers (a provider whose models have none). */
const NO_TIERS = standInValue<PromptCacheTier[]>([]);

/** `ModelProviderPromptCache` as the server derives it, its tiers `tiers`. */
function tiersOf(tiers: ReturnType<typeof standInValue<PromptCacheTier[]>>): StandIn {
	return {
		serve: (host) =>
			host.serve(
				ModelProviderPromptCache,
				(_params, _principal, _admitted, self) => ({ tiers: tiers.watch(self) }),
				{ admit: () => constant(allow({})) },
			),
	};
}

/** Models with a live catalog, never refreshed yet. */
const NOT_YET: ModelsRefreshedAt = { kind: "never" };
const Radius = builtInKindOf("radius")!;
const personal = ids.thing("personal", Radius);

function Provider({ thing }: { readonly thing: typeof personal }) {
	return (
		<>
			<ThingPart part="Status" thing={thing} workspace={pi} />
			<ThingPart part="Settings" thing={thing} workspace={pi} />
		</>
	);
}

/** The sign-in form's stand-in: its press's words, and a press that hands a finished attempt on (the form is Auth's). */
function FinishedSignIn({ label, onDone }: SignInFormProps) {
	return (
		<button data-finished-sign-in="" onClick={() => onDone("attempt-1" as AttemptId)} type="button">
			{label} (Finish)
		</button>
	);
}

/** A model's summary, named `name`. */
const model = (name: string): ModelInfo => ({
	model: own.model(name),
	name,
	reasoning: false,
	contextWindow: 1000,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
});

describe("a Radius model provider", () => {
	let page: PageStandIns;
	const models = standInRows("models", ModelRows, [model("a")]);
	/** Its `info`: signed in, its models listed (a case says they can't be). */
	const info = standInValue<ModelProviderInfo>({
		providerType: own.providerType("radius"),
		providerName: "Radius",
		method: "oauth",
		status: "signedIn",
		catalog: { kind: "listed" },
	});

	beforeEach(async () => {
		info.set({ ...info.value, catalog: { kind: "listed" } });
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: Pi.name,
					name: "Root",
					things: [{ thing: personal, kind: Radius.name, name: "Personal", ticks: ["manage", "read"] }],
				},
				builtIns: ["things", "mentions", "transcript", "preferences", "providers"],
				components: [componentOf(SignInForm, FinishedSignIn)],
				// `signInAgain` refused: no answer for it.
				serve: [
					models,
					tiersOf(NO_TIERS),
					standIn(Radius, ({ self, answer }) => ({
						info: info.watch(self),
						models: models.list(self, "models").value,
						source: constant({ kind: "stored" as const }),
						// A person's own Radius login: its models have no live catalog.
						modelsRefreshedAt: constant({ kind: "none" as const }),
						authorize: (args, ctx) => answer("authorize", args, ctx),
						signInAgain: (args, ctx) => answer("signInAgain", args, ctx),
						refreshModels: (args, ctx) => answer("refreshModels", args, ctx),
						promptCache: constant(DEFAULT_PROMPT_CACHE),
						setPromptCache: (args, ctx) => answer("setPromptCache", args, ctx),
						...configStandIn(answer),
					})),
				],
			},
			context,
		);
	});

	afterEach(() => page.close(context));

	it("keeps a provider's own sign-in", async () => {
		page.render(<Provider thing={personal} />);
		await page.screen.findByText("Signed in · subscription");
		await page.screen.findByText("Sign in again (Finish)");
		await page.screen.findByText("Models");
		assert.deepEqual(page.errors, []);
	});

	it("says why its models can't be listed while so", async () => {
		page.render(<Provider thing={personal} />);
		await page.screen.findByText("Models");
		info.set({
			...info.value,
			catalog: { kind: "failed", message: messages.message("modelsUnlisted"), details: "its module won't load" },
		});
		await page.screen.findByText("Its models can't be listed right now.");
		assert.deepEqual(page.errors, []);
	});

	it("counts its models as its models list has them", async () => {
		models.set([model("a")]);
		page.render(<Provider thing={personal} />);
		const count = () => document.querySelector("[data-providers-models-open]")?.textContent ?? "";
		await waitFor(() => assert.match(count(), /Models\s*1$/));
		models.set([model("a"), model("b")]);
		await waitFor(() => assert.match(count(), /Models\s*2$/));
		assert.deepEqual(page.errors, []);
	});

	it("shows no refresh time and no Refresh for models without a live catalog", async () => {
		page.render(<Provider thing={personal} />);
		await page.screen.findByText("Sign in again (Finish)");
		assert.ok(page.screen.queryByText("Models last refreshed") === null, "no refresh time");
		assert.ok(page.screen.queryByText("Refresh") === null, "no Refresh");
		assert.deepEqual(page.errors, []);
	});

	it("says a refused Sign in again in place, under its form, no sheet", async () => {
		page.render(<Provider thing={personal} />);
		await page.user.click(await page.screen.findByRole("button", { name: "Sign in again (Finish)" }));
		const refusal = () =>
			document.querySelector("[data-providers-sign-in-again] [data-error-line]")?.textContent ?? "";
		await waitFor(() => assert.ok(refusal() !== "", "the refusal shows under the form"));
		assert.ok(document.querySelector("[role='dialog']") === null, "no sheet");
		assert.deepEqual(
			page.log.calls.map(({ method }) => method),
			["signInAgain"],
		);
		assert.deepEqual(page.errors, []);
	});
});

// The browser's `sign-in-form.test.ts` made the login from the login import's hand-over on the real server; what the
// Status part says of it is the part's alone (ERNDL-1768).
describe("a login following an environment variable", () => {
	const Anthropic = builtInKindOf("anthropic")!;
	const env = ids.thing("env", Anthropic);
	let page: PageStandIns;
	/** The login's source: the variable it follows, and whether the server follows it now. */
	const source = standInValue<{ readonly kind: "env"; readonly variable: string; readonly followed: boolean }>({
		kind: "env",
		variable: "ANTHROPIC_API_KEY",
		followed: true,
	});

	const models = standInRows("anthropic-models", ModelRows, []);

	beforeEach(async () => {
		source.set({ kind: "env", variable: "ANTHROPIC_API_KEY", followed: true });
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: Pi.name,
					name: "Root",
					things: [{ thing: env, kind: Anthropic.name, name: "Anthropic", ticks: ["manage", "read"] }],
				},
				builtIns: ["things", "mentions", "transcript", "preferences", "providers"],
				components: [componentOf(SignInForm, FinishedSignIn)],
				serve: [
					models,
					tiersOf(NO_TIERS),
					standIn(Anthropic, ({ self, answer }) => ({
						info: constant({
							providerType: own.providerType("anthropic"),
							providerName: "Anthropic",
							method: "api_key",
							status: "signedIn",
							catalog: { kind: "listed" },
						}),
						models: models.list(self, "models").value,
						source: source.watch(self),
						modelsRefreshedAt: constant(NOT_YET),
						authorize: (args, ctx) => answer("authorize", args, ctx),
						signInAgain: (args, ctx) => answer("signInAgain", args, ctx),
						refreshModels: (args, ctx) => answer("refreshModels", args, ctx),
						promptCache: constant(DEFAULT_PROMPT_CACHE),
						setPromptCache: (args, ctx) => answer("setPromptCache", args, ctx),
						...configStandIn(answer),
					})),
				],
			},
			context,
		);
	});

	afterEach(() => page.close(context));

	/** The Status part's words, once they say `words`. */
	const status = (words: RegExp) =>
		waitFor(() => assert.match(document.querySelector("[data-providers-status]")?.textContent ?? "", words));

	it("says so in its status, by the variable's name", async () => {
		page.render(<ThingPart part="Status" thing={env} workspace={pi} />);
		await status(/Signed in · From environment variable ANTHROPIC_API_KEY$/);
		assert.deepEqual(page.errors, []);
	});

	it("says changes aren't picked up while the variable isn't followed", async () => {
		page.render(<ThingPart part="Status" thing={env} workspace={pi} />);
		await status(/ANTHROPIC_API_KEY$/);
		source.set({ kind: "env", variable: "ANTHROPIC_API_KEY", followed: false });
		await waitFor(() =>
			assert.ok(document.querySelector('[data-providers-followed="false"]') !== null, "not followed shown"),
		);
		assert.equal(
			document.querySelector("[data-providers-status]")?.textContent,
			"Signed in · From environment variable ANTHROPIC_API_KEY · changes aren't picked up until Pi restarts",
		);
		assert.deepEqual(page.errors, []);
	});
});

describe("a provider with a live catalog", () => {
	const Anthropic = builtInKindOf("anthropic")!;
	const work = ids.thing("work", Anthropic);
	let page: PageStandIns;
	/** When its models were last refreshed. */
	const refreshedAt = standInValue<ModelsRefreshedAt>(NOT_YET);
	/** What its `refreshModels` answers: `null`, or refused as the server refuses a Refresh that failed. */
	let refreshes: "ok" | "refused" = "ok";
	const models = standInRows("work-models", ModelRows, []);

	async function opened(ticks: readonly string[]): Promise<PageStandIns> {
		return pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: Pi.name,
					name: "Root",
					things: [{ thing: work, kind: Anthropic.name, name: "Work", ticks }],
				},
				builtIns: ["things", "mentions", "transcript", "preferences", "providers"],
				components: [componentOf(SignInForm, FinishedSignIn)],
				serve: [
					models,
					tiersOf(NO_TIERS),
					standIn(Anthropic, ({ self, answer }) => ({
						info: constant({
							providerType: own.providerType("anthropic"),
							providerName: "Anthropic",
							method: "api_key",
							status: "signedIn",
							catalog: { kind: "listed" },
						}),
						models: models.list(self, "models").value,
						source: constant({ kind: "stored" as const }),
						modelsRefreshedAt: refreshedAt.watch(self),
						authorize: (args, ctx) => answer("authorize", args, ctx),
						signInAgain: (args, ctx) => answer("signInAgain", args, ctx),
						refreshModels: (args, ctx) => answer("refreshModels", args, ctx),
						promptCache: constant(DEFAULT_PROMPT_CACHE),
						setPromptCache: (args, ctx) => answer("setPromptCache", args, ctx),
						...configStandIn(answer),
					})),
				],
				answers: ({ method }) => {
					if (method !== "refreshModels") return undefined;
					if (refreshes === "ok") return null;
					throw new PluginError("pi.providers.refresh-failed", "providers: pi.dev answered 503", {
						message: messages.message("refreshFailed"),
					});
				},
			},
			context,
		);
	}

	beforeEach(() => {
		refreshedAt.set(NOT_YET);
		refreshes = "ok";
	});

	afterEach(() => page.close(context));

	/** The refresh time's row's value now. */
	const refreshed = () => document.querySelector("[data-providers-models-refreshed]")?.textContent ?? "";

	it("says it wasn't refreshed yet, then when it was, live", async () => {
		page = await opened(["read"]);
		page.render(<Provider thing={work} />);
		await waitFor(() => assert.match(refreshed(), /Models last refreshedNot yet/u));
		refreshedAt.set({ kind: "refreshed", at: ids.epochMs(Date.parse("2026-12-14T13:03:00Z")) });
		await waitFor(() => assert.match(refreshed(), /Models last refreshed.*2026/u));
		assert.ok(page.screen.queryByText("Refresh") === null, "no Refresh without Manage");
		assert.deepEqual(page.errors, []);
	});

	it("refreshes with Manage", async () => {
		page = await opened(["manage", "read"]);
		page.render(<Provider thing={work} />);
		await page.user.click(await page.screen.findByText("Refresh"));
		await waitFor(() =>
			assert.deepEqual(
				page.log.calls.map(({ method }) => method),
				["refreshModels"],
			),
		);
		assert.deepEqual(page.errors, []);
	});

	it("says why under the list when a Refresh is refused", async () => {
		refreshes = "refused";
		page = await opened(["manage", "read"]);
		page.render(<Provider thing={work} />);
		await page.user.click(await page.screen.findByText("Refresh"));
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-providers-settings] > [data-error-line]")?.textContent,
				"Couldn't refresh the models. Try again later.",
			),
		);
		assert.deepEqual(page.errors, []);
	});
});

describe("a provider's prompt cache settings", () => {
	let page: PageStandIns;
	/** Its settings, as the server holds them: a change answered applies it. */
	const promptCache = standInValue<PromptCache>(DEFAULT_PROMPT_CACHE);
	const models = standInRows("cached-models", ModelRows, []);
	/** The tiers the server read from the provider's models' definitions. */
	const tiers = standInValue<PromptCacheTier[]>(TIERS);

	/** The page with `kind`'s provider `thing`, its reader granted `ticks`. */
	async function opened(
		kind: NonNullable<ReturnType<typeof builtInKindOf>>,
		ticks: readonly string[],
	): Promise<PageStandIns> {
		return pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: Pi.name,
					name: "Root",
					things: [{ thing: ids.thing("cached", kind), kind: kind.name, name: "Cached", ticks }],
				},
				builtIns: ["things", "mentions", "transcript", "preferences", "providers"],
				components: [componentOf(SignInForm, FinishedSignIn)],
				serve: [
					models,
					tiersOf(tiers),
					standIn(kind, ({ self, answer }) => ({
						info: constant({
							providerType: own.providerType("anthropic"),
							providerName: "Anthropic",
							method: "api_key",
							status: "signedIn",
							catalog: { kind: "listed" },
						}),
						models: models.list(self, "models").value,
						source: constant({ kind: "stored" as const }),
						modelsRefreshedAt: constant({ kind: "none" as const }),
						promptCache: promptCache.watch(self),
						authorize: (args, ctx) => answer("authorize", args, ctx),
						signInAgain: (args, ctx) => answer("signInAgain", args, ctx),
						refreshModels: (args, ctx) => answer("refreshModels", args, ctx),
						setPromptCache: (args, ctx) => answer("setPromptCache", args, ctx),
						...configStandIn(answer),
					})),
				],
				answers: ({ method, args }) => {
					if (method !== "setPromptCache") return undefined;
					const change = args as Partial<PromptCache>;
					promptCache.set({ ...promptCache.value, ...change });
					return promptCache.value;
				},
			},
			context,
		);
	}

	beforeEach(() => {
		promptCache.set(DEFAULT_PROMPT_CACHE);
		tiers.set(TIERS);
	});

	afterEach(() => page.close(context));

	const Anthropic = builtInKindOf("anthropic")!;
	/** The retention row's words now. */
	const retention = () => document.querySelector("[data-providers-cache-retention]")?.textContent ?? "";
	/** The switch's state now. */
	const warm = () => document.querySelector("[data-providers-keep-warm]")?.getAttribute("aria-checked");

	it("changes the retention and turns warming off at once, with Manage", async () => {
		page = await opened(Anthropic, ["manage", "read"]);
		page.render(<ThingPart part="Settings" thing={ids.thing("cached", Anthropic)} workspace={pi} />);
		await waitFor(() => assert.match(retention(), /Cache retention\s*Short \(5 minutes\)/));
		await page.user.click(document.querySelector<HTMLElement>("[data-providers-cache-retention]")!);
		await page.user.click(await page.screen.findByText("Long (1 hour)"));
		await waitFor(() => assert.match(retention(), /Long \(1 hour\)/));
		assert.equal(warm(), "true");
		await page.user.click(document.querySelector<HTMLElement>("[data-providers-keep-warm]")!);
		await waitFor(() => assert.equal(warm(), "false"));
		assert.deepEqual(
			page.log.calls.map(({ method, args }) => [method, args]),
			[
				["setPromptCache", { retention: "long" }],
				["setPromptCache", { warm: false }],
			],
		);
		assert.deepEqual(page.errors, []);
	});

	it("shows them unchangeable without Manage", async () => {
		promptCache.set({ retention: "long", warm: false });
		page = await opened(Anthropic, ["read"]);
		page.render(<ThingPart part="Settings" thing={ids.thing("cached", Anthropic)} workspace={pi} />);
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
		assert.deepEqual(page.errors, []);
	});

	it("shows them once the provider's models have tiers, and none while they have none, whatever its kind", async () => {
		const OpenAI = builtInKindOf("openai")!;
		tiers.set([]);
		page = await opened(OpenAI, ["manage", "read"]);
		page.render(<ThingPart part="Settings" thing={ids.thing("cached", OpenAI)} workspace={pi} />);
		await waitFor(() => assert.ok(document.querySelector("[data-providers-settings]") !== null));
		assert.ok(page.screen.queryByText("Prompt cache") === null, "no Prompt cache row");
		tiers.set([{ retention: "short", seconds: 300 }]);
		await waitFor(() => assert.match(retention(), /Cache retention\s*Short \(5 minutes\)/));
		await page.user.click(document.querySelector<HTMLElement>("[data-providers-cache-retention]")!);
		assert.ok((await page.screen.findAllByText("Long")).length > 0, "a tier no model gives: its name alone");
		tiers.set([]);
		await waitFor(() => assert.ok(page.screen.queryByText("Prompt cache") === null, "gone with the tiers"));
		assert.deepEqual(page.errors, []);
	});
});
