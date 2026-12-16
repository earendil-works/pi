// One request's key and configured headers from a model provider's configuration, on the server: an owner's key or
// header value resolved for this request alone (its variables as the login shell has them now, its command run once:
// nothing is shared between requests, pi's rule), the key made into the request's auth through the provider's own
// `apiKey.resolve` with no ambient context, and the configured headers and `Authorization` laid over it as pi's
// `withConfiguredAuth` does. A value that can't be resolved is a problem of the request (`KeyProblem`), told without
// any value or command text.

import {
	type Context,
	type MessageData,
	PluginError,
	type Provider,
	type Reference,
	type ThingId,
} from "@earendil-works/p4/v1";
import { mergeHeaders } from "@earendil-works/p4/v1/server";
import { parseConfigValue, resolveTemplate, variablesOf } from "./config-value.ts";
import type { KeyProblem, RequestAuth } from "./contract.ts";
import { runKeyCommand } from "./key-commands.ts";
import { messages } from "./messages.ts";
import type { ProviderVariables, StoredConfig, StoredHeader } from "./own.server.ts";
import { problemMessage } from "./own.ts";
import { providersPlugin } from "./plugin.ts";
import { NO_AMBIENT, nameOf, requestAuth } from "./stored-credential.ts";

/** A configured value resolved for one request: its value, or what kept it (`KeyProblem` less where it was). */
export type ValueOutcome =
	| { readonly kind: "value"; readonly value: string }
	| { readonly kind: "problem"; readonly problem: Pick<KeyProblem, "kind" | "variables"> };

/** A provider's configured headers resolved for one request, or the first header's problem. */
export type HeadersOutcome =
	| { readonly kind: "headers"; readonly headers: Record<string, string> }
	| { readonly kind: "problem"; readonly problem: KeyProblem };

/**
 * Resolves configured value `text` (an owner's key or header value) for one request: its command run once, or its
 * variables read from `variables`. `signal` (the request's budget) kills a running command; its end rejects with its
 * reason.
 */
export async function resolveValue(
	text: string,
	variables: Reference<typeof ProviderVariables>,
	signal: AbortSignal,
	context: Context,
): Promise<ValueOutcome> {
	const ref = parseConfigValue(text);
	if (ref.kind === "command") {
		const run = await runKeyCommand(ref.command, signal);
		switch (run.kind) {
			case "value":
				return { kind: "value", value: run.value };
			case "failed":
				return { kind: "problem", problem: { kind: "failed", variables: [] } };
			case "stopped":
				throw signal.reason;
		}
	}
	const names = variablesOf(ref);
	if (names.length === 0) return outcomeOf(resolveTemplate(ref.parts, () => undefined));
	const read = await variables.read({ names }, context);
	if (read.stopped.length > 0) return { kind: "problem", problem: { kind: "stopped", variables: read.stopped } };
	return outcomeOf(
		resolveTemplate(ref.parts, (name) => (Object.hasOwn(read.values, name) ? read.values[name] : undefined)),
	);
}

/** A resolved template as a value outcome. */
function outcomeOf(resolved: ReturnType<typeof resolveTemplate>): ValueOutcome {
	return resolved.kind === "value"
		? { kind: "value", value: resolved.value }
		: { kind: "problem", problem: { kind: "missing", variables: [...resolved.names] } };
}

/** Configured headers `headers` for one request: a plain one as typed, an owner's value resolved (`resolveValue`). */
export async function resolveHeaders(
	headers: readonly StoredHeader[],
	variables: Reference<typeof ProviderVariables>,
	signal: AbortSignal,
	context: Context,
): Promise<HeadersOutcome> {
	const resolved: Record<string, string> = {};
	for (const header of headers) {
		if (header.kind === "plain") {
			resolved[header.name] = header.value;
			continue;
		}
		const outcome = await resolveValue(header.value, variables, signal, context);
		if (outcome.kind === "problem") {
			return { kind: "problem", problem: { in: "header", header: header.name, ...outcome.problem } };
		}
		resolved[header.name] = outcome.value;
	}
	return { kind: "headers", headers: resolved };
}

/**
 * Key `key` (resolved from a file or an owner's value) as one request's auth of pi-ai's provider `pi`: through its own
 * `apiKey.resolve`, with no ambient context; a provider without API key auth (OAuth only) gets pi's plain key auth.
 * Refused when the provider needs more than a key (Cloudflare's account id: its sign-in stores it).
 */
export async function keyAuth(thing: ThingId, pi: Provider, key: string, signal: AbortSignal): Promise<RequestAuth> {
	const resolve = pi.auth.apiKey?.resolve;
	if (resolve === undefined) return { auth: { apiKey: key }, source: "configured key" };
	let result: Awaited<ReturnType<typeof resolve>>;
	try {
		result = await resolve({ ctx: NO_AMBIENT, credential: { type: "api_key", key }, signal });
	} catch (error) {
		// Nothing of the thrown value but pi-ai's error code: a provider's may carry the key.
		throw new PluginError(
			providersPlugin.id("auth-failed"),
			`providers: ${thing}: its request auth failed (${nameOf(error)})`,
		);
	}
	if (result === undefined) throw refusal("key-not-enough", thing, messages.message("keyNotEnough"));
	return requestAuth(result);
}

/**
 * `auth` with configured headers `headers` over its own (`null` values kept: pi-ai's markers) and, with `authHeader`,
 * `Authorization: Bearer <key>` (pi's `withConfiguredAuth`; refused without a key).
 */
export function withConfiguredAuth(
	thing: ThingId,
	auth: RequestAuth,
	headers: Readonly<Record<string, string | null>> | undefined,
	authHeader: boolean,
): RequestAuth {
	// Names compared case-insensitively at each step, so the last layer's wins whatever the case (pi-ai's merge).
	let merged = mergeHeaders(auth.auth.headers, headers);
	if (authHeader) {
		const key = auth.auth.apiKey;
		if (key === undefined || key === "") throw refusal("auth-header", thing, messages.message("authHeaderNoKey"));
		merged = mergeHeaders(merged, { Authorization: `Bearer ${key}` });
	}
	return merged === undefined ? auth : { ...auth, auth: { ...auth.auth, headers: merged } };
}

/**
 * The headers configured for a request of `model` (none: the provider's alone): the provider's (`provider`, resolved),
 * then the model's definition's, then its override's (pi's `rawModelHeaders`: the override wins), names compared
 * case-insensitively at each step; `undefined` for none. A model's are plain values by rule (`checkConfig`).
 */
export function configuredHeaders(
	provider: Readonly<Record<string, string>>,
	config: StoredConfig,
	model: string | undefined,
): Record<string, string | null> | undefined {
	const definition = model === undefined ? undefined : config.models.find((one) => one.id === model)?.headers;
	const override =
		model !== undefined && Object.hasOwn(config.overrides, model) ? config.overrides[model]?.headers : undefined;
	// Checked against pi's entry (`FileModel`, `FileOverride`: `map(str())`) before they were stored.
	const merged = mergeHeaders(
		mergeHeaders(provider, definition as Record<string, string> | undefined),
		override as Record<string, string> | undefined,
	);
	return merged === undefined || Object.keys(merged).length === 0 ? undefined : merged;
}

/** The refusal of a request whose key or header met `problem`: value-free. */
export function problemRefusal(thing: ThingId, problem: KeyProblem): PluginError {
	const code = problem.kind === "stopped" ? "key-stopped" : problem.kind === "missing" ? "key-missing" : "key-failed";
	return refusal(code, thing, problemMessage(problem));
}

/** A refusal of model provider `thing`'s request, coded `pi.providers.<code>`, its text `message`. */
export function refusal(code: string, thing: ThingId, message: MessageData): PluginError {
	return new PluginError(providersPlugin.id(code), `providers: ${thing}: ${code}`, { message });
}
