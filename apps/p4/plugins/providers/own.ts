// The providers plugin's own names, which its facets share: not its public API (its contract files), so no other plugin
// imports them.

import {
	type KindName,
	listOf,
	lit,
	type MessageData,
	map,
	method,
	nul,
	obj,
	opt,
	Server,
	str,
	union,
	unknown,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import {
	type BUILT_IN_MODEL_PROVIDERS,
	builtInKindOf,
	COMPATIBLE_APIS,
	COMPATIBLE_TYPE,
	type CompatibleApi,
	CompatibleKind,
	ConfigRevision,
	HeaderName,
	type KeyProblem,
	ModelId,
	ModelInfo,
	ModelsRefreshedAt,
	ProviderId,
	type ProviderTypeId,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { providersPlugin } from "./plugin.ts";

/** A built-in model provider kind (see `BUILT_IN_MODEL_PROVIDERS`). */
export type BuiltInModelProvider = (typeof BUILT_IN_MODEL_PROVIDERS)[number];

/**
 * One model provider's models (`provider`: its thing's id), one object for every session and page that holds it: its
 * provider's name, when its models were last refreshed (`refreshedAt`, the thing's `modelsRefreshedAt`: a refresh may
 * change their definitions, such as their prompt cache tiers, and no row), and, followed only while watched, its
 * account's models as a list (read whole, by name; an unchanged model keeps its row), as the thing's own `models` list
 * gives them (its name from its `info`), and which composition of its account its definitions are (`defined`: a new
 * value when a definition changed, also one no row shows; `""` for a kind of another plugin, whose definitions change
 * with its rows or its refresh time). For the server, sessions' workers and any signed-in person: nothing in it is
 * secret or names a workspace or a thing.
 */
export const ModelProviderModels = providersPlugin.remote("model-provider-models", {
	// `defined`: which composition its definitions are, for a worker to fetch the models in use again.
	version: 4,
	params: { provider: ProviderId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { providerName: str(), refreshedAt: ModelsRefreshedAt, defined: str(), models: listOf(ModelInfo) },
});

/**
 * The code of `SessionModels.definition`'s refusal of a model its provider doesn't offer (or a provider not listed):
 * the worker records it as refused, and tries any other failure again.
 */
export const NOT_OFFERED = providersPlugin.id("not-offered");

/**
 * The definitions of the session's model providers for a session's own worker (`workspace`: the session), the one way
 * it fetches one (`definition`; the Use rule `SessionModels.definition` has: a provider the session's agents may Use, a
 * model it offers now): of this plugin's kinds `bound`, with the revision a request of it is authorized for; of another
 * plugin's kind `plain`, as its kind defines it. Admitted as `SessionModels` is; it hands out definitions, never auth.
 */
export const WorkerDefinitions = providersPlugin.remote("worker-definitions", {
	// 2: every listed provider's, tagged (was: this plugin's kinds only).
	version: 2,
	params: { workspace: WorkspaceId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		definition: method(
			obj({ provider: ProviderId, model: ModelId }),
			union([
				obj({ kind: lit("bound"), definition: unknown(), revision: str() }),
				obj({ kind: lit("plain"), definition: unknown() }),
			]),
		),
	},
	ticks: { worker: { gives: ["definition"] } },
});

/**
 * The pi-ai provider type whose accounts a model provider of kind `kind` has, for this plugin's own kinds (a built-in
 * kind's provider, `COMPATIBLE_TYPE` for a compatible endpoint); `undefined` for another plugin's kind.
 */
export function accountTypeOf(kind: KindName): ProviderTypeId | undefined {
	if (kind === CompatibleKind.name) return COMPATIBLE_TYPE;
	const prefix = `${providersPlugin.name}.`;
	if (!kind.startsWith(prefix)) return undefined;
	const found = builtInKindOf(kind.slice(prefix.length));
	// A built-in kind is named after its pi-ai provider's id.
	return found?.name === kind ? (kind.slice(prefix.length) as ProviderTypeId) : undefined;
}

/**
 * Owners set a provider's key or one of its headers to a `"$NAME"`/`"!command"` value (a key value: read on the
 * server's machine, as the owner's own login shell and the server's user, at each request), at the configuration's
 * revision `revision`; a literal key is typed with Sign in, a literal header is a plain one (Configure's `setHeader`).
 * `values` answers the owner's own values of a provider (the key value's text, each header value's), for the form:
 * never a stored secret. Owners only (`admitOwner`).
 */
export const ProviderKeys = providersPlugin.remote("keys", {
	// 2: each set answers the revision it committed (what the owner's sheet binds its next save to).
	version: 2,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		setKey: method(
			obj({ provider: ProviderId, value: str({ min: 1, max: 4000 }), revision: ConfigRevision }),
			obj({ revision: ConfigRevision }),
		),
		setHeader: method(
			obj({
				provider: ProviderId,
				name: HeaderName,
				value: union([str({ min: 1, max: 4000 }), nul()]),
				revision: ConfigRevision,
			}),
			obj({ revision: ConfigRevision }),
		),
		values: method(obj({ provider: ProviderId }), obj({ key: opt(str()), headers: map(str()) })),
	},
});

/** The configurable kind named `kind`: a built-in kind, or the compatible kind; `undefined` for another plugin's. */
export function configurableKindOf(kind: KindName) {
	if (kind === CompatibleKind.name) return CompatibleKind;
	const providerType = accountTypeOf(kind);
	return providerType === undefined ? undefined : builtInKindOf(providerType);
}

/**
 * One model request's budget for everything it waits on before it is sent: its turn, variables, commands, a stored
 * credential's refresh, and the worker's one retry with a newer definition (decision 4).
 */
export const REQUEST_BUDGET_MS = 15_000;

/** Whether `api` is one a compatible endpoint speaks. */
export function isCompatibleApi(api: string): api is CompatibleApi {
	return (COMPATIBLE_APIS as readonly string[]).includes(api);
}

/** What `problem` says to people and agents, value-free: the variables it misses by name, never a value or a command. */
export function problemMessage(problem: KeyProblem): MessageData {
	const names = problem.variables.map((name) => `$${name}`).join(", ");
	if (problem.kind === "stopped") return messages.message("keyStopped");
	if (problem.in === "key") {
		return problem.kind === "missing" ? messages.message("keyMissing", names) : messages.message("keyFailed");
	}
	const header = problem.header ?? "";
	return problem.kind === "missing"
		? messages.message("headerMissing", header, names)
		: messages.message("headerFailed", header);
}
