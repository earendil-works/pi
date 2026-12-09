// The model providers' server store keeps an opaque Secrets token and account metadata per thing. Each sign-in
// selects a new secret; the named query each holder reads leaves out its token. Only the server resolves credentials.
// Auth coordinates refresh and rotation across reloads; this store commits the selected token and model metadata together.

import {
	type Api,
	type AuthContext,
	type AuthResult,
	arr,
	type Context,
	type Credential,
	EpochMs,
	epochNow,
	eq,
	type FacetHost,
	invalid,
	json,
	type Model,
	NO_TIME,
	nul,
	type P4Principal,
	PluginError,
	type Provider,
	query,
	reportError,
	str,
	union,
} from "@earendil-works/p4/v1";
import {
	type CredentialChange,
	createModels,
	credentialCooling,
	credentialLifecycle,
	ModelsError,
} from "@earendil-works/p4/v1/server";
import { DeviceId, ModelProviderStore, ModelProviderTypes, type ProviderChange } from "./contract.server.ts";
import { ModelId, ProviderId, ProviderTypeId, type RequestAuth, SignInMethod } from "./contract.ts";
import { messages } from "./messages.ts";
import { providersPlugin } from "./plugin.ts";

/**
 * Every model provider (`provider`: its id; `providerType`: its pi-ai provider's), how it signs in, its opaque Secrets
 * token, when its credential was last unusable (0: it works), its model ids (`null`: all of the provider's), and
 * which server host holds it for a refresh (`"": none).
 */
const Rows = providersPlugin.table("model-providers", {
	version: 1,
	columns: {
		provider: ProviderId,
		providerType: ProviderTypeId,
		method: json(SignInMethod, { version: 1 }),
		token: str(),
		failedAt: EpochMs,
		models: json(union([arr(ModelId), nul()]), { version: 1 }),
		holder: str(),
	},
	key: ["provider"],
});

/** This Pi's device id (`device`), one row (`slot` `"pi"`), made by the first sign-in that needs it. */
const Device = providersPlugin.table("device", {
	version: 1,
	columns: { slot: str(), device: DeviceId },
	key: ["slot"],
});

/** The one device row's slot. */
const PI_SLOT = "pi";

/** No ambient credentials: model providers resolve only what they stored. */
const NO_AMBIENT: AuthContext = { env: async () => undefined, fileExists: async () => false };

type ProviderMetadata = Pick<ProviderChange, "method" | "models">;

/** Serves `ModelProviderStore` on `host`. */
export function serveModelProviderStore(host: FacetHost<P4Principal>): void {
	host.serve(
		ModelProviderStore,
		(_params, self) => {
			const rows = self.table(Rows);
			const device = self.table(Device);
			const types = self.registry(ModelProviderTypes);
			const lifecycle = credentialLifecycle(self, {
				read: (tx, provider: ProviderId) => tx.get(rows, { provider }),
				update: (tx, provider, { metadata, ...change }: CredentialChange<ProviderMetadata>) =>
					tx.update(rows, { provider }, { ...change, ...metadata }),
				settleAfterReload: async (provider, expectedToken, { metadata, ...change }, ctx) =>
					(await ctx.get(ModelProviderStore, {})).settle(
						{ provider, expectedToken, change: { ...change, ...metadata } },
						ctx,
					),
			});
			self.open(
				(ctx) =>
					lifecycle.reconcile(
						rows.rows(query(Rows), ctx),
						({ provider, token }) => ({ thing: provider, tokens: [token] }),
						ctx,
					),
				() => {},
			);
			/** pi-ai's provider `providerType`, loaded at its first use (the registry's entry keeps it). */
			const providerOf = async (providerType: ProviderTypeId): Promise<Provider> => {
				const found = types.value.get(providerType)?.value;
				if (found === undefined) {
					throw new PluginError(providersPlugin.id("unknown"), `providers: no provider ${providerType} here`);
				}
				try {
					return await found.load();
				} catch {
					throw new PluginError(providersPlugin.id("provider-failed"), "providers: its provider could not load");
				}
			};
			const signedIn = async (providerType: ProviderTypeId, credential: Credential) => {
				const pi = await providerOf(providerType);
				let models: ModelId[] | null;
				try {
					models = modelsOf(pi, credential);
				} catch {
					throw new PluginError(
						providersPlugin.id("models-failed"),
						"providers: its provider could not tell its models",
					);
				}
				return { method: credential.type, models };
			};
			return {
				rows: self.queries(
					rows,
					{
						map: ({ provider, providerType, method, failedAt, models }) => ({
							provider,
							providerType,
							method,
							status: failedAt > 0 ? ("signInAgain" as const) : ("signedIn" as const),
							models,
						}),
						// The Secrets token is never read for the many holders of a model provider.
						reads: ["provider", "providerType", "method", "failedAt", "models"],
					},
					{
						one: ({ provider }: { provider: ProviderId }) =>
							query(Rows).where((row) => eq(row.provider, provider)),
					},
				),
				create: async ({ provider, providerType, credential }, ctx) => {
					// Only this plugin's server code writes a pi-ai credential from the kind's adopted attempt.
					const saved = credential as Credential;
					const change = await signedIn(providerType, saved);
					if ((await lifecycle.read(provider, ctx)) !== undefined) {
						throw invalid("args", "providers: this model provider already has a credential");
					}
					const kept = await lifecycle.save(
						provider,
						saved,
						async (tx, selection) => {
							if ((await tx.get(rows, { provider })) !== undefined) return { kind: "refused" };
							tx.put(rows, { provider, providerType, ...selection, ...change });
							return { kind: "selected" };
						},
						ctx,
					);
					if (!kept) throw invalid("args", "providers: this model provider already has a credential");
					return null;
				},
				replace: async ({ provider, providerType, credential }, ctx) => {
					const saved = credential as Credential;
					const change = await signedIn(providerType, saved);
					if ((await lifecycle.read(provider, ctx))?.providerType !== providerType) {
						throw invalid("args", "providers: this model provider cannot sign in again");
					}
					const kept = await lifecycle.save(
						provider,
						saved,
						async (tx, selection) => {
							const row = await tx.get(rows, { provider });
							if (row?.providerType !== providerType) return { kind: "refused" };
							// The selected token and its model metadata commit together.
							tx.update(rows, { provider }, { ...selection, ...change });
							return { kind: "selected", previous: row.token };
						},
						ctx,
					);
					if (!kept) throw invalid("args", "providers: this model provider cannot sign in again");
					return null;
				},
				remove: ({ provider }, ctx) =>
					self.tx(async (tx) => {
						tx.delete(rows, { provider });
						return null;
					}, ctx),
				authorize: ({ provider }, ctx) =>
					lifecycle.run(provider, async () => {
						const row = await lifecycle.read(provider, ctx);
						if (row === undefined) throw invalid("args", `providers: no model provider ${provider}`);
						if (credentialCooling(row.failedAt)) throw needsSignIn(provider);
						const pi = await providerOf(row.providerType);
						const credential = lifecycle.access<Credential>(
							provider,
							row,
							(next) => {
								const models = rotatedModels(provider, pi, next, ctx);
								return { method: next.type, ...(models === undefined ? {} : { models }) };
							},
							ctx,
						);
						const models = createModels({
							credentials: {
								read: credential.read,
								modify: (_provider, fn) => credential.modify(fn),
								list: async () => [{ providerId: pi.id, type: row.method }],
								delete: async () => {
									throw new Error("providers: a model provider is removed through its store");
								},
							},
							authContext: NO_AMBIENT,
						});
						models.setProvider(pi);
						let result: AuthResult | undefined;
						try {
							result = await models.getAuth(pi.id);
						} catch (error) {
							reportError(`providers: model provider ${provider}: its request auth failed`, nameOf(error), ctx);
							if (credential.needsSignIn) throw needsSignIn(provider);
							throw new PluginError(
								providersPlugin.id("auth-failed"),
								`providers: model provider ${provider}: its request auth failed`,
							);
						}
						if (result === undefined) {
							await lifecycle.settle(provider, row.token, { failedAt: epochNow() }, ctx);
							throw needsSignIn(provider);
						}
						// Working again without a refresh.
						if (row.failedAt > 0) await lifecycle.settle(provider, row.token, { failedAt: NO_TIME }, ctx);
						return requestAuth(result);
					}),
				settle: ({ provider, expectedToken, change: { holder, failedAt, ...metadata } }, ctx) =>
					lifecycle.settle(
						provider,
						expectedToken,
						{
							...(holder === undefined ? {} : { holder }),
							...(failedAt === undefined ? {} : { failedAt }),
							metadata,
						},
						ctx,
					),
				device: (_args, ctx) =>
					self.tx(async (tx) => {
						const found = await tx.get(device, { slot: PI_SLOT });
						if (found !== undefined) return found.device;
						// A new device id, made here once per Pi.
						const made = crypto.randomUUID() as DeviceId;
						tx.put(device, { slot: PI_SLOT, device: made });
						return made;
					}, ctx),
			};
		},
		{ untraced: true },
	);
}

/** The ids of the models `credential`'s account has among `pi`'s (`null`: the provider says all of them). */
function modelsOf(pi: Provider, credential: Credential): ModelId[] | null {
	if (pi.filterModels === undefined) return null;
	// pi-ai's model ids, each a model of this provider's: the ids are made here.
	return pi.filterModels(pi.getModels() as readonly Model<Api>[], credential).map(({ id }) => id as ModelId);
}

/** The models of model provider `provider`'s account after rotation. A failed cut leaves the known model list alone. */
function rotatedModels(
	provider: ProviderId,
	pi: Provider,
	next: Credential,
	context: Context,
): ModelId[] | null | undefined {
	try {
		return modelsOf(pi, next);
	} catch {
		// Nothing of the thrown value: a provider's (its name, its text) may carry anything, or throw itself.
		reportError(`providers: model provider ${provider}: its models`, "its provider could not tell them", context);
		return undefined;
	}
}

/** The error of a model provider that needs a sign-in again: a fixed text, never the provider's. */
function needsSignIn(provider: ProviderId): PluginError {
	return new PluginError(
		providersPlugin.id("sign-in-again"),
		`providers: model provider ${provider} needs a sign-in again`,
		{ message: messages.message("signInFirst") },
	);
}

/** pi-ai's `ModelsError` codes: fixed texts, the only part of a thrown value that is logged. */
const CODES: ReadonlySet<unknown> = new Set([
	"model_source",
	"model_validation",
	"provider",
	"stream",
	"auth",
	"oauth",
]);

/** A thrown value as the log may name it: pi-ai's `ModelsError` by its code, anything else as an error. A provider's
 * error (its name, its text) may carry what its server answered, access or refresh tokens among it, and its fields may throw.
 */
export function nameOf(error: unknown): string {
	try {
		if (error instanceof ModelsError && CODES.has(error.code)) return `ModelsError(${error.code})`;
	} catch {
		// A provider's value whose field throws: named as any other.
	}
	return "an error";
}

/** pi-ai's request auth as the contract carries it: absent fields left out. */
function requestAuth({ auth, env, source }: AuthResult): RequestAuth {
	return {
		auth: {
			...(auth.apiKey === undefined ? {} : { apiKey: auth.apiKey }),
			...(auth.headers === undefined ? {} : { headers: auth.headers }),
			...(auth.baseUrl === undefined ? {} : { baseUrl: auth.baseUrl }),
		},
		...(env === undefined ? {} : { env }),
		...(source === undefined ? {} : { source }),
	};
}
