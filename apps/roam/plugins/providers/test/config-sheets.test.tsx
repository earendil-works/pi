// A configurable model provider's configuration in its Settings (`config-sheets.tsx`, `model-provider-settings.tsx`) on
// page stand-ins: Configure shows the address, headers, Bearer header and Edit as JSON, each change one call of its
// setter; without Configure none of it shows; a kept provider's are read only (no change, no JSON editor) though its
// reader holds Configure; the headers sheet shows a plain header's value, an owner's variables and a file's "Set",
// never a file's value; the JSON editor round-trips a custom model's plain headers, refuses a key as typed and saves at
// the revision it opened at; the status line says the last request's problem; a compatible endpoint shows its API. A
// model's sheet shows its values with the catalog's under an override, resets a field, removes a custom model and
// adds one; read only for a kept provider. The Key row says where the key comes from; an owner sets the key value and
// header values in its sheet at the revision they saw; read only for others and for a kept provider.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	allow,
	type Context,
	constant,
	BACKGROUND_CONTEXT as context,
	type JsonValue,
	type KeptFrom,
	type ListOf,
	Pi,
	PluginError,
	type PluginName,
	type Watchable,
} from "@earendil-works/pi-roam/v1";
import type { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import { THINKING_LEVELS } from "@earendil-works/pi-roam/v1/harness";
import { DESKTOP, ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	type StandInCall,
	standIn,
	standInRows,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { componentOf, ThingPart } from "@earendil-works/pi-roam/v1/web";
import { SignInForm, type SignInFormProps } from "@earendil-works/pi-roam/v1/web/auth";
import { fireEvent, waitFor } from "@testing-library/dom";
import {
	builtInKindOf,
	CompatibleKind,
	DEFAULT_PROMPT_CACHE,
	type LoginSourceInfo,
	type ModelFields,
	type ModelInfo,
	type ModelProviderInfo,
	ModelProviderPromptCache,
	type ModelView,
	type PromptCacheTier,
	type ProviderConfigView,
	type RequestProblem,
} from "../contract.ts";
import { BUILT_IN_PROVIDERS, type BuiltInProvider, providerTypeOf } from "../kinds.ts";
import { messages } from "../messages.ts";
import { ModelRows } from "../model-rows.ts";
import { ProviderKeys } from "../own.ts";
import { own } from "./own-ids.ts";

const pi = ids.workspace("pi");
const Anthropic = builtInKindOf("anthropic")!;
const proxy = ids.thing("proxy", Anthropic);
const local = ids.thing("local", CompatibleKind);

/** A value no page may show: a file's header value never leaves the server. */
const SENTINEL = "sk-SENTINEL-4242";

/** A configuration with an address, a plain header, an owner's and a file's, and a custom model with a plain header. */
const VIEW: ProviderConfigView = {
	connection: { baseUrl: "https://proxy.example/anthropic", authHeader: false },
	headers: [
		{ name: "x-team", kind: "plain", value: "core" },
		{ name: "x-token", kind: "config-value", variables: ["PROXY_TOKEN"], command: false },
		{ name: "x-file", kind: "set" },
	],
	models: [{ id: "mine", api: "anthropic-messages", headers: { "x-model": "plain" } }],
	modelOverrides: {},
	problems: [],
	revision: own.revision("r1"),
};

// The view's records are JSON (`unknown` in its schema).
const CONFIG = VIEW as ProviderConfigView & JsonValue;

let refusal: string | undefined;
const config = standInValue<ProviderConfigView & JsonValue>(CONFIG);
const problem = standInValue<RequestProblem>(null);
const source = standInValue<LoginSourceInfo>({ kind: "stored" });

/** Signed in with an API key, its models listed. */
const info = (providerName: string): ModelProviderInfo => ({
	providerType: own.providerType("anthropic"),
	providerName,
	method: "api_key",
	status: "signedIn",
	catalog: { kind: "listed" },
});

/** Kept from this Pi's models.json. */
const KEPT: KeptFrom = { keeper: "pi.providers" as PluginName, layer: "pi", file: "models.json" };

/** A configurable kind's members on stand-ins: `config` and `problem` the case's (`watched`), calls answered by the case. */
function members(
	watched: {
		readonly config: Watchable<ProviderConfigView & JsonValue>;
		readonly problem: Watchable<RequestProblem>;
		readonly source: Watchable<LoginSourceInfo>;
		readonly models: Watchable<ListOf<ModelInfo>>;
	},
	answer: (method: string, args: unknown, context: Context) => Promise<never>,
	name: string,
) {
	/** The case's answer to `method`. */
	const call = (method: string) => (args: unknown, ctx: Context) => answer(method, args, ctx);
	return {
		info: constant(info(name)),
		models: watched.models,
		source: watched.source,
		modelsRefreshedAt: constant({ kind: "none" as const }),
		promptCache: constant(DEFAULT_PROMPT_CACHE),
		problem: watched.problem,
		config: () => watched.config,
		authorize: call("authorize"),
		signInAgain: call("signInAgain"),
		refreshModels: call("refreshModels"),
		setPromptCache: call("setPromptCache"),
		model: call("model"),
		setConnection: call("setConnection"),
		setHeader: call("setHeader"),
		setModel: call("setModel"),
		setOverride: call("setOverride"),
		replaceConfig: call("replaceConfig"),
		signInAt: call("signInAt"),
	};
}

let page: PageStandIns | undefined;

afterEach(async () => {
	await page?.close(context);
	page = undefined;
	refusal = undefined;
	config.set(CONFIG);
	problem.set(null);
	source.set({ kind: "stored" });
	models.set([]);
});

/** No models. */
const models = standInRows("models", ModelRows, []);

/** No prompt cache tiers: `ModelProviderPromptCache` as the server derives it for models without any. */
const NO_TIERS: StandIn = {
	serve: (host) =>
		host.serve(ModelProviderPromptCache, () => ({ tiers: constant<PromptCacheTier[]>([]) }), {
			admit: () => constant(allow({})),
		}),
};

/** Owners' key values: Anna's key value and header value as `values` answers them; each set recorded and answered. */
const KEYS: StandIn = {
	serve: (host, calls) =>
		host.serve(
			ProviderKeys,
			() => {
				/** Records the call `method` with `args`. */
				const record = (method: string, args: unknown) =>
					calls.record({ contract: ProviderKeys.name, params: {}, method, args });
				return {
					values: async (args) => {
						record("values", args);
						if (refusal === "values")
							throw new PluginError("pi.providers.config-stale", "providers: read refused", {
								message: messages.message("changedMeanwhile"),
							});
						return { key: "$OLD_KEY", headers: { "x-token": "!cat token" } };
					},
					setKey: async (args) => {
						record("setKey", args);
						return { revision: own.revision("r-key") };
					},
					setHeader: async (args) => {
						record("setHeader", args);
						return { revision: own.revision("r-header") };
					},
				};
			},
			{ admit: () => constant(allow({})) },
		),
};

/** The case's values as a stand-in's object `self` follows them. */
function watched(self: Parameters<Parameters<typeof standIn>[1]>[0]["self"]) {
	return {
		config: config.watch(self),
		problem: problem.watch(self),
		source: source.watch(self),
		models: models.list(self, "models").value,
	};
}

/** The page with Anthropic's `proxy` and the compatible `local`, the reader's ticks `ticks`, `proxy` kept or not. */
async function opened(ticks: string[], kept: KeptFrom | null = null, owner = false): Promise<PageStandIns> {
	page = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna", owner },
			tree: {
				workspace: pi,
				kind: Pi.name,
				name: "Root",
				things: [
					{ thing: proxy, kind: Anthropic.name, name: "Proxy", ticks, ...(kept === null ? {} : { kept }) },
					{ thing: local, kind: CompatibleKind.name, name: "Local", ticks },
				],
			},
			builtIns: ["things", "mentions", "transcript", "preferences", "providers"],
			viewport: DESKTOP,
			components: [componentOf(SignInForm, FinishedSignIn)],
			serve: [
				models,
				NO_TIERS,
				KEYS,
				standIn(Anthropic, ({ self, answer }) => members(watched(self), answer, "Anthropic")),
				standIn(CompatibleKind, ({ self, answer }) => members(watched(self), answer, "Compatible endpoint")),
			],
			// Every setter answers the configuration as it is.
			answers: (call: StandInCall) => {
				if (call.method === refusal)
					throw new PluginError("pi.providers.config-stale", "providers: refused", {
						message: messages.message("configStale"),
					});
				return call.method === "signInAt"
					? null
					: call.method === "model"
						? viewOf(call.args)
						: call.method.startsWith("set") || call.method === "replaceConfig"
							? config.value
							: undefined;
			},
		},
		context,
	);
	return page;
}

/** The sign-in form's stand-in: a press that hands a finished attempt on (the form is Auth's). */
function FinishedSignIn({ label, onDone }: SignInFormProps) {
	return (
		<button data-finished-sign-in="" onClick={() => onDone("attempt-1" as AttemptId)} type="button">
			{label} (Finish)
		</button>
	);
}

/** A model's fields, as the sheet shows them. */
const FIELDS = (contextWindow: number): ModelFields => ({
	name: "Sonnet",
	api: "anthropic-messages",
	reasoning: true,
	input: ["text"],
	contextWindow,
	maxTokens: 64000,
	cost: {},
});

/** `model`'s view: Sonnet overridden to 500000 tokens over its catalog's 200000; any other a custom model. */
function viewOf(args: unknown): ModelView {
	const { model } = args as { readonly model: string };
	if (model === "sonnet") return { effective: FIELDS(500000), catalog: FIELDS(200000), custom: false };
	// Reasoning overridden off, over the catalog's on.
	if (model === "pinned")
		return { effective: { ...FIELDS(200000), reasoning: false }, catalog: FIELDS(200000), custom: false };
	return { effective: { ...FIELDS(32000), name: "Mine" }, catalog: null, custom: true };
}

/** A model's summary. */
const summary = (model: string, name: string): ModelInfo => ({
	model: own.model(model),
	name,
	reasoning: true,
	thinkingLevels: [...THINKING_LEVELS],
	contextWindow: 1000,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
});

/** The Settings part and status line of `thing`. */
function Provider({ thing }: { readonly thing: typeof proxy | typeof local }) {
	return (
		<>
			<ThingPart part="Status" thing={thing} workspace={pi} />
			<ThingPart part="Settings" thing={thing} workspace={pi} />
		</>
	);
}

/** The calls of `method` the page made, their arguments. */
const callsOf = (method: string) => page!.log.calls.filter((call) => call.method === method).map(({ args }) => args);

/** The element `selector` finds, once it shows. */
const shown = (selector: string) =>
	waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} shows`);
		return found;
	});

describe("built-in Settings registrations", () => {
	it("keeps Models above sign-in across the provider list and respects fixed gateway routes", async () => {
		const providers: readonly BuiltInProvider[] = BUILT_IN_PROVIDERS;
		const variants = providers.map((provider) => {
			const kind = builtInKindOf(provider.providerType)!;
			return { kind, provider, thing: ids.thing(provider.providerType, kind) };
		});
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: Pi.name,
					name: "Root",
					things: variants.map(({ kind, provider, thing }) => ({
						thing,
						kind: kind.name,
						name: provider.name,
						ticks: ["read", "manage", "configure", "signIn"],
					})),
				},
				builtIns: ["things", "mentions", "transcript", "preferences", "providers"],
				components: [componentOf(SignInForm, FinishedSignIn)],
				serve: [
					models,
					NO_TIERS,
					...variants.map(({ kind, provider }) =>
						standIn(kind, ({ self, answer }) => ({
							...members(watched(self), answer, provider.name),
							info: constant<ModelProviderInfo>({
								...info(provider.name),
								providerType: providerTypeOf(provider),
								method: provider.apiKey === undefined ? "oauth" : "api_key",
								status: "signInAgain",
							}),
							modelsRefreshedAt: constant({
								kind: provider.providerType === "radius" ? ("none" as const) : ("never" as const),
							}),
						})),
					),
				],
			},
			context,
		);
		page.render(
			<div>
				{variants.map(({ thing }) => (
					<div key={thing} data-variant={thing}>
						<Provider thing={thing} />
					</div>
				))}
			</div>,
		);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-finished-sign-in]").length, variants.length));
		for (const { thing, provider } of variants) {
			const rows = await shown(`[data-variant="${thing}"]`);
			assert.match(rows.textContent ?? "", /Sign-in required.*Models.*Sign in again/, provider.name);
			assert.equal(
				rows.querySelector("[data-providers-refresh-models]") !== null,
				provider.providerType !== "radius",
				provider.name,
			);
			assert.equal(
				rows.querySelector("[data-providers-address-field]") !== null,
				provider.providerType !== "radius",
				provider.name,
			);
			assert.ok(rows.querySelector("[data-providers-api-pick]") === null);
		}
		assert.deepEqual(page.errors, []);
	});
});

describe("a provider's configuration", () => {
	it("opens the connection by default when a configuration problem arrives", async () => {
		const p = await opened(["read", "configure"]);
		p.render(<Provider thing={proxy} />);
		const trigger = await shown("[data-providers-advanced]");
		assert.equal(trigger.getAttribute("aria-expanded"), "false");
		config.set({
			...VIEW,
			problems: [{ at: "baseUrl", message: messages.message("checkAddress") }],
		} as ProviderConfigView & JsonValue);
		await waitFor(() => assert.equal(trigger.getAttribute("aria-expanded"), "true"));
		await p.user.click(trigger);
		assert.equal(trigger.getAttribute("aria-expanded"), "false");
	});
	it("shows Configure its rows, each change one call of its setter", async () => {
		const p = await opened(["read", "manage", "configure"]);
		p.render(<Provider thing={proxy} />);
		assert.equal((await shown("[data-providers-config]")).dataset.providersConfig, "configure");
		await p.user.click(await shown("[data-providers-advanced]"));
		const field = (await shown("[data-providers-address-field]")) as HTMLInputElement;
		await p.user.clear(field);
		await p.user.type(field, "https://other.example");
		await p.user.click(await shown("[data-providers-advanced]"));
		await p.user.click(await shown("[data-providers-advanced]"));
		assert.equal(field.value, "https://other.example");
		assert.deepEqual(callsOf("setConnection"), []);
		await p.user.click(await shown("[data-providers-address-save]"));
		await waitFor(() => assert.deepEqual(callsOf("setConnection"), [{ baseUrl: "https://other.example" }]));
		await p.user.click(await shown("[data-providers-bearer]"));
		await waitFor(() => assert.deepEqual(callsOf("setConnection").at(-1), { authHeader: true }));
		assert.deepEqual(p.errors, []);
	});

	it("shows nothing of it without Configure", async () => {
		const p = await opened(["read", "manage"]);
		p.render(<Provider thing={proxy} />);
		await p.screen.findByText("Models");
		assert.ok(document.querySelector("[data-providers-config]") === null, "no configuration rows");
		assert.deepEqual(p.errors, []);
	});

	it("is read only for a kept provider, though its reader holds Configure", async () => {
		const p = await opened(["read", "manage", "configure"], KEPT);
		p.render(<Provider thing={proxy} />);
		assert.equal((await shown("[data-providers-config]")).dataset.providersConfig, "read");
		assert.ok(document.querySelector("[data-providers-json-open]") === null, "no JSON editor");
		await p.user.click(await shown("[data-providers-advanced]"));
		assert.ok(document.querySelector("[data-providers-address-field]") === null, "the address opens nothing");
		assert.deepEqual(p.log.calls, []);
		assert.deepEqual(p.errors, []);
	});
});

describe("the headers sheet", () => {
	it("submits a name and value together and keeps both through refusal", async () => {
		const p = await opened(["read", "configure"]);
		p.render(<Provider thing={proxy} />);
		await p.user.click(await shown("[data-providers-advanced]"));
		await p.user.click(await shown("[data-providers-headers-open]"));
		const name = await shown("[data-providers-header-name]");
		const value = await shown("[data-providers-header-value]");
		await p.user.type(name, "x-team");
		await p.user.type(value, "build");
		assert.deepEqual(callsOf("setHeader"), []);
		refusal = "setHeader";
		await p.user.keyboard("{Enter}");
		await p.screen.findByText("This model's configuration changed meanwhile. Try again.");
		assert.equal((name as HTMLInputElement).value, "x-team");
		assert.equal((value as HTMLInputElement).value, "build");
		refusal = undefined;
		await p.user.click(await shown("[data-providers-header-save]"));
		const pair = { name: "x-team", value: "build" };
		await waitFor(() => assert.deepEqual(callsOf("setHeader"), [pair, pair]));
		await waitFor(() => assert.equal((value as HTMLInputElement).value, ""));
		assert.deepEqual(p.errors, []);
	});
	it("shows a plain header's value, an owner's variables and a file's Set, never a file's value", async () => {
		const p = await opened(["read", "configure"]);
		p.render(<Provider thing={proxy} />);
		await p.user.click(await shown("[data-providers-advanced]"));
		await p.user.click(await shown("[data-providers-headers-open]"));
		assert.match((await shown('[data-providers-header="x-team"]')).textContent ?? "", /core/);
		assert.match((await shown('[data-providers-header="x-token"]')).textContent ?? "", /From \$PROXY_TOKEN/);
		assert.match((await shown('[data-providers-header="x-file"]')).textContent ?? "", /Set$/);
		assert.equal(document.body.textContent?.includes(SENTINEL), false);
		await p.user.click(await shown('[data-providers-header="x-team"]'));
		assert.ok((await shown("[data-providers-header-save]")).matches(":disabled"));
		await p.user.click(await shown("[data-providers-header-remove]"));
		assert.deepEqual(callsOf("setHeader"), []);
		await p.user.click(await shown("[data-things-confirm-go]"));
		await waitFor(() => assert.deepEqual(callsOf("setHeader"), [{ name: "x-team", value: null }]));
		assert.deepEqual(p.errors, []);
	});
});

describe("Edit as JSON", () => {
	it("round-trips a custom model's plain headers and saves at the revision it opened at", async () => {
		const p = await opened(["read", "configure"]);
		p.render(<Provider thing={proxy} />);
		await p.user.click(await shown("[data-providers-advanced]"));
		await p.user.click(await shown("[data-providers-json-open]"));
		const field = (await shown("[data-providers-json]")) as HTMLTextAreaElement;
		const entry = JSON.parse(field.value);
		assert.ok((await shown("[data-providers-json-save]")).matches(":disabled"));
		fireEvent.change(field, { target: { value: "{" } });
		await shown("[data-providers-json-problem]");
		assert.deepEqual(callsOf("replaceConfig"), []);
		assert.deepEqual(entry.models, VIEW.models, "a model's plain headers are in the text");
		assert.equal(entry.headers, undefined, "the provider's headers have rows of their own");
		fireEvent.change(field, { target: { value: JSON.stringify({ ...entry, apiKey: SENTINEL }) } });
		await shown("[data-providers-json-problem]");
		assert.equal((document.querySelector("[data-providers-json-save]") as HTMLButtonElement).disabled, true);
		fireEvent.change(field, { target: { value: JSON.stringify({ ...entry, baseUrl: "https://b.example" }) } });
		await waitFor(() => assert.ok(document.querySelector("[data-providers-json-problem]") === null, "fits"));
		await p.user.click(await shown("[data-providers-json-save]"));
		await waitFor(() =>
			assert.deepEqual(callsOf("replaceConfig"), [
				{ config: { ...entry, baseUrl: "https://b.example" }, revision: "r1" },
			]),
		);
		assert.deepEqual(p.errors, []);
	});
});

describe("the status line", () => {
	it("says what the last request met resolving the key", async () => {
		const p = await opened(["read"]);
		p.render(<Provider thing={proxy} />);
		await p.screen.findByText(/Signed in/);
		problem.set({ in: "key", kind: "missing", variables: ["ANTHROPIC_KEY"] });
		await p.screen.findByText("The key uses $ANTHROPIC_KEY, which isn't set in the login shell.");
		assert.deepEqual(p.errors, []);
	});
});

describe("a compatible endpoint", () => {
	it("follows remote changes after both parts of the connection were reverted", async () => {
		const initial = { baseUrl: "http://localhost:11434/v1", api: "openai-completions" };
		config.set({ ...VIEW, connection: initial } as ProviderConfigView & JsonValue);
		const p = await opened(["read", "configure"]);
		p.render(<Provider thing={local} />);
		const field = (await shown("[data-providers-address-field]")) as HTMLInputElement;
		await p.user.type(field, "test{Backspace}{Backspace}{Backspace}{Backspace}");
		for (const api of ["openai-responses", initial.api]) {
			await p.user.click(await shown("[data-providers-api-pick] [role=combobox]"));
			await p.user.click(await shown(`[data-open] [data-pick-option="${api}"]`));
		}
		const save = await shown("[data-providers-address-save]");
		assert.ok(save.matches(":disabled"));
		const remote = { baseUrl: "https://other.example/v1", api: "anthropic-messages" };
		config.set({ ...VIEW, connection: remote, revision: own.revision("r2") } as ProviderConfigView & JsonValue);
		await waitFor(() => assert.equal(field.value, remote.baseUrl));
		await shown('[data-providers-api-pick="anthropic-messages"]');
		assert.ok(save.matches(":disabled"));
		await p.user.type(field, "{Enter}");
		assert.deepEqual(callsOf("setConnection"), []);
		assert.deepEqual(p.errors, []);
	});

	it("saves address and API together, only after validation, retrying a refused draft", async () => {
		config.set({
			...VIEW,
			connection: { baseUrl: "http://localhost:11434/v1", api: "openai-completions" },
		} as ProviderConfigView & JsonValue);
		const p = await opened(["read", "configure"]);
		p.render(<Provider thing={local} />);
		assert.equal((await shown("[data-providers-advanced]")).getAttribute("aria-expanded"), "true");
		const save = await shown("[data-providers-address-save]");
		assert.ok(save.matches(":disabled"));
		const field = await shown("[data-providers-address-field]");
		await p.user.clear(field);
		await p.user.click(await shown("[data-providers-api-pick] [role=combobox]"));
		await p.user.click(await shown('[data-open] [data-pick-option="openai-responses"]'));
		assert.ok(save.matches(":disabled"));
		assert.deepEqual(callsOf("setConnection"), []);
		refusal = "setConnection";
		await p.user.type(field, "http://localhost:8080/v1{Enter}");
		await p.screen.findByText("This model's configuration changed meanwhile. Try again.");
		assert.equal((field as HTMLInputElement).value, "http://localhost:8080/v1");
		refusal = undefined;
		await p.user.click(save);
		const route = { api: "openai-responses", baseUrl: "http://localhost:8080/v1" };
		await waitFor(() => assert.deepEqual(callsOf("setConnection"), [route, route]));
		assert.deepEqual(p.errors, []);
	});
});

describe("a model's sheet", () => {
	it("returns from detail and Add to the same filtered list on browser Back", async () => {
		models.set([
			summary("sonnet", "Sonnet"),
			...Array.from({ length: 12 }, (_, i) => summary(`other-${i}`, `Other ${i}`)),
		]);
		const p = await opened(["read", "configure"]);
		p.render(<Provider thing={proxy} />);
		const before = p.history.index;
		await p.user.click(await shown("[data-providers-models-open]"));
		const search = (await p.screen.findByLabelText("Search models")) as HTMLInputElement;
		await p.user.type(search, "sonnet");
		await waitFor(() => assert.equal(document.querySelectorAll("[data-providers-model]").length, 1));
		for (const [trigger, inside] of [
			['[data-providers-model="sonnet"]', "[data-providers-model-sheet]"],
			["[data-providers-add-model]", "[data-providers-new-model-id]"],
		] as const) {
			const opener = await shown(trigger);
			await p.user.click(opener);
			await shown(inside);
			assert.equal(p.history.index, before + 1);
			p.back();
			await waitFor(() => assert.ok(document.querySelector("[data-providers-models-sheet]") === null));
			await waitFor(() => assert.ok(document.activeElement === opener));
			assert.ok(search.isConnected);
			assert.equal(search.value, "sonnet");
			assert.equal(document.querySelectorAll("[data-providers-model]").length, 1);
			assert.equal(p.history.index, before);
		}
		await p.user.click(await shown("[data-providers-models-hide]"));
		assert.ok(!search.isConnected);
		assert.deepEqual(p.errors, []);
	});

	it("shows a model's effective values with the catalog's under an override, and resets one field", async () => {
		models.set([summary("sonnet", "Sonnet"), summary("mine", "Mine")]);
		const p = await opened(["read", "configure"]);
		p.render(<Provider thing={proxy} />);
		await p.user.click(await shown("[data-providers-models-open]"));
		await p.user.click(await shown('[data-providers-model="sonnet"]'));
		assert.equal((await shown("[data-providers-model-sheet]")).dataset.providersModelSheet, "catalog");
		await p.screen.findByText("Default: 200000");
		const field = await shown('[data-providers-model-field="contextWindow"]');
		await p.user.clear(field);
		await p.user.type(field, "200000{Enter}");
		await waitFor(() => assert.equal(callsOf("setOverride").length, 1));
		await p.user.click(await shown('[data-providers-model-reset="contextWindow"]'));
		await waitFor(() =>
			assert.deepEqual(callsOf("setOverride"), [
				{ model: "sonnet", patch: { contextWindow: null } },
				{ model: "sonnet", patch: { contextWindow: null } },
			]),
		);
		assert.deepEqual(p.errors, []);
	});

	it("keeps an invalid or refused limit, saves on retry and still commits Name on Enter", async () => {
		models.set([summary("sonnet", "Sonnet")]);
		const p = await opened(["read", "configure"]);
		p.render(<Provider thing={proxy} />);
		await p.user.click(await shown("[data-providers-models-open]"));
		await p.user.click(await shown('[data-providers-model="sonnet"]'));
		const limit = await shown('[data-providers-model-field="maxTokens"]');
		await p.user.clear(limit);
		await p.user.type(limit, "-3{Enter}");
		await p.screen.findByText("Enter a whole number above 0.");
		assert.deepEqual(callsOf("setOverride"), []);
		await p.user.clear(limit);
		refusal = "setOverride";
		await p.user.type(limit, "100{Enter}");
		await p.screen.findByText("This model's configuration changed meanwhile. Try again.");
		assert.equal((limit as HTMLInputElement).value, "100");
		refusal = undefined;
		await p.user.click(await shown('[data-providers-model-save="maxTokens"]'));
		const name = await shown('[data-providers-model-field="name"]');
		await p.user.clear(name);
		await p.user.keyboard("{Enter}");
		await p.screen.findByText("Enter a name.");
		assert.equal(callsOf("setOverride").length, 2);
		await p.user.type(name, "S{Enter}");
		const patch = { model: "sonnet", patch: { maxTokens: 100 } };
		await waitFor(() =>
			assert.deepEqual(callsOf("setOverride"), [patch, patch, { model: "sonnet", patch: { name: "S" } }]),
		);
		assert.deepEqual(p.errors, []);
	});

	it("removes a custom model, and adds one", async () => {
		models.set([summary("sonnet", "Sonnet"), summary("mine", "Mine")]);
		const p = await opened(["read", "configure"]);
		p.render(<Provider thing={proxy} />);
		await p.user.click(await shown("[data-providers-models-open]"));
		await p.user.click(await shown('[data-providers-model="mine"]'));
		await p.screen.findByText("Added by hand, not from the provider's catalog.");
		await p.user.click(await shown("[data-providers-model-remove]"));
		assert.deepEqual(callsOf("setModel"), []);
		await p.user.click(await shown("[data-things-confirm-go]"));
		await waitFor(() => assert.deepEqual(callsOf("setModel"), [{ model: "mine", definition: null }]));
		await waitFor(() => assert.ok(document.querySelector("[data-providers-model-sheet]") === null));
		await p.user.click(await shown("[data-providers-add-model]"));
		await p.user.type(await shown("[data-providers-new-model-id]"), "qwen");
		await p.user.click(await shown("[data-providers-new-model-add]"));
		await waitFor(() =>
			assert.deepEqual(callsOf("setModel").at(-1), { model: "qwen", definition: { id: "qwen", reasoning: false } }),
		);
		assert.deepEqual(p.errors, []);
	});

	it("is read only for a kept provider: no Reset, no Add model", async () => {
		models.set([summary("sonnet", "Sonnet")]);
		const p = await opened(["read", "configure"], KEPT);
		p.render(<Provider thing={proxy} />);
		await p.user.click(await shown("[data-providers-models-open]"));
		assert.ok(document.querySelector("[data-providers-add-model]") === null, "no Add model");
		await p.user.click(await shown('[data-providers-model="sonnet"]'));
		await p.screen.findByText("Default: 200000");
		assert.ok(document.querySelector("[data-providers-model-reset]") === null, "no Reset");
		assert.deepEqual(callsOf("setOverride"), []);
		assert.deepEqual(p.errors, []);
	});
});

describe("Edit as JSON over a change made meanwhile", () => {
	// A reviewer's reproduction: the draft was saved at the revision now, silently over another edit.
	it("saves at the revision it opened at, so the server refuses it", async () => {
		const p = await opened(["read", "configure"]);
		p.render(<Provider thing={proxy} />);
		await p.user.click(await shown("[data-providers-advanced]"));
		await p.user.click(await shown("[data-providers-json-open]"));
		fireEvent.change(await shown("[data-providers-json]"), { target: { value: "{}" } });
		config.set({
			...VIEW,
			connection: { baseUrl: "https://replacement.example" },
			revision: own.revision("r2"),
		} as ProviderConfigView & JsonValue);
		await shown('[data-providers-address="https://replacement.example"]');
		await p.user.click(await shown("[data-providers-json-save]"));
		await waitFor(() => assert.equal(callsOf("replaceConfig").length, 1));
		assert.equal((callsOf("replaceConfig")[0] as { readonly revision: string }).revision, "r1");
		assert.deepEqual(p.errors, []);
	});
});

describe("the sign-in row", () => {
	it("signs in at the configuration's revision the person saw", async () => {
		const p = await opened(["read", "manage", "configure", "signIn"]);
		p.render(<Provider thing={proxy} />);
		await p.user.click(await p.screen.findByRole("button", { name: "Sign in again (Finish)" }));
		await waitFor(() => assert.deepEqual(callsOf("signInAt"), [{ attempt: "attempt-1", revision: "r1" }]));
		assert.deepEqual(callsOf("signInAgain"), []);
	});

	it("is not offered while a file gives the key", async () => {
		source.set({ kind: "config-value", where: "file", variables: [], command: false });
		const p = await opened(["read", "manage", "configure", "signIn"], KEPT);
		p.render(<Provider thing={proxy} />);
		await shown("[data-providers-config]");
		assert.ok(document.querySelector("[data-providers-sign-in-again]") === null, "no sign-in");
		assert.deepEqual(p.errors, []);
	});
});

describe("the Key row", () => {
	it("says where the key comes from, never a value; read only for anyone but an owner", async () => {
		source.set({ kind: "config-value", where: "app", variables: ["PROXY_KEY"], command: false });
		const p = await opened(["read", "configure"]);
		p.render(<Provider thing={proxy} />);
		assert.match((await shown('[data-providers-key="config-value"]')).textContent ?? "", /From \$PROXY_KEY/);
		await p.user.click(await shown("[data-providers-key]"));
		assert.ok(document.querySelector("[data-providers-key-sheet]") === null, "no sheet for a non-owner");
		assert.deepEqual(p.errors, []);
	});

	it("retries a failed read after either committed write without resending it or adopting a remote revision", async () => {
		const p = await opened(["read", "configure"], null, true);
		p.render(<Provider thing={proxy} />);
		await p.user.click(await shown("[data-providers-key-opens]"));
		const key = await shown("[data-providers-key-value]");
		const retry = async () => {
			await p.screen.findByText("Saved, but the updated values couldn't be loaded.");
			assert.ok(p.screen.queryByRole("button", { name: "Save" }) === null);
			refusal = undefined;
			await p.user.click(await p.screen.findByRole("button", { name: "Reload values" }));
			await waitFor(() =>
				assert.ok(p.screen.queryByText("Saved, but the updated values couldn't be loaded.") === null),
			);
			await waitFor(() => assert.ok(key.closest("[inert], [hidden]") === null));
		};
		refusal = "values";
		await p.user.clear(key);
		await p.user.type(key, "$NEW_KEY{Enter}");
		config.set({ ...VIEW, revision: own.revision("elsewhere") } as ProviderConfigView & JsonValue);
		await retry();
		assert.deepEqual(callsOf("setKey"), [{ provider: "proxy", value: "$NEW_KEY", revision: "r1" }]);
		refusal = "values";
		await p.user.type(await shown("[data-providers-header-value-name]"), "x-other");
		await p.user.type(await shown("[data-providers-header-value-text]"), "$TOKEN{Enter}");
		await retry();
		assert.deepEqual(callsOf("setHeader"), [
			{ provider: "proxy", name: "x-other", value: "$TOKEN", revision: "r-key" },
		]);
		await p.user.clear(key);
		await p.user.type(key, "$FINAL{Enter}");
		await waitFor(() =>
			assert.deepEqual(callsOf("setKey"), [
				{ provider: "proxy", value: "$NEW_KEY", revision: "r1" },
				{ provider: "proxy", value: "$FINAL", revision: "r-header" },
			]),
		);
		assert.deepEqual(p.errors, []);
	});

	it("lets an owner set the key value and a header value at the revision they saw", async () => {
		const p = await opened(["read", "configure"], null, true);
		p.render(<Provider thing={proxy} />);
		await p.user.click(await shown("[data-providers-key-opens]"));
		const field = (await shown("[data-providers-key-value]")) as HTMLInputElement;
		await waitFor(() => assert.equal(field.value, "$OLD_KEY"));
		await p.user.clear(field);
		await p.user.type(field, "!pass anthropic");
		await p.user.keyboard("{Enter}");
		await waitFor(() =>
			assert.deepEqual(callsOf("setKey"), [{ provider: "proxy", value: "!pass anthropic", revision: "r1" }]),
		);
		await p.user.click(await shown('[data-providers-header-value-row="x-token"]'));
		await p.user.click(await shown("[data-providers-header-value-remove]"));
		await p.user.click(await shown("[data-things-confirm-go]"));
		await waitFor(() =>
			assert.deepEqual(callsOf("setHeader"), [
				{ provider: "proxy", name: "x-token", value: null, revision: "r-key" },
			]),
		);
		assert.deepEqual(p.errors, []);
	});

	it("opens nothing for a kept provider, even to an owner", async () => {
		source.set({ kind: "config-value", where: "file", variables: [], command: true });
		const p = await opened(["read", "configure"], KEPT, true);
		p.render(<Provider thing={proxy} />);
		assert.match((await shown("[data-providers-key]")).textContent ?? "", /From a command \(models\.json\)/);
		await p.user.click(await shown("[data-providers-key]"));
		assert.ok(document.querySelector("[data-providers-key-sheet]") === null, "no sheet");
		assert.deepEqual(callsOf("values"), []);
		assert.deepEqual(p.errors, []);
	});
});

describe("the Key sheet over a change made elsewhere", () => {
	// Reviewers' reproduction: an open sheet saved its draft at the configuration's revision now, over another's change.
	it("saves at the revision its values were read at, so the server refuses it", async () => {
		const p = await opened(["read", "configure"], null, true);
		p.render(<Provider thing={proxy} />);
		await p.user.click(await shown("[data-providers-key-opens]"));
		const field = (await shown("[data-providers-key-value]")) as HTMLInputElement;
		await waitFor(() => assert.equal(field.value, "$OLD_KEY"));
		config.set({ ...VIEW, revision: own.revision("r2") } as ProviderConfigView & JsonValue);
		await waitFor(() => assert.equal(document.querySelector("[data-providers-json-open]") !== null, true));
		await p.user.clear(field);
		await p.user.type(field, "$FOR_FIRST_ROUTE");
		await p.user.click(await shown("[data-providers-key-save]"));
		await waitFor(() => assert.equal(callsOf("setKey").length, 1));
		assert.equal((callsOf("setKey")[0] as { readonly revision: string }).revision, "r1");
		assert.deepEqual(p.errors, []);
	});
});

describe("the model sheet's later cases", () => {
	// A reviewer's reproduction: a compatible endpoint's first model named an API, a route of its own, and dropped the key.
	for (const api of ["openai-completions", "anthropic-messages"]) {
		it(`adds a model that inherits the endpoint's API when none is chosen (${api})`, async () => {
			config.set({
				...VIEW,
				models: [],
				connection: { baseUrl: "http://localhost:11434/v1", api },
			} as ProviderConfigView & JsonValue);
			const p = await opened(["read", "configure"]);
			p.render(<Provider thing={local} />);
			await shown(`[data-providers-api="${api}"]`);
			await p.user.click(await shown("[data-providers-models-open]"));
			await p.user.click(await shown("[data-providers-add-model]"));
			await p.user.type(await shown("[data-providers-new-model-id]"), "qwen");
			await p.user.click(await shown("[data-providers-new-model-add]"));
			await waitFor(() => assert.equal(callsOf("setModel").length, 1));
			assert.deepEqual(callsOf("setModel"), [{ model: "qwen", definition: { id: "qwen", reasoning: false } }]);
			assert.deepEqual(p.errors, []);
		});
	}

	it("submits a model's prices and capabilities, and holds Add for a number that isn't one", async () => {
		const p = await opened(["read", "configure"]);
		p.render(<Provider thing={proxy} />);
		await p.user.click(await shown("[data-providers-models-open]"));
		await p.user.click(await shown("[data-providers-add-model]"));
		await p.user.type(await shown("[data-providers-new-model-id]"), "mine2");
		await p.user.type(await shown('[data-providers-new-model-number="contextWindow"]'), "lots");
		assert.equal((document.querySelector("[data-providers-new-model-add]") as HTMLButtonElement).disabled, true);
		await p.user.clear(await shown('[data-providers-new-model-number="contextWindow"]'));
		await p.user.type(await shown('[data-providers-new-model-number="contextWindow"]'), "32000");
		await p.user.type(await shown('[data-providers-new-model-number="input"]'), "0.5");
		await p.user.click(await p.screen.findByRole("checkbox", { name: "Reasoning" }));
		await p.user.click(await p.screen.findByRole("checkbox", { name: "Takes images" }));
		assert.deepEqual(callsOf("setModel"), []);
		await p.user.click(await shown("[data-providers-new-model-add]"));
		await waitFor(() => assert.equal(callsOf("setModel").length, 1));
		assert.deepEqual(callsOf("setModel"), [
			{
				model: "mine2",
				definition: {
					id: "mine2",
					contextWindow: 32000,
					reasoning: true,
					input: ["text", "image"],
					cost: { input: 0.5, output: 0, cacheRead: 0, cacheWrite: 0 },
				},
			},
		]);
	});

	// A reviewer's reproduction: switching reasoning back to the catalog's value pinned an override equal to it.
	it("resets a reasoning override to the catalog's value: switched back, or with its Reset", async () => {
		models.set([summary("pinned", "Pinned")]);
		const p = await opened(["read", "configure"]);
		p.render(<Provider thing={proxy} />);
		await p.user.click(await shown("[data-providers-models-open]"));
		await p.user.click(await shown('[data-providers-model="pinned"]'));
		await p.screen.findByText("Default: true");
		await p.user.click(await shown("[data-providers-model-reasoning]"));
		await waitFor(() => assert.deepEqual(callsOf("setOverride"), [{ model: "pinned", patch: { reasoning: null } }]));
		await p.user.click(await shown('[data-providers-model-reset="reasoning"]'));
		await waitFor(() => assert.equal(callsOf("setOverride").length, 2));
		assert.deepEqual(callsOf("setOverride")[1], { model: "pinned", patch: { reasoning: null } });
		assert.deepEqual(p.errors, []);
	});
});
