// The one semantic check of a provider's configuration (pure). Every write path runs it on the resulting configuration
// before it commits: each models.json entry as the keeper reads it, and every configuration the app writes (the kinds'
// setters, `replaceConfig`, owners' key values, the agents' tool through the setters). A refusal is a value-free text:
// it names fields and rules, never a value from the configuration.

import { checkValue, type MessageData } from "@earendil-works/pi-roam/v1";
import { isReference } from "./config-value.ts";
import { messages } from "./messages.ts";
import { FileProvider, type FileProviderValue } from "./models-file-schema.ts";
import { isCompatibleApi } from "./own.ts";

/**
 * Whose configuration it is: a built-in kind's (its pi-ai provider `providerType` and the APIs that provider streams),
 * or the compatible kind's.
 */
export type CheckKind =
	| { readonly kind: "built-in"; readonly providerType: string; readonly apis: ReadonlySet<string> }
	| { readonly kind: "compatible" };

/**
 * Where a configuration comes from: a models.json entry (`key`, its name in the file, at layer `layer`), or the app
 * (a configuration as pi's entry, the key and the provider's headers left out: they have their own rows).
 */
export type CheckFrom =
	| { readonly kind: "file"; readonly layer: "admin" | "pi"; readonly key: string }
	| { readonly kind: "app" };

/**
 * The check's answer: the configuration as checked (`config`) and what of it is not applied (`ignored`, each said:
 * an entry's `oauth`), or why it is refused.
 */
export type Checked =
	| { readonly kind: "ok"; readonly config: FileProviderValue; readonly ignored: readonly MessageData[] }
	| { readonly kind: "refused"; readonly reason: MessageData };

/** The longest name a models.json entry may have. */
const NAME_MAX = 200;

/** Checks configuration `config` of a provider of kind `kind` from `from` (see `CheckFrom`). */
export function checkConfig(kind: CheckKind, config: unknown, from: CheckFrom): Checked {
	if (from.kind === "file" && !isProviderName(from.key)) {
		return { kind: "refused", reason: messages.message("checkName") };
	}
	const problem = schemaProblem(config);
	if (problem !== undefined) return { kind: "refused", reason: problem };
	// Checked against `FileProvider` just above.
	const entry = config as FileProviderValue;
	const reason = ruleRefusal(kind, entry, from);
	if (reason !== undefined) return { kind: "refused", reason };
	if (from.kind === "file" && entry.oauth !== undefined) {
		const { oauth: _oauth, ...applied } = entry;
		return { kind: "ok", config: applied, ignored: [messages.message("checkOauthIgnored")] };
	}
	return { kind: "ok", config: entry, ignored: [] };
}

/**
 * Why `config` is not pi's provider entry (the open schema alone, no rule), as a value-free text; `undefined` when it
 * is one: what a stored configuration is read again with, since pi-ai's schema may change under it.
 */
export function schemaProblem(config: unknown): MessageData | undefined {
	const problem = checkValue(FileProvider, config);
	return problem === undefined ? undefined : messages.message("checkSchema", problem);
}

/** The first of the rules `entry` breaks, as its refusal; `undefined` when it breaks none. */
function ruleRefusal(kind: CheckKind, entry: FileProviderValue, from: CheckFrom): MessageData | undefined {
	if (
		from.kind === "app" &&
		(entry.apiKey !== undefined || entry.oauth !== undefined || entry.headers !== undefined)
	) {
		return messages.message("checkAppKeys");
	}
	if (from.kind === "file" && from.layer === "admin" && entry.apiKey !== undefined && !isReference(entry.apiKey)) {
		return messages.message("checkAdminLiteral");
	}
	const models = entry.models ?? [];
	const overrides = Object.values(entry.modelOverrides ?? {});
	// pi's model and override entries are open: a credential there would travel as configuration, shown and stored.
	if ([...models, ...overrides].some((one) => CREDENTIAL_FIELDS.some((field) => Object.hasOwn(one, field)))) {
		return messages.message("checkModelKey");
	}
	const seen = new Set<string>();
	for (const [at, model] of models.entries()) {
		if (seen.has(model.id)) return messages.message("checkModelTwice", at + 1);
		seen.add(model.id);
	}
	const modelHeaders = [...models.map((model) => model.headers), ...overrides.map((override) => override.headers)];
	if (modelHeaders.some((headers) => Object.values(headers ?? {}).some(isReference))) {
		return messages.message("checkModelHeaders");
	}
	switch (kind.kind) {
		case "built-in":
			return builtInRefusal(kind, entry, from);
		case "compatible":
			return compatibleRefusal(entry, from);
	}
}

/** The fields of pi's provider entry that hold a credential: a model or an override has none of them. */
const CREDENTIAL_FIELDS = ["apiKey", "oauth"] as const;

/** The rules of a built-in kind's configuration. */
function builtInRefusal(
	kind: Extract<CheckKind, { kind: "built-in" }>,
	entry: FileProviderValue,
	from: CheckFrom,
): MessageData | undefined {
	const models = entry.models ?? [];
	if (kind.providerType === "radius") {
		if (entry.baseUrl !== undefined || entry.api !== undefined) return messages.message("checkRadiusRoute");
		if (models.some((model) => model.baseUrl !== undefined || model.api !== undefined)) {
			return messages.message("checkRadiusRoute");
		}
	}
	// pi's rule: an entry must say something (a file's only: the app's configuration may be empty).
	if (
		from.kind === "file" &&
		models.length === 0 &&
		entry.baseUrl === undefined &&
		entry.headers === undefined &&
		entry.compat === undefined &&
		Object.keys(entry.modelOverrides ?? {}).length === 0 &&
		entry.apiKey === undefined &&
		entry.authHeader === undefined
	) {
		return messages.message("checkEmpty");
	}
	for (const [at, model] of models.entries()) {
		const api = model.api ?? entry.api;
		if (api !== undefined && !kind.apis.has(api) && !isCompatibleApi(api)) {
			return messages.message("checkModelApi", at + 1);
		}
	}
	return undefined;
}

/** The rules of the compatible kind's configuration. */
function compatibleRefusal(entry: FileProviderValue, from: CheckFrom): MessageData | undefined {
	const models = entry.models ?? [];
	const addresses = [entry.baseUrl, ...models.map((model) => model.baseUrl)];
	if (addresses.some((address) => address !== undefined && !isHttpAddress(address))) {
		return messages.message("checkAddress");
	}
	if (from.kind === "file" && models.length === 0) return messages.message("checkNoModels");
	if (entry.api !== undefined && !isCompatibleApi(entry.api)) return messages.message("checkCompatibleApi");
	for (const model of models) {
		const api = model.api ?? entry.api;
		if (api === undefined || !isCompatibleApi(api)) return messages.message("checkCompatibleApi");
		if ((model.baseUrl ?? entry.baseUrl) === undefined) return messages.message("checkNoAddress");
	}
	// An app-made one without models yet still needs its connection: the make sets both.
	if (models.length === 0 && (entry.api === undefined || entry.baseUrl === undefined)) {
		return messages.message(entry.api === undefined ? "checkCompatibleApi" : "checkNoAddress");
	}
	return undefined;
}

/** Whether `name` may name a provider in models.json: 1 to 200 characters, none a control character. */
function isProviderName(name: string): boolean {
	return name.length > 0 && name.length <= NAME_MAX && !/\p{Cc}/u.test(name);
}

/** Whether `address` is an http or https URL. */
export function isHttpAddress(address: string): boolean {
	const url = URL.parse(address);
	return url !== null && (url.protocol === "http:" || url.protocol === "https:");
}
