/**
 * Loopback OAuth redirect handler shared by the browser sign-in flows, and the adapter for an app that catches the
 * redirect itself (`AuthInteraction.catchRedirect`).
 *
 * NOTE: This module uses node:http. It is only reachable through the lazily
 * loaded OAuth flow modules, never from browser-facing entry points.
 */

import { createServer, type ServerResponse } from "node:http";
import { oauthErrorHtml, oauthSuccessHtml } from "../../utils/oauth-page.ts";
import type { AuthRedirectAccepts, ProviderAuthInteraction } from "../types.ts";

export interface OAuthCallbackServerOptions<T> {
	/** Provider name used on the browser page, for example `OpenAI`. */
	providerName: string;
	/** Address to listen on. */
	host: string;
	/** Port to listen on; `0` picks a free port. */
	port: number;
	path: string;
	/** Host in `redirectUri` when it differs from `host`, for example `localhost`. */
	redirectHost?: string;
	/** Expected `state` parameter. Omit when the provider does not send one. */
	state?: string;
	/**
	 * Finishes the sign-in with the received code before the browser page is sent, so the page can
	 * show exchange failures. Pass `async (code) => code` to exchange the code later. Gets the
	 * `redirectUri` the token request repeats.
	 */
	complete: (code: string, redirectUri: string) => Promise<T>;
	signal?: AbortSignal;
	timeoutMs?: number;
}

export interface OAuthCallbackServer<T> {
	redirectUri: string;
	/**
	 * Resolves with the result of `complete`, or `undefined` after `cancel()`. Rejects when the provider
	 * redirects with an error, `complete` fails, the signal aborts, or the timeout elapses.
	 */
	wait(): Promise<T | undefined>;
	/** Stop waiting for the browser unless a callback is already being completed. */
	cancel(): void;
	close(): void;
}

function sendPage(response: ServerResponse, status: number, html: string): void {
	response.writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
	response.end(html);
}

export async function startOAuthCallbackServer<T>(
	options: OAuthCallbackServerOptions<T>,
): Promise<OAuthCallbackServer<T>> {
	const { providerName, signal } = options;
	if (signal?.aborted) throw new Error("Login cancelled");

	let resolveWait: (value: T | undefined) => void = () => {};
	let rejectWait: (error: Error) => void = () => {};
	const waitPromise = new Promise<T | undefined>((resolve, reject) => {
		resolveWait = resolve;
		rejectWait = reject;
	});
	// A cancelled or closed wait may never be observed.
	waitPromise.catch(() => undefined);

	let claimed = false;
	let redirectUri = "";
	let settled = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const onAbort = () => finish({ error: new Error("Login cancelled") });
	const finish = (result: { value: T | undefined } | { error: Error }): void => {
		if (settled) return;
		settled = true;
		if (timer) clearTimeout(timer);
		signal?.removeEventListener("abort", onAbort);
		if ("error" in result) rejectWait(result.error);
		else resolveWait(result.value);
	};

	const server = createServer((request, response) => {
		void (async () => {
			const url = new URL(request.url ?? "/", "http://localhost");
			if (request.method !== "GET" || url.pathname !== options.path) {
				sendPage(response, 404, oauthErrorHtml("Callback route not found."));
				return;
			}
			if (options.state !== undefined && url.searchParams.get("state") !== options.state) {
				sendPage(response, 400, oauthErrorHtml("State mismatch."));
				return;
			}
			if (claimed || settled) {
				sendPage(response, 409, oauthErrorHtml("This sign-in has already been handled."));
				return;
			}
			const error = url.searchParams.get("error");
			if (error) {
				const description = url.searchParams.get("error_description") ?? error;
				sendPage(response, 400, oauthErrorHtml(`${providerName} authorization failed.`, description));
				finish({ error: new Error(`${providerName} authorization failed: ${description}`) });
				return;
			}
			const code = url.searchParams.get("code");
			if (!code) {
				sendPage(response, 400, oauthErrorHtml("Missing authorization code."));
				return;
			}
			claimed = true;
			try {
				const value = await options.complete(code, redirectUri);
				sendPage(response, 200, oauthSuccessHtml(`Signed in to ${providerName}. You may now close this page.`));
				finish({ value });
			} catch (error) {
				const failure = error instanceof Error ? error : new Error(String(error));
				sendPage(response, 502, oauthErrorHtml(`${providerName} sign-in failed.`, failure.message));
				finish({ error: failure });
			}
		})();
	});

	await new Promise<void>((resolve, reject) => {
		server.once("error", reject);
		server.listen(options.port, options.host, () => {
			server.off("error", reject);
			resolve();
		});
	});
	const address = server.address();
	if (!address || typeof address === "string") {
		server.close();
		throw new Error("OAuth callback server did not bind to TCP");
	}

	server.on("error", (error) => finish({ error }));
	signal?.addEventListener("abort", onAbort, { once: true });
	if (options.timeoutMs !== undefined) {
		timer = setTimeout(() => finish({ error: new Error(`${providerName} sign-in timed out`) }), options.timeoutMs);
	}
	const redirectHost = options.redirectHost ?? options.host;
	redirectUri = `http://${redirectHost.includes(":") ? `[${redirectHost}]` : redirectHost}:${address.port}${options.path}`;
	return {
		redirectUri,
		wait: () => waitPromise,
		cancel: () => {
			if (!claimed) finish({ value: undefined });
		},
		close: () => {
			finish({ error: new Error("OAuth callback server closed") });
			server.close();
			// close() only stops accepting new connections. A browser may keep a connection open that has not
			// sent a request (a preconnect or a spare keep-alive socket), and Node does not count it as idle.
			// It stays attached to this server, so the callback of a later login on the same port can arrive
			// here and fail with "State mismatch.". The callback page has been sent by now, so drop them all.
			server.closeAllConnections();
		},
	};
}

export interface AppOAuthRedirectOptions<T> {
	/** Provider name used in error messages, for example `Radius`. */
	providerName: string;
	accepts: AuthRedirectAccepts;
	/** Expected `state` parameter. Omit when the provider does not send one. */
	state?: string;
	/** As the callback server's `complete`, with the app's redirect URI. */
	complete: (code: string, redirectUri: string) => Promise<T>;
}

/**
 * Ask the app to catch the browser's redirect (`AuthInteraction.catchRedirect`). Resolves undefined when the app has no
 * catcher or cannot catch this request; the flow then starts its own callback server. The result behaves as a
 * callback server, so `waitForCallbackOrManualInput` races it against the pasted redirect URL. The request's signal
 * aborts once the flow no longer waits: the redirect was handled, the code was pasted, or the login ended.
 */
export async function catchOAuthRedirectInApp<T>(
	interaction: ProviderAuthInteraction,
	options: AppOAuthRedirectOptions<T>,
): Promise<OAuthCallbackServer<T> | undefined> {
	if (!interaction.catchRedirect) return undefined;
	const stop = new AbortController();
	const signal = AbortSignal.any([interaction.signal, stop.signal]);
	const redirect = await interaction.catchRedirect({ accepts: options.accepts, state: options.state, signal });
	if (!redirect) {
		stop.abort();
		return undefined;
	}

	let claimed = false;
	const caught = redirect.wait().then((address) => {
		claimed = true;
		const code = authorizationCodeFromRedirect(address, options.providerName, options.state);
		return options.complete(code, redirect.uri);
	});
	const cancelled = Promise.withResolvers<undefined>();
	const ended = new Promise<never>((_, reject) => {
		const onEnd = () => reject(new Error(interaction.signal.aborted ? "Login cancelled" : "OAuth redirect closed"));
		if (signal.aborted) onEnd();
		else signal.addEventListener("abort", onEnd, { once: true });
	});
	const result = Promise.race([caught, cancelled.promise, ended]).finally(() => stop.abort());
	// A cancelled or closed wait may never be observed.
	result.catch(() => undefined);
	return {
		redirectUri: redirect.uri,
		wait: () => result,
		cancel: () => {
			if (!claimed) cancelled.resolve(undefined);
		},
		close: () => stop.abort(),
	};
}

/**
 * The authorization code in the address the browser was sent back to, caught by the app or pasted by the user.
 * Throws when the address carries another `state` than `state` (when given), the provider's `error`, or no code.
 */
export function authorizationCodeFromRedirect(
	address: string,
	providerName: string,
	state: string | undefined,
): string {
	let url: URL;
	try {
		url = new URL(address.trim());
	} catch {
		throw new Error("Expected the full address from the browser's address bar");
	}
	if (state !== undefined && url.searchParams.get("state") !== state) throw new Error("State mismatch");
	const error = url.searchParams.get("error");
	if (error) {
		throw new Error(`${providerName} authorization failed: ${url.searchParams.get("error_description") ?? error}`);
	}
	const code = url.searchParams.get("code");
	if (!code) throw new Error("Missing authorization code");
	return code;
}

/**
 * Wait for the browser callback, or for the user to paste the code or redirect URL when the browser
 * cannot reach the loopback server (for example over SSH). Without a callback server only the manual
 * prompt is used.
 */
export async function waitForCallbackOrManualInput<T>(
	interaction: ProviderAuthInteraction,
	callback: OAuthCallbackServer<T> | undefined,
	prompt: { message: string; placeholder: string },
): Promise<{ type: "callback"; value: T } | { type: "manual"; input: string }> {
	const manualAbort = new AbortController();
	let manualError: Error | undefined;
	const manual = interaction
		.prompt({ type: "manual_code", ...prompt, signal: manualAbort.signal })
		.then((input) => {
			callback?.cancel();
			return input;
		})
		.catch((error: unknown) => {
			manualError = error instanceof Error ? error : new Error(String(error));
			callback?.cancel();
			return undefined;
		});
	try {
		const value = await callback?.wait();
		if (manualError) throw manualError;
		if (value !== undefined) return { type: "callback", value };
		const input = await manual;
		if (manualError) throw manualError;
		return { type: "manual", input: input ?? "" };
	} finally {
		manualAbort.abort();
	}
}
