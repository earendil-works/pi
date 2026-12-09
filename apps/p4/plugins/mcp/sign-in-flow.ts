// The MCP server's sign-in flow (`CredentialFlows`, named as the kind: `MCP_FLOW`): OAuth at the authorization server of
// the HTTP MCP server the person's attempt names (its stored address; the attempt makes nothing, `signIn` checks the
// person). Pi's server listens on a loopback address for the browser's return, which only a browser on Pi's own
// machine reaches; any other browser ends on a page that doesn't open, whose address the person pastes. Either one
// completes the sign-in. It answers the credential (`McpCredential`): the address and pi-mcp's OAuth state there.

import type { Ctx, JsonValue, P4Principal, ThingId } from "@earendil-works/p4/v1";
import {
	type CredentialFlow,
	type CredentialInteraction,
	completeMcpSignIn,
	listenForLoopbackSignIn,
	type McpOAuthServerStore,
	type McpOAuthState,
	startMcpSignIn,
	waitForLoopbackSignIn,
} from "@earendil-works/p4/v1/server";
import { MCP_FLOW, type McpServerId } from "./contract.ts";
import { type McpCredential, PI_CLIENT } from "./credential.ts";
import { messages } from "./messages.ts";
import { McpStore } from "./store.ts";

/** The MCP server's sign-in flow (see the file's head): one method, OAuth in the browser. */
export const mcpSignInFlow: CredentialFlow = {
	flow: MCP_FLOW,
	methods: [{ method: "oauth", label: messages.message("signInBrowser") }],
	run: async (interaction, { thing }, ctx) => {
		const url = await addressOf(thing, ctx);
		const credential: McpCredential = { url, state: await signIn(url, memoryStore(), interaction) };
		// pi-mcp's state is JSON (its stores write it as files).
		return credential as unknown as JsonValue;
	},
};

/** The address of the HTTP MCP server `thing` (refused for any other thing, and for a program). */
async function addressOf(thing: ThingId | null, ctx: Ctx<P4Principal>): Promise<string> {
	// Only an MCP server's id has data in the store: any other thing's answers none.
	const stored =
		thing === null ? undefined : await (await ctx.get(McpStore, {})).servers.get(thing as McpServerId, ctx);
	if (stored?.transport?.kind !== "http") throw new Error("Only an MCP server with a web address signs in.");
	return stored.transport.url;
}

/** What the address step says, for a browser elsewhere than on Pi's machine. */
const INSTRUCTIONS =
	"Sign in on the server's page. If your browser then shows a page that can't be opened, copy that page's address.";

/** The question for that address. */
const PASTE = "Paste the address your browser ended on.";

/**
 * Signs in at the MCP server at `url` with `store` (empty: the browser step always comes): the address to open, then
 * the browser's return to the loopback address or the address the person pastes, whichever comes first. Its state.
 */
async function signIn(url: string, store: McpOAuthServerStore, interaction: CredentialInteraction) {
	const client = { serverUrl: url, store, settings: {}, ...PI_CLIENT };
	const loopback = await listenForLoopbackSignIn(client);
	try {
		const options = { ...client, redirectUrl: loopback.redirectUrl, signal: interaction.signal };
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
	if (state?.tokens === undefined) throw new Error("The server's sign-in gave Pi no tokens.");
	return state;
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
