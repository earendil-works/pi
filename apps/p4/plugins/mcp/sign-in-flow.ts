// The MCP server's sign-in flow (`CredentialFlows`, named as the kind: `MCP_FLOW`): OAuth at the authorization server
// of the HTTP MCP server the attempt is for. Only the kind starts it (`startSignIn`, behind Edit), so the flow reads
// the server's stored address and last challenge (its resource metadata and scope, `McpConnection`) without checking
// the person. An address that isn't HTTPS signs in only on this machine (loopback): a token never travels in clear
// text. The browser returns to Auth's callback on the page's admitted origin when that is HTTPS (`OAUTH_CALLBACK_PATH`,
// delivered through Auth's `OAuthReturnReceiver`), else to a loopback listener. In either case the person can paste the
// return address instead. It answers the credential (`McpCredential`): the address and pi-mcp's OAuth state there.
// Auth's prompts and notices carry text, not messages. The authorization server's own words, which may echo what was
// sent, stay out of failures.

import {
	awaitWithContext,
	BACKGROUND_CONTEXT,
	type Ctx,
	type JsonValue,
	type P4Principal,
	withAbortSignal,
} from "@earendil-works/p4/v1";
import {
	completeMcpSignIn,
	listenForLoopbackSignIn,
	type McpOAuthServerStore,
	type McpOAuthState,
	McpSignInCancelledError,
	type OAuthChallenge,
	OAuthError,
	startMcpSignIn,
	waitForLoopbackSignIn,
} from "@earendil-works/p4/v1/server";
import {
	type CredentialFlow,
	type CredentialInteraction,
	OAUTH_CALLBACK_PATH,
	type OAuthReturnHandler,
} from "@earendil-works/p4/v1/server/auth";
import { type Challenge, McpConnection } from "./connection.ts";
import type { McpServerId } from "./contract.ts";
import { type McpCredential, PI_CLIENT } from "./credential.ts";
import { messages } from "./messages.ts";
import { MCP_FLOW, OAUTH, OAUTH_LOOPBACK } from "./own.ts";
import { McpStore } from "./store.ts";

/** The MCP server's sign-in flow, with an explicit loopback/paste option for providers that decline HTTPS. */
export function mcpSignInFlow(returns: () => OAuthReturnHandler | undefined): CredentialFlow {
	return {
		flow: MCP_FLOW,
		// Its failures are its own words, written for the person (`failureOf` below), the server's own kept out.
		failures: "own",
		methods: [
			{ method: OAUTH, label: messages.message("signInBrowser"), browser: true },
			{ method: OAUTH_LOOPBACK, label: messages.message("signInLoopback"), browser: true },
		],
		run: async (interaction, { thing, method, browserOrigin }, ctx) => {
			// Only the MCP server kind starts this flow for a thing (`startSignIn`): its own id.
			if (thing === null) throw new Refusal("Sign in from the MCP server's settings.");
			const server = thing as McpServerId;
			const url = await addressOf(server, ctx);
			const challenge = await (await ctx.get(McpConnection, { server })).challenge(ctx);
			// Pi's own return only on an HTTPS page; a page on this machine signs in through a loopback listener.
			const https =
				method === OAUTH && browserOrigin?.startsWith("https://") === true
					? { returns, redirectUrl: new URL(OAUTH_CALLBACK_PATH, browserOrigin).href }
					: undefined;
			const state = await signIn(url, challengeOf(challenge), interaction, https).catch((error: unknown) => {
				throw failureOf(error, https !== undefined);
			});
			const credential: McpCredential = { url, state };
			// pi-mcp's state is JSON (its stores write it as files).
			return credential as unknown as JsonValue;
		},
	};
}

/** The address of HTTP MCP server `server`: refused for a program, and for clear text off this machine. */
async function addressOf(server: McpServerId, ctx: Ctx<P4Principal>): Promise<string> {
	const stored = await (await ctx.get(McpStore, {})).servers.get(server, ctx);
	if (stored?.transport?.kind !== "http") throw new Refusal("Only an MCP server with a web address signs in.");
	const { url } = stored.transport;
	if (!secure(new URL(url))) throw new Refusal("Signing in needs the server's address to start with https://.");
	return url;
}

/** Whether `url` keeps a token from travelling in clear text: HTTPS, or HTTP on this machine. */
function secure(url: URL): boolean {
	return url.protocol === "https:" || LOOPBACK.has(url.hostname);
}

/** This machine's own host names. */
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** A challenge as pi-mcp takes it. */
function challengeOf(challenge: Challenge): OAuthChallenge {
	const { resourceMetadataUrl, scope, error } = challenge;
	return {
		...(resourceMetadataUrl === undefined ? {} : { resourceMetadataUrl: new URL(resourceMetadataUrl) }),
		...(scope === undefined ? {} : { scope }),
		...(error === undefined ? {} : { error }),
	};
}

/** What the address step says if the browser returns to Pi (HTTPS), or can only open loopback on Pi's own machine. */
const RETURN_TO_PI =
	"After signing in, switch back to Pi’s Settings. If the return page doesn't open, copy its address.";
const RETURN_TO_LOCAL =
	"Sign in on the server's page. If your browser then shows a page that can't be opened, copy that page's address.";

/** The question for that address. */
const PASTE = "Paste the address your browser ended on.";

/** Starts OAuth and exchanges the response, regardless of how it reached Pi. */
async function signIn(
	url: string,
	challenge: OAuthChallenge,
	interaction: CredentialInteraction,
	https: { readonly returns: () => OAuthReturnHandler | undefined; readonly redirectUrl: string } | undefined,
) {
	const store = memoryStore();
	const client = { serverUrl: url, store, settings: {}, ...PI_CLIENT };
	const target = https ?? (await listenForLoopbackSignIn(client));
	try {
		const options = { ...client, challenge, redirectUrl: target.redirectUrl, signal: interaction.signal };
		const start = await startMcpSignIn(options);
		if (start.kind === "redirect") {
			const announce = () =>
				interaction.notify({
					type: "auth_url",
					url: start.authorizationUrl,
					instructions: https === undefined ? RETURN_TO_LOCAL : RETURN_TO_PI,
				});
			const prompt = (signal: AbortSignal) =>
				interaction.prompt({ type: "manual_code", message: PASTE, placeholder: start.redirectUrl, signal });
			if ("callback" in target) announce();
			const response = await ("returns" in target
				? waitForHttps(target.returns(), start, interaction.signal, announce, prompt)
				: waitForLoopbackSignIn({
						callback: target.callback,
						authorization: start,
						promptForRedirectUrl: prompt,
						signal: interaction.signal,
					}));
			interaction.notify({ type: "progress", message: "Finishing signing in…" });
			await completeMcpSignIn({ ...options, authorization: start, response });
		}
	} finally {
		if ("callback" in target) await target.callback.close();
	}
	const state = await store.load();
	if (state?.tokens === undefined) throw new Refusal("Signing in to the server gave Pi no tokens.");
	return state;
}

/** Races the HTTPS return and the paste, withdrawing the other path when either one wins. */
async function waitForHttps(
	returns: OAuthReturnHandler | undefined,
	authorization: { readonly state: string; readonly redirectUrl: string },
	signal: AbortSignal,
	announce: () => void,
	prompt: (signal: AbortSignal) => Promise<string>,
) {
	if (signal.aborted) throw new McpSignInCancelledError();
	if (returns === undefined) throw new Refusal("Pi’s browser return is unavailable. Try a local return address.");
	const browser = returns.expect(authorization, signal);
	const answered = new AbortController();
	try {
		announce();
		const pasted = prompt(AbortSignal.any([signal, answered.signal])).then((url) => {
			if (!url.trim()) throw new McpSignInCancelledError();
			const pastedUrl = URL.parse(url.trim());
			// A prompt may answer only its own attempt, even when the server's receiver is shared.
			if (
				pastedUrl === null ||
				pastedUrl.searchParams.get("state") !== authorization.state ||
				returns.receive({ origin: pastedUrl.origin, path: pastedUrl.pathname, query: pastedUrl.searchParams }) ===
					"invalid"
			) {
				throw new Refusal("Paste the whole return address your browser ended on this time.");
			}
			return browser.response;
		});
		const response = await awaitWithContext(
			Promise.race([browser.response, pasted]),
			withAbortSignal(signal, BACKGROUND_CONTEXT),
		);
		if (signal.aborted) throw new McpSignInCancelledError();
		if (response === null) throw new Refusal("The server refused to sign you in.");
		return response;
	} finally {
		browser.close();
		answered.abort();
	}
}

/** A refusal of this flow's own, in words for the person. */
class Refusal extends Error {}

/**
 * The error a failed sign-in ends with: a cancel and the flow's own refusals as they are, an OAuth refusal by its code
 * only, anything else (a server unreachable, its answers not fitting, a pasted address that doesn't fit) in general
 * words.
 */
function failureOf(error: unknown, https: boolean): Error {
	if (error instanceof McpSignInCancelledError || error instanceof Refusal) return error;
	if (error instanceof OAuthError) return new Error(`Signing in to the server failed (${error.code}).`);
	return new Error(
		https
			? "Pi couldn't finish signing in to the server. You can try again using a local return address instead."
			: "Pi couldn't finish signing in to the server. A pasted address must be the whole address your browser ended on.",
	);
}

/** A sign-in's own store, in memory: one sign-in, so its refresh lock has nobody to keep out. */
function memoryStore(): McpOAuthServerStore {
	let state: McpOAuthState | undefined;
	return {
		load: () => (state === undefined ? undefined : structuredClone(state)),
		save: (next) => {
			state = structuredClone(next);
		},
		withRefreshLock: (fn) => fn(),
	};
}
