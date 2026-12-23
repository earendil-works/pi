// A configurable model provider's configuration in its Settings (`config-sheets.tsx`, `model-provider-settings.tsx`) on
// real providers a person made (`provider-case.node.ts`): Configure shows the address, headers, Bearer header and Edit as
// JSON, each change one call of its setter; without Configure none of it shows; a kept provider's (the Pi's models.json)
// are read only (no change, no JSON editor) though its reader holds Configure; the headers sheet shows a plain header's
// value, an owner's variables and a file's "Set", never a file's value; the JSON editor round-trips a custom model's plain
// headers, refuses a key as typed and saves at the revision it opened at; the status line says the last request's
// problem; a compatible endpoint shows its API. A model's sheet shows its values with the catalog's under an override,
// resets a field, removes a custom model and adds one; read only for a kept provider. The Key row says where the key
// comes from; an owner sets the key value and header values in its sheet at the revision they saw; read only for others
// and for a kept provider.
// roam-test: server plugins/providers/test/catalog-service.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type IdOf,
	PluginError,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { componentOf, ThingPart } from "@earendil-works/pi-roam/v1/web";
import { SignInForm, type SignInFormProps } from "@earendil-works/pi-roam/v1/web/auth";
import { waitFor } from "@testing-library/dom";
import { present as shown, worldPage } from "../../../test/world-page.tsx";
import { builtInKindOf, CompatibleKind, type ModelId, type ProviderId } from "../contract.ts";
import { BUILT_IN_PROVIDERS, type BuiltInProvider } from "../kinds.ts";
import { messages } from "../messages.ts";
import { ProviderKeys } from "../own.ts";
import {
	type Configuration,
	configured,
	finishedSignIn,
	modelsJson,
	requested,
	revisionOf,
	signedIn,
	storedUnchecked,
} from "./provider-case.node.ts";

const Anthropic = builtInKindOf("anthropic")!;

/** A model of Anthropic's catalog. */
const SONNET = "claude-sonnet-4-6" as ModelId;

/** A value no page may show: a file's header value never leaves the server. */
const SENTINEL = "sk-SENTINEL-4242";

/** An address, a plain header and a custom model with one: what its Admin set before the case. */
const SET = {
	connection: { baseUrl: "https://proxy.example/anthropic", authHeader: false },
	headers: { "x-team": "core" },
	models: [{ id: "mine", name: "Mine", api: "anthropic-messages", headers: { "x-model": "plain" } }],
} satisfies Configuration;

/** The plugins the providers' page contributes to, and it. */
const PLUGINS = ["things", "mentions", "transcript", "preferences", "providers"];

/** The finished attempt the case's sign-in form hands on. */
let attempt: AttemptId | undefined;

/** The sign-in form's place: a press that hands a finished attempt on (the form is Auth's). */
function FinishedSignIn({ label, onDone }: SignInFormProps) {
	return (
		<button data-finished-sign-in="" onClick={() => onDone(attempt!)} type="button">
			{label} (Finish)
		</button>
	);
}

/** The Settings part and status line of `provider` at `workspace`. */
function Provider({ provider, workspace }: { readonly provider: ProviderId; readonly workspace: WorkspaceId }) {
	return (
		<>
			<ThingPart part="Status" thing={provider} workspace={workspace} />
			<ThingPart part="Settings" thing={provider} workspace={workspace} />
		</>
	);
}

/**
 * The page of provider Proxy (Anthropic unless `kind` says), signed in to with a key, then `set`, drawn once all it asked
 * for is there, for its Admin in Team (`as`: who else); with `file`, instead the one the Pi's models.json keeps in Pi.
 */
async function opened({
	as = "admin",
	kind = Anthropic,
	set = SET,
	unchecked,
	file,
}: {
	readonly as?: "viewer" | "admin" | "owner";
	readonly kind?: { readonly name: typeof Anthropic.name };
	readonly set?: Configuration;
	readonly unchecked?: object;
	readonly file?: object;
} = {}) {
	const { page, provider, workspace } = await worldPage(
		{ as, builtIns: PLUGINS, components: [componentOf(SignInForm, FinishedSignIn)] },
		async ({ pi, team, role, someone }) => {
			if (file !== undefined) {
				if (as !== "owner") await role(pi, as);
				return { provider: await modelsJson({ anthropic: file }, "anthropic"), workspace: pi };
			}
			// Somebody else made it: a maker is its Admin whatever their role.
			const person = await someone("Leo", "admin");
			const provider = await signedIn(kind.name, { workspace: team, person, name: "Proxy" });
			await configured(provider, set);
			if (unchecked !== undefined) await storedUnchecked(provider, unchecked);
			return { provider, workspace: team };
		},
	);
	page.render(<Provider provider={provider} workspace={workspace} />);
	await shown("[data-providers-settings]");
	await page.loaded();
	return { page, provider, workspace };
}

/** The calls of `method` the page made, each its argument. */
const callsOf = (page: ComponentPage, method: string) =>
	page.calls.log.filter((call) => call.method === method).map(({ args }) => args[0]);

/** Whether `selector` finds nothing (asserted). */
const none = (selector: string, message = selector) =>
	assert.ok(document.querySelector(selector) === null, `no ${message}`);

/** Opens the page's part at `selector`. */
async function press(page: ComponentPage, selector: string): Promise<void> {
	await shown(selector);
	// What still arrives moves what is there.
	await page.loaded();
	await page.user.click(await shown(selector));
}

/** Types `text` in place of what the field at `selector` holds. */
async function fill(page: ComponentPage, selector: string, text: string): Promise<HTMLInputElement> {
	const field = (await shown(selector)) as HTMLInputElement;
	await page.user.clear(field);
	await page.user.type(field, text);
	return field;
}

/** The configuration `provider` has on the server, read by who may Configure it. */
async function configOf(
	page: ComponentPage,
	{ provider, workspace }: { readonly provider: ProviderId; readonly workspace: WorkspaceId },
	Kind: typeof Anthropic | typeof CompatibleKind = Anthropic,
) {
	// A provider's id is its thing's, of the kind it was made as.
	const params = { workspace, thing: provider as IdOf<typeof Anthropic> };
	return withTicks(await page.host.get((Kind as typeof Anthropic).contract, params, context), "configure")!;
}

/** The server's refusal of a write over another's, in its words. */
const STALE = "This model's configuration changed meanwhile. Try again.";
const refusal = () =>
	new PluginError("pi.providers.config-stale", "providers: refused", { message: messages.message("configStale") });

describe("built-in Settings registrations", () => {
	it("keeps Models above sign-in across the provider list and respects fixed gateway routes", async () => {
		const every: readonly BuiltInProvider[] = BUILT_IN_PROVIDERS;
		const { page, variants } = await worldPage(
			{ as: "admin", builtIns: PLUGINS, components: [componentOf(SignInForm, FinishedSignIn)] },
			async ({ team, person }) => {
				const variants: { readonly provider: BuiltInProvider; readonly thing: ProviderId }[] = [];
				for (const provider of every) {
					const by = provider.apiKey === undefined ? "oauth" : "key";
					const at = { workspace: team, person, name: provider.name };
					variants.push({ provider, thing: await signedIn(builtInKindOf(provider.providerType)!.name, at, by) });
				}
				return { variants };
			},
		);
		page.render(
			<div>
				{variants.map(({ thing }) => (
					<div data-variant={thing} key={thing}>
						<Provider provider={thing} workspace={page.team} />
					</div>
				))}
			</div>,
		);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-finished-sign-in]").length, every.length));
		await page.loaded();
		for (const { thing, provider } of variants) {
			const rows = await shown(`[data-variant="${thing}"]`);
			assert.match(rows.textContent ?? "", /Signed in.*Models.*Sign in again/, provider.name);
			// A Radius login's too: its gateway's list is a live one.
			assert.ok(rows.querySelector("[data-providers-refresh-models]") !== null, provider.name);
			assert.equal(
				rows.querySelector("[data-providers-address-field]") !== null,
				provider.providerType !== "radius",
				provider.name,
			);
			assert.ok(rows.querySelector("[data-providers-api-pick]") === null);
		}
	});
});

describe("a provider's configuration", () => {
	it("opens the connection by default when its stored configuration has a problem", async () => {
		const { page } = await opened({ unchecked: { baseUrl: 5 } });
		const trigger = await shown("[data-providers-advanced]");
		await waitFor(() => assert.equal(trigger.getAttribute("aria-expanded"), "true"));
		await page.user.click(trigger);
		assert.equal(trigger.getAttribute("aria-expanded"), "false");
	});

	it("shows Configure its rows, each change one call of its setter", async () => {
		const at = await opened();
		const { page } = at;
		assert.equal((await shown("[data-providers-config]")).dataset.providersConfig, "configure");
		assert.equal((await shown("[data-providers-advanced]")).getAttribute("aria-expanded"), "false");
		await press(page, "[data-providers-advanced]");
		const field = await fill(page, "[data-providers-address-field]", "https://other.example");
		await press(page, "[data-providers-advanced]");
		await press(page, "[data-providers-advanced]");
		assert.equal(field.value, "https://other.example");
		assert.deepEqual(callsOf(page, "setConnection"), []);
		await press(page, "[data-providers-address-save]");
		await waitFor(() => assert.deepEqual(callsOf(page, "setConnection"), [{ baseUrl: "https://other.example" }]));
		await page.loaded();
		await press(page, "[data-providers-bearer]");
		await waitFor(() => assert.deepEqual(callsOf(page, "setConnection").at(-1), { authHeader: true }));
		const { config } = await configOf(page, at);
		await waitFor(() =>
			assert.deepEqual(config.value.connection, { baseUrl: "https://other.example", authHeader: true }),
		);
	});

	it("shows nothing of it without Configure", async () => {
		const { page } = await opened({ as: "viewer" });
		await page.screen.findByText("Models");
		none("[data-providers-config]", "configuration rows");
	});

	it("is read only for a kept provider, though its reader holds Configure", async () => {
		const { page } = await opened({ file: { baseUrl: "https://proxy.example/anthropic", apiKey: "sk-file" } });
		assert.equal((await shown("[data-providers-config]")).dataset.providersConfig, "read");
		none("[data-providers-json-open]", "JSON editor");
		await page.loaded();
		await press(page, "[data-providers-advanced]");
		await shown('[data-providers-address="https://proxy.example/anthropic"]');
		none("[data-providers-address-field]", "field: the address opens nothing");
	});
});

describe("the headers sheet", () => {
	it("submits a name and value together and keeps both through refusal", async () => {
		const at = await opened();
		const { page } = at;
		await press(page, "[data-providers-advanced]");
		await press(page, "[data-providers-headers-open]");
		const name = await fill(page, "[data-providers-header-name]", "x-team");
		const value = await fill(page, "[data-providers-header-value]", "build");
		assert.deepEqual(callsOf(page, "setHeader"), []);
		page.calls.refuse(Anthropic.contract, "setHeader", refusal());
		await page.user.keyboard("{Enter}");
		await page.screen.findByText(STALE);
		assert.equal(name.value, "x-team");
		assert.equal(value.value, "build");
		await press(page, "[data-providers-header-save]");
		const pair = { name: "x-team", value: "build" };
		await waitFor(() => assert.deepEqual(callsOf(page, "setHeader"), [pair, pair]));
		await waitFor(() => assert.equal(value.value, ""));
		const { config } = await configOf(page, at);
		await waitFor(() => assert.deepEqual(config.value.headers, [{ name: "x-team", kind: "plain", value: "build" }]));
	});

	it("shows a plain header's value and an owner's variables; a removal asks first", async () => {
		const { page } = await opened({
			as: "owner",
			set: { ...SET, owners: { headers: { "x-token": "Bearer $PROXY_TOKEN" } } },
		});
		await press(page, "[data-providers-advanced]");
		await press(page, "[data-providers-headers-open]");
		assert.match((await shown('[data-providers-header="x-team"]')).textContent ?? "", /core/);
		assert.match((await shown('[data-providers-header="x-token"]')).textContent ?? "", /From \$PROXY_TOKEN/);
		await press(page, '[data-providers-header="x-team"]');
		assert.ok((await shown("[data-providers-header-save]")).matches(":disabled"));
		await press(page, "[data-providers-header-remove]");
		assert.deepEqual(callsOf(page, "setHeader"), []);
		await press(page, "[data-things-confirm-go]");
		await waitFor(() => assert.deepEqual(callsOf(page, "setHeader"), [{ name: "x-team", value: null }]));
		await waitFor(() => none('[data-providers-header="x-team"]', "row of it any more"));
	});

	it("shows a file's header as Set, never its value", async () => {
		const { page } = await opened({ file: { apiKey: "sk-file", headers: { "x-file": SENTINEL } } });
		await press(page, "[data-providers-advanced]");
		await press(page, "[data-providers-headers-open]");
		assert.match((await shown('[data-providers-header="x-file"]')).textContent ?? "", /Set$/);
		await page.loaded();
		assert.equal(document.body.textContent?.includes(SENTINEL), false);
	});
});

describe("Edit as JSON", () => {
	it("round-trips a custom model's plain headers and saves at the revision it opened at", async () => {
		const at = await opened();
		const { page, provider } = at;
		await press(page, "[data-providers-advanced]");
		await press(page, "[data-providers-json-open]");
		const text = "[data-providers-json]";
		const entry = JSON.parse(((await shown(text)) as HTMLTextAreaElement).value);
		assert.ok((await shown("[data-providers-json-save]")).matches(":disabled"));
		await fill(page, text, "{");
		await shown("[data-providers-json-problem]");
		assert.deepEqual(callsOf(page, "replaceConfig"), []);
		assert.deepEqual(entry.models, SET.models, "a model's plain headers are in the text");
		assert.equal(entry.headers, undefined, "the provider's headers have rows of their own");
		await fill(page, text, JSON.stringify({ ...entry, apiKey: SENTINEL }));
		await shown("[data-providers-json-problem]");
		assert.equal((document.querySelector("[data-providers-json-save]") as HTMLButtonElement).disabled, true);
		await fill(page, text, JSON.stringify({ ...entry, baseUrl: "https://b.example" }));
		await waitFor(() => none("[data-providers-json-problem]", "problem: it fits"));
		const revision = await revisionOf(provider);
		await press(page, "[data-providers-json-save]");
		const config = { ...entry, baseUrl: "https://b.example" };
		await waitFor(() => assert.deepEqual(callsOf(page, "replaceConfig"), [{ config, revision }]));
		const now = (await configOf(page, at)).config;
		await waitFor(() => assert.equal(now.value.connection.baseUrl, "https://b.example"));
		assert.deepEqual(now.value.models, SET.models);
	});
});

describe("the status line", () => {
	it("says what the last request met resolving the key", async () => {
		const owners = { key: "$PI_ROAM_TEST_UNSET_KEY" };
		const { page, provider } = await opened({ as: "owner", set: { ...SET, owners } });
		await page.screen.findByText(/Signed in/);
		await requested(provider, Anthropic.name, SONNET);
		await page.screen.findByText("Its key reads $PI_ROAM_TEST_UNSET_KEY, which isn't set in the login shell.");
	});
});

describe("a compatible endpoint", () => {
	/** Where the endpoint is as it is made, and its API. */
	const FIRST = { baseUrl: "http://127.0.0.1:9/v1", api: "openai-completions" };
	/** Picks `api` for the endpoint. */
	const pick = async (page: ComponentPage, api: string) => {
		await press(page, "[data-providers-api-pick] [role=combobox]");
		await press(page, `[data-open] [data-pick-option="${api}"]`);
	};

	it("follows remote changes after both parts of the connection were reverted", async () => {
		const { page, provider } = await opened({ kind: CompatibleKind, set: {} });
		const field = (await shown("[data-providers-address-field]")) as HTMLInputElement;
		await page.user.type(field, "test");
		await page.user.keyboard("{Backspace>4/}");
		assert.equal(field.value, FIRST.baseUrl);
		for (const api of ["openai-responses", FIRST.api]) await pick(page, api);
		const save = await shown("[data-providers-address-save]");
		assert.ok(save.matches(":disabled"));
		const remote = { baseUrl: "https://other.example/v1", api: "anthropic-messages" };
		await configured(provider, { connection: remote });
		await waitFor(() => assert.equal(field.value, remote.baseUrl));
		await shown('[data-providers-api-pick="anthropic-messages"]');
		assert.ok(save.matches(":disabled"));
		field.focus();
		await page.user.keyboard("{Enter}");
		assert.deepEqual(callsOf(page, "setConnection"), []);
	});

	it("saves address and API together, only after validation, retrying a refused draft", async () => {
		const at = await opened({ kind: CompatibleKind, set: {} });
		const { page } = at;
		assert.equal((await shown("[data-providers-advanced]")).getAttribute("aria-expanded"), "true");
		const save = await shown("[data-providers-address-save]");
		assert.ok(save.matches(":disabled"));
		const field = (await shown("[data-providers-address-field]")) as HTMLInputElement;
		await page.user.clear(field);
		await pick(page, "openai-responses");
		assert.ok(save.matches(":disabled"));
		assert.deepEqual(callsOf(page, "setConnection"), []);
		page.calls.refuse(CompatibleKind.contract, "setConnection", refusal());
		await page.user.type(field, "http://localhost:8080/v1");
		await page.user.keyboard("{Enter}");
		await page.screen.findByText(STALE);
		assert.equal(field.value, "http://localhost:8080/v1");
		await page.user.click(save);
		const route = { api: "openai-responses", baseUrl: "http://localhost:8080/v1" };
		await waitFor(() => assert.deepEqual(callsOf(page, "setConnection"), [route, route]));
		const { config } = await configOf(page, at, CompatibleKind);
		await waitFor(() => assert.deepEqual(config.value.connection, route));
	});
});

describe("a model's sheet", () => {
	/** The model catalog's own value of `field` for Sonnet. */
	async function catalogs(at: Awaited<ReturnType<typeof opened>>, field: "contextWindow" | "maxTokens") {
		return (await (await configOf(at.page, at)).model({ model: SONNET }, context))!.catalog![field];
	}

	it("returns from detail and Add to the same filtered list on browser Back", async () => {
		const others = Array.from({ length: 12 }, (_, i) => ({ id: `other-${i}`, name: `Other ${i}` }));
		const { page } = await opened({
			kind: CompatibleKind,
			set: { models: [{ id: "sonnet", name: "Sonnet" }, ...others] },
		});
		const before = navigation.currentEntry!.index;
		await press(page, "[data-providers-models-open]");
		const search = (await page.screen.findByLabelText("Search models")) as HTMLInputElement;
		await page.user.type(search, "sonnet");
		await waitFor(() => assert.equal(document.querySelectorAll("[data-providers-model]").length, 1));
		for (const [trigger, inside] of [
			['[data-providers-model="sonnet"]', "[data-providers-model-sheet]"],
			["[data-providers-add-model]", "[data-providers-new-model-id]"],
		] as const) {
			const opener = await shown(trigger);
			await page.user.click(opener);
			await shown(inside);
			assert.equal(navigation.currentEntry!.index, before + 1);
			history.back();
			await waitFor(() => none("[data-providers-models-sheet]"));
			await waitFor(() => assert.ok(document.activeElement === opener));
			assert.ok(search.isConnected);
			assert.equal(search.value, "sonnet");
			assert.equal(document.querySelectorAll("[data-providers-model]").length, 1);
			assert.equal(navigation.currentEntry!.index, before);
		}
		await press(page, "[data-providers-models-hide]");
		assert.ok(!search.isConnected);
	});

	it("shows a model's effective values with the catalog's under an override, and resets one field", async () => {
		const at = await opened({ set: { overrides: { [SONNET]: { contextWindow: 500_000 } } } });
		const { page } = at;
		const catalog = await catalogs(at, "contextWindow");
		await press(page, "[data-providers-models-open]");
		await press(page, `[data-providers-model="${SONNET}"]`);
		assert.equal((await shown("[data-providers-model-sheet]")).dataset.providersModelSheet, "catalog");
		await page.screen.findByText(`Default: ${catalog}`);
		const field = '[data-providers-model-field="contextWindow"]';
		assert.equal(((await shown(field)) as HTMLInputElement).value, "500000");
		await press(page, '[data-providers-model-reset="contextWindow"]');
		const reset = { model: SONNET, patch: { contextWindow: null } };
		await waitFor(() => assert.deepEqual(callsOf(page, "setOverride"), [reset]));
		await waitFor(() => assert.equal((document.querySelector(field) as HTMLInputElement).value, String(catalog)));
		// Reset is gone, and the sheet takes the focus it had: at once, and again a frame later (Base UI), whatever has it.
		await waitFor(() => assert.equal(document.activeElement?.getAttribute("role"), "dialog"));
		await new Promise((next) => requestAnimationFrame(() => requestAnimationFrame(next)));
		// Another value, then the catalog's typed: no override of its own is left.
		await fill(page, field, "300000");
		await page.user.keyboard("{Enter}");
		await shown('[data-providers-model-reset="contextWindow"]');
		await fill(page, field, String(catalog));
		await page.user.keyboard("{Enter}");
		await waitFor(() =>
			assert.deepEqual(callsOf(page, "setOverride"), [
				reset,
				{ model: SONNET, patch: { contextWindow: 300_000 } },
				reset,
			]),
		);
		const { config } = await configOf(page, at);
		await waitFor(() => assert.deepEqual(config.value.modelOverrides, {}));
	});

	it("keeps an invalid or refused limit, saves on retry and still commits Name on Enter", async () => {
		const at = await opened({ set: {} });
		const { page } = at;
		await press(page, "[data-providers-models-open]");
		await press(page, `[data-providers-model="${SONNET}"]`);
		const limit = '[data-providers-model-field="maxTokens"]';
		await fill(page, limit, "-3");
		await page.user.keyboard("{Enter}");
		await page.screen.findByText("Enter a whole number above 0.");
		assert.deepEqual(callsOf(page, "setOverride"), []);
		page.calls.refuse(Anthropic.contract, "setOverride", refusal());
		const field = await fill(page, limit, "100");
		await page.user.keyboard("{Enter}");
		await page.screen.findByText(STALE);
		assert.equal(field.value, "100");
		await press(page, '[data-providers-model-save="maxTokens"]');
		const patch = { model: SONNET, patch: { maxTokens: 100 } };
		await waitFor(() => assert.deepEqual(callsOf(page, "setOverride"), [patch, patch]));
		await page.loaded();
		const name = await shown('[data-providers-model-field="name"]');
		await page.user.clear(name);
		await page.user.keyboard("{Enter}");
		await page.screen.findByText("Enter a name.");
		assert.equal(callsOf(page, "setOverride").length, 2);
		await page.user.type(name, "S");
		await page.user.keyboard("{Enter}");
		await waitFor(() =>
			assert.deepEqual(callsOf(page, "setOverride"), [patch, patch, { model: SONNET, patch: { name: "S" } }]),
		);
		const { config } = await configOf(page, at);
		await waitFor(() => assert.deepEqual(config.value.modelOverrides, { [SONNET]: { maxTokens: 100, name: "S" } }));
	});

	it("removes a custom model, and adds one", async () => {
		const at = await opened();
		const { page } = at;
		await press(page, "[data-providers-models-open]");
		await press(page, '[data-providers-model="mine"]');
		await page.screen.findByText("Added here: not in the provider's catalog.");
		await press(page, "[data-providers-model-remove]");
		assert.deepEqual(callsOf(page, "setModel"), []);
		await press(page, "[data-things-confirm-go]");
		await waitFor(() => assert.deepEqual(callsOf(page, "setModel"), [{ model: "mine", definition: null }]));
		await waitFor(() => none("[data-providers-model-sheet]"));
		await waitFor(() => none('[data-providers-model="mine"]'));
		await press(page, "[data-providers-add-model]");
		await page.user.type(await shown("[data-providers-new-model-id]"), "qwen");
		await press(page, "[data-providers-new-model-add]");
		const definition = { id: "qwen", reasoning: false };
		await waitFor(() => assert.deepEqual(callsOf(page, "setModel").at(-1), { model: "qwen", definition }));
		const { config } = await configOf(page, at);
		await waitFor(() => assert.deepEqual(config.value.models, [definition]));
	});

	it("is read only for a kept provider: no Reset, no Add model", async () => {
		const modelOverrides = { [SONNET]: { contextWindow: 500_000 } };
		const at = await opened({ file: { apiKey: "sk-file", modelOverrides } });
		const { page } = at;
		const catalog = await catalogs(at, "contextWindow");
		await press(page, "[data-providers-models-open]");
		none("[data-providers-add-model]", "Add model");
		await press(page, `[data-providers-model="${SONNET}"]`);
		await page.screen.findByText(`Default: ${catalog}`);
		none("[data-providers-model-reset]", "Reset");
		assert.deepEqual(callsOf(page, "setOverride"), []);
	});
});

describe("Edit as JSON over a change made meanwhile", () => {
	// A reviewer's reproduction: the draft was saved at the revision now, silently over another edit.
	it("saves at the revision it opened at, so the server refuses it", async () => {
		const at = await opened();
		const { page, provider } = at;
		await press(page, "[data-providers-advanced]");
		await press(page, "[data-providers-json-open]");
		const revision = await revisionOf(provider);
		await fill(page, "[data-providers-json]", "{}");
		await configured(provider, { connection: { baseUrl: "https://replacement.example" } });
		await waitFor(() => assert.ok(document.querySelector("[data-providers-address]") !== null));
		await shown('[data-providers-address="https://replacement.example"]');
		await press(page, "[data-providers-json-save]");
		await waitFor(() => assert.deepEqual(callsOf(page, "replaceConfig"), [{ config: {}, revision }]));
		await page.screen.findByText("Changed meanwhile: reload.");
		assert.equal((await configOf(page, at)).config.value.connection.baseUrl, "https://replacement.example");
	});
});

describe("the sign-in row", () => {
	it("signs in at the configuration's revision the person saw", async () => {
		const { page, provider } = await opened();
		attempt = await finishedSignIn(Anthropic.name, page.person);
		// Its address was set after the sign-in: the key is no destination's of it.
		await page.screen.findByText(/Sign-in required/);
		await page.user.click(await page.screen.findByRole("button", { name: "Sign in again (Finish)" }));
		const revision = await revisionOf(provider);
		await waitFor(() => assert.deepEqual(callsOf(page, "signInAt"), [{ attempt, revision }]));
		assert.deepEqual(callsOf(page, "signInAgain"), []);
		await page.screen.findByText("Signed in · API key");
	});

	it("is not offered while a file gives the key", async () => {
		await opened({ file: { apiKey: "sk-file" } });
		await shown("[data-providers-config]");
		none("[data-providers-sign-in-again]", "sign-in");
	});
});

describe("the Key row", () => {
	it("says where the key comes from, never a value; read only for anyone but an owner", async () => {
		const { page } = await opened({ set: { ...SET, owners: { key: "$PROXY_KEY" } } });
		assert.match((await shown('[data-providers-key="config-value"]')).textContent ?? "", /From \$PROXY_KEY/);
		await press(page, "[data-providers-key]");
		none("[data-providers-key-sheet]", "sheet for a non-owner");
	});

	it("retries a failed read after either committed write without resending it or adopting a remote revision", async () => {
		const owners = { key: "$OLD_KEY" };
		const { page, provider } = await opened({ as: "owner", set: { ...SET, owners } });
		const first = await revisionOf(provider);
		await press(page, "[data-providers-key-opens]");
		const FIELD = "[data-providers-key-value]";
		const key = (await shown(FIELD)) as HTMLInputElement;
		await waitFor(() => assert.equal(key.value, "$OLD_KEY"));
		const unread = () =>
			page.calls.refuse(
				ProviderKeys,
				"values",
				new PluginError("pi.providers.config-stale", "providers: read refused", {
					message: messages.message("changedMeanwhile"),
				}),
			);
		const retry = async () => {
			await page.screen.findByText("Saved, but the updated values couldn't be loaded.");
			assert.ok(page.screen.queryByRole("button", { name: "Save" }) === null);
			await page.user.click(await page.screen.findByRole("button", { name: "Reload values" }));
			await waitFor(() =>
				assert.ok(page.screen.queryByText("Saved, but the updated values couldn't be loaded.") === null),
			);
			await waitFor(() => assert.ok(key.closest("[inert], [hidden]") === null));
		};
		unread();
		await fill(page, FIELD, "$NEW_KEY");
		await page.user.keyboard("{Enter}");
		await retry();
		assert.deepEqual(callsOf(page, "setKey"), [{ provider, value: "$NEW_KEY", revision: first }]);
		const second = await revisionOf(provider);
		unread();
		await page.user.type(await shown("[data-providers-header-value-name]"), "x-other");
		await page.user.type(await shown("[data-providers-header-value-text]"), "$TOKEN");
		await page.user.keyboard("{Enter}");
		await retry();
		assert.deepEqual(callsOf(page, "setHeader"), [{ provider, name: "x-other", value: "$TOKEN", revision: second }]);
		// Somebody else changes it: the sheet keeps the revision of its own last write, which the server refuses now.
		const third = await revisionOf(provider);
		await configured(provider, { connection: { baseUrl: "https://elsewhere.example" } });
		await shown('[data-providers-address="https://elsewhere.example"]');
		await fill(page, FIELD, "$FINAL");
		await page.user.keyboard("{Enter}");
		await waitFor(() =>
			assert.deepEqual(callsOf(page, "setKey"), [
				{ provider, value: "$NEW_KEY", revision: first },
				{ provider, value: "$FINAL", revision: third },
			]),
		);
		await page.screen.findByText("Changed meanwhile: reload.");
	});

	it("lets an owner set the key value and a header value at the revision they saw", async () => {
		const owners = { key: "$OLD_KEY", headers: { "x-token": "!cat token" } };
		const { page, provider } = await opened({ as: "owner", set: { ...SET, owners } });
		const first = await revisionOf(provider);
		await press(page, "[data-providers-key-opens]");
		const FIELD = "[data-providers-key-value]";
		await waitFor(() => assert.equal((document.querySelector(FIELD) as HTMLInputElement).value, "$OLD_KEY"));
		await fill(page, FIELD, "!pass anthropic");
		await page.user.keyboard("{Enter}");
		await waitFor(() =>
			assert.deepEqual(callsOf(page, "setKey"), [{ provider, value: "!pass anthropic", revision: first }]),
		);
		await page.loaded();
		const second = await revisionOf(provider);
		await press(page, '[data-providers-header-value-row="x-token"]');
		await press(page, "[data-providers-header-value-remove]");
		await press(page, "[data-things-confirm-go]");
		await waitFor(() =>
			assert.deepEqual(callsOf(page, "setHeader"), [{ provider, name: "x-token", value: null, revision: second }]),
		);
		await waitFor(() => none('[data-providers-header-value-row="x-token"]', "row of it any more"));
	});

	it("opens nothing for a kept provider, even to an owner", async () => {
		const { page } = await opened({ as: "owner", file: { apiKey: "!cat token" } });
		assert.match((await shown("[data-providers-key]")).textContent ?? "", /From a command \(models\.json\)/);
		await press(page, "[data-providers-key]");
		none("[data-providers-key-sheet]", "sheet");
		assert.deepEqual(callsOf(page, "values"), []);
	});
});

describe("the Key sheet over a change made elsewhere", () => {
	// Reviewers' reproduction: an open sheet saved its draft at the configuration's revision now, over another's change.
	it("saves at the revision its values were read at, so the server refuses it", async () => {
		const { page, provider } = await opened({ as: "owner", set: { ...SET, owners: { key: "$OLD_KEY" } } });
		const revision = await revisionOf(provider);
		await press(page, "[data-providers-key-opens]");
		const FIELD = "[data-providers-key-value]";
		await waitFor(() => assert.equal((document.querySelector(FIELD) as HTMLInputElement).value, "$OLD_KEY"));
		await configured(provider, { connection: { baseUrl: "https://elsewhere.example" } });
		await shown('[data-providers-address="https://elsewhere.example"]');
		await fill(page, FIELD, "$FOR_FIRST_ROUTE");
		await press(page, "[data-providers-key-save]");
		await waitFor(() =>
			assert.deepEqual(callsOf(page, "setKey"), [{ provider, value: "$FOR_FIRST_ROUTE", revision }]),
		);
		await page.screen.findByText("Changed meanwhile: reload.");
	});
});

describe("the model sheet's later cases", () => {
	// A reviewer's reproduction: a compatible endpoint's first model named an API, a route of its own, and dropped the key.
	for (const api of ["openai-completions", "anthropic-messages"]) {
		it(`adds a model that inherits the endpoint's API when none is chosen (${api})`, async () => {
			const { page } = await opened({ kind: CompatibleKind, set: { connection: { api } } });
			await shown(`[data-providers-api="${api}"]`);
			await press(page, "[data-providers-models-open]");
			await press(page, "[data-providers-add-model]");
			await page.user.type(await shown("[data-providers-new-model-id]"), "qwen");
			await press(page, "[data-providers-new-model-add]");
			const added = { model: "qwen", definition: { id: "qwen", reasoning: false } };
			await waitFor(() => assert.deepEqual(callsOf(page, "setModel"), [added]));
			await shown('[data-providers-model="qwen"]');
		});
	}

	it("submits a model's prices and capabilities, and holds Add for a number that isn't one", async () => {
		const at = await opened({ set: {} });
		const { page } = at;
		await press(page, "[data-providers-models-open]");
		await press(page, "[data-providers-add-model]");
		await page.user.type(await shown("[data-providers-new-model-id]"), "mine2");
		const number = (name: string) => `[data-providers-new-model-number="${name}"]`;
		await fill(page, number("contextWindow"), "lots");
		assert.equal((document.querySelector("[data-providers-new-model-add]") as HTMLButtonElement).disabled, true);
		await fill(page, number("contextWindow"), "32000");
		await fill(page, number("input"), "0.5");
		await page.user.click(await page.screen.findByRole("checkbox", { name: "Reasoning" }));
		await page.user.click(await page.screen.findByRole("checkbox", { name: "Takes images" }));
		assert.deepEqual(callsOf(page, "setModel"), []);
		await press(page, "[data-providers-new-model-add]");
		const definition = {
			id: "mine2",
			contextWindow: 32000,
			reasoning: true,
			input: ["text", "image"],
			cost: { input: 0.5, output: 0, cacheRead: 0, cacheWrite: 0 },
		};
		await waitFor(() => assert.deepEqual(callsOf(page, "setModel"), [{ model: "mine2", definition }]));
		const { config } = await configOf(page, at);
		await waitFor(() => assert.deepEqual(config.value.models, [definition]));
	});

	// A reviewer's reproduction: switching reasoning back to the catalog's value pinned an override equal to it.
	it("resets a reasoning override to the catalog's value: switched back, or with its Reset", async () => {
		const at = await opened({ set: { overrides: { [SONNET]: { reasoning: false } } } });
		const { page } = at;
		await press(page, "[data-providers-models-open]");
		await press(page, `[data-providers-model="${SONNET}"]`);
		await page.screen.findByText("Default: true");
		const SWITCH = "[data-providers-model-reasoning]";
		const RESET = '[data-providers-model-reset="reasoning"]';
		const reset = { model: SONNET, patch: { reasoning: null } };
		await press(page, SWITCH);
		await waitFor(() => assert.deepEqual(callsOf(page, "setOverride"), [reset]));
		await waitFor(() => none(RESET, "Reset: the catalog's value"));
		await press(page, SWITCH);
		await press(page, RESET);
		await waitFor(() =>
			assert.deepEqual(callsOf(page, "setOverride"), [reset, { model: SONNET, patch: { reasoning: false } }, reset]),
		);
		const { config } = await configOf(page, at);
		await waitFor(() => assert.deepEqual(config.value.modelOverrides, {}));
	});
});
