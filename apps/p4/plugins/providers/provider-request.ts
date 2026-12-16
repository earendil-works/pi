// One request's configured headers from a model provider's configuration, on the server, laid with `Authorization`
// over the request's auth as pi's `withConfiguredAuth` does. An owner's `"$NAME"` or `"!command"` value stored
// before such values were unsupported is a problem of the request (`KeyProblem`), never sent as it is.

import { type MessageData, PluginError, type ThingId } from "@earendil-works/p4/v1";
import type { KeyProblem, RequestAuth } from "./contract.ts";
import { messages } from "./messages.ts";
import type { StoredHeader } from "./own.server.ts";
import { providersPlugin } from "./plugin.ts";

/** A provider's configured headers for one request, or the first header that is an unsupported value. */
export type HeadersOutcome =
	| { readonly kind: "headers"; readonly headers: Record<string, string> }
	| { readonly kind: "problem"; readonly problem: KeyProblem };

/** Configured headers `headers` for one request: each plain one as typed; an owner's value is a problem. */
export function configuredHeaders(headers: readonly StoredHeader[]): HeadersOutcome {
	const resolved: Record<string, string> = {};
	for (const header of headers) {
		if (header.kind === "config-value") {
			return { kind: "problem", problem: { in: "header", header: header.name, kind: "unsupported" } };
		}
		resolved[header.name] = header.value;
	}
	return { kind: "headers", headers: resolved };
}

/**
 * `auth` with configured headers `headers` over its own (`null` values kept: pi-ai's markers) and, with `authHeader`,
 * `Authorization: Bearer <key>` (pi's `withConfiguredAuth`; refused without a key).
 */
export function withConfiguredAuth(
	thing: ThingId,
	auth: RequestAuth,
	headers: Readonly<Record<string, string>> | undefined,
	authHeader: boolean,
): RequestAuth {
	let merged: Record<string, string | null> | undefined =
		auth.auth.headers !== undefined || headers !== undefined ? { ...auth.auth.headers, ...headers } : undefined;
	if (authHeader) {
		const key = auth.auth.apiKey;
		if (key === undefined || key === "") throw refusal("auth-header", thing, messages.message("authHeaderNoKey"));
		merged = { ...merged, Authorization: `Bearer ${key}` };
	}
	return merged === undefined ? auth : { ...auth, auth: { ...auth.auth, headers: merged } };
}

/** The refusal of a request whose key or header met `problem`: value-free. */
export function problemRefusal(thing: ThingId, problem: KeyProblem): PluginError {
	return problem.in === "key"
		? refusal("value-unsupported", thing, messages.message("keyUnsupported"))
		: refusal("value-unsupported", thing, messages.message("headerUnsupported", problem.header ?? ""));
}

/** A refusal of model provider `thing`'s request, coded `pi.providers.<code>`, its text `message`. */
export function refusal(code: string, thing: ThingId, message: MessageData): PluginError {
	return new PluginError(providersPlugin.id(code), `providers: ${thing}: ${code}`, { message });
}
