// Delivers an OAuth authorization response once to the server facet's matching, still-running attempt.

import { addAbortListener } from "node:events";
import type { OAuthReturn, OAuthReturnHandler } from "./contract.server.ts";

type Pending = {
	readonly redirect: URL;
	readonly signal: AbortSignal;
	readonly finish: (response: OAuthReturn | null) => void;
};

/** Pending OAuth returns owned by one server facet. */
export class OAuthReturns implements OAuthReturnHandler {
	readonly #pending = new Map<string, Pending>();

	/** Registers fresh state before showing the authorization URL. Closing or aborting settles the wait with null. */
	readonly expect: OAuthReturnHandler["expect"] = ({ state, redirectUrl }, signal) => {
		if (signal.aborted) return { response: Promise.resolve(null), close: () => {} };
		if (this.#pending.has(state)) throw new Error("auth: OAuth state is already pending");
		const redirect = new URL(redirectUrl);
		if (redirect.origin === "null") throw new Error("auth: OAuth redirect URL has no origin");
		const { promise: response, resolve } = Promise.withResolvers<OAuthReturn | null>();
		const finish = (result: OAuthReturn | null) => {
			// A handle may outlive its entry, but can never close another entry.
			if (this.#pending.get(state) !== pending) return;
			this.#pending.delete(state);
			abort[Symbol.dispose]();
			resolve(result);
		};
		const close = () => finish(null);
		const abort = addAbortListener(signal, close);
		const pending: Pending = { redirect, signal, finish };
		this.#pending.set(state, pending);
		return { response, close };
	};

	/** Claims a well-formed return using the transport's origin and exact pathname, not values from the query. */
	readonly receive: OAuthReturnHandler["receive"] = ({ origin, path, query }) => {
		const seen = new Set<string>();
		for (const key of query.keys()) {
			if (seen.has(key)) return "invalid";
			seen.add(key);
		}
		const state = query.get("state");
		const code = query.get("code");
		const error = query.get("error");
		const iss = query.get("iss");
		if (!state || code === "" || iss === "" || (code === null) === (error === null)) return "invalid";
		if (!validError(error, query.get("error_description"), query.get("error_uri"))) return "invalid";
		const pending = this.#pending.get(state);
		if (
			pending === undefined ||
			pending.signal.aborted ||
			origin !== pending.redirect.origin ||
			path !== pending.redirect.pathname
		) {
			return "invalid";
		}
		pending.finish(code === null ? null : { code, state, ...(iss === null ? {} : { iss }) });
		return code === null ? "denied" : "received";
	};
}

// RFC 6749 §4.1.2.1: error text is printable ASCII without quotes or backslashes. Never pass it on.
const ERROR_TEXT = /^[\x20\x21\x23-\x5B\x5D-\x7E]+$/;

function validError(error: string | null, description: string | null, uri: string | null): boolean {
	if (error === null) return description === null && uri === null;
	return (
		ERROR_TEXT.test(error) &&
		error.trim() !== "" &&
		(description === null || ERROR_TEXT.test(description)) &&
		(uri === null || (ERROR_TEXT.test(uri) && !uri.includes(" ") && URL.canParse(uri, "https://oauth.invalid")))
	);
}
