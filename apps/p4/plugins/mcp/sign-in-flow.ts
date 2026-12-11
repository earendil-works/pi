// The MCP server's sign-in flow (`CredentialFlows`, named as the kind: `MCP_FLOW`): OAuth at the authorization server of
// the HTTP MCP server the attempt is for. Only the kind starts it (`startSignIn`, behind Edit), so the flow reads the
// server's stored address and last challenge (its resource metadata and scope, `McpConnection`) without checking the
// person. An address that isn't HTTPS signs in only on this machine (loopback): a token never travels in clear text.
// Pi's server listens on a loopback address for the browser's return, which only a browser on Pi's own machine reaches;
// any other browser ends on a page that doesn't open, whose address the person pastes. Either one completes the
// sign-in. It answers the credential (`McpCredential`): the address and pi-mcp's OAuth state there. What it tells the
// person is English, as the providers' prompts and notices carry text, not messages; a failure says only what kind of
// failure it was (an authorization server's own words, which may echo what was sent, stay out).

import type { Ctx, JsonValue, P4Principal } from "@earendil-works/p4/v1";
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
import type { CredentialFlow, CredentialInteraction } from "@earendil-works/p4/v1/server/providers";
import { type Challenge, McpConnection } from "./connection.ts";
import type { McpServerId } from "./contract.ts";
import { type McpCredential, PI_CLIENT } from "./credential.ts";
import { messages } from "./messages.ts";
import { MCP_FLOW } from "./own.ts";
import { McpStore } from "./store.ts";

/** The MCP server's sign-in flow (see the file's head): one method, OAuth in the browser. */
export const mcpSignInFlow: CredentialFlow = {
	flow: MCP_FLOW,
	methods: [{ method: "oauth", label: messages.message("signInBrowser") }],
	run: async (interaction, { thing }, ctx) => {
		// Only the MCP server kind starts this flow for a thing (`startSignIn`): its own id.
		if (thing === null) throw new Refusal("Sign in from the MCP server's settings.");
		const server = thing as McpServerId;
		const url = await addressOf(server, ctx);
		const challenge = await (await ctx.get(McpConnection, { server })).challenge(ctx);
		const state = await signIn(url, challengeOf(challenge), interaction).catch((error: unknown) => {
			throw failureOf(error);
		});
		const credential: McpCredential = { url, state };
		// pi-mcp's state is JSON (its stores write it as files).
		return credential as unknown as JsonValue;
	},
};

/** The address of HTTP MCP server `server`: refused for a program, and for clear text off this machine. */
async function addressOf(server: McpServerId, ctx: Ctx<P4Principal>): Promise<string> {
	const stored = await (await ctx.get(McpStore, {})).servers.get(server, ctx);
	if (stored?.transport?.kind !== "http") throw new Refusal("Only an MCP server with a web address signs in.");
	const { url } = stored.transport;
	if (!secure(new URL(url))) throw new Refusal("A sign-in needs the server's address to start with https://.");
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

/** What the address step says, for a browser elsewhere than on Pi's machine. */
const INSTRUCTIONS =
	"Sign in on the server's page. If your browser then shows a page that can't be opened, copy that page's address.";

/** The question for that address. */
const PASTE = "Paste the address your browser ended on.";

/**
 * Signs in at the MCP server at `url` after its `challenge`, with a store of its own (empty: the browser step always
 * comes): the address to open, then the browser's return to the loopback address or the address the person pastes,
 * whichever comes first. Its state.
 */
async function signIn(url: string, challenge: OAuthChallenge, interaction: CredentialInteraction) {
	const store = memoryStore();
	const client = { serverUrl: url, store, settings: {}, ...PI_CLIENT };
	const loopback = await listenForLoopbackSignIn(client);
	try {
		const options = { ...client, challenge, redirectUrl: loopback.redirectUrl, signal: interaction.signal };
		const start = await startMcpSignIn(options);
		if (start.kind === "redirect") {
			interaction.notify({ type: "auth_url", url: start.authorizationUrl, instructions: INSTRUCTIONS });
			const response = await waitForLoopbackSignIn({
				callback: loopback.callback,
				authorization: start,
				promptForRedirectUrl: (signal) =>
					interaction.prompt({ type: "manual_code", message: PASTE, placeholder: start.redirectUrl, signal }),
				signal: interaction.signal,
			});
			interaction.notify({ type: "progress", message: "Finishing the sign-in…" });
			await completeMcpSignIn({ ...options, authorization: start, response });
		}
	} finally {
		await loopback.callback.close();
	}
	const state = await store.load();
	if (state?.tokens === undefined) throw new Refusal("The server's sign-in gave Pi no tokens.");
	return state;
}

/** A refusal of this flow's own, in words for the person. */
class Refusal extends Error {}

/**
 * The error a failed sign-in ends with: a cancel and the flow's own refusals as they are, an OAuth refusal by its code
 * only, anything else (a server unreachable, its answers not fitting, a pasted address that doesn't fit) in general
 * words.
 */
function failureOf(error: unknown): Error {
	if (error instanceof McpSignInCancelledError || error instanceof Refusal) return error;
	if (error instanceof OAuthError) return new Error(`The server's sign-in refused it (${error.code}).`);
	return new Error(
		"Pi couldn't complete the server's sign-in. A pasted address must be the whole address your browser ended on.",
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
