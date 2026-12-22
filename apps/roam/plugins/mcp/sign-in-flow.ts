// The MCP servers' sign-in flows (`CredentialFlows`): the MCP server kind's (`MCP_FLOW`), OAuth at the HTTP MCP
// server's authorization server, and the MCP files kind's (`MCP_FILES_FLOW`), for a server an `mcp.json` file names by
// URL, every request of it through the fetch of the machine whose row was pressed: TLS ends on that machine, which
// handles the tokens the exchange answers in transit. Only the kind starts one (`startSignIn`, behind Edit), so a flow
// reads the server's address and last challenge without checking the person. An address that isn't HTTPS signs in only
// on this machine (loopback): a token never travels in clear text. The browser returns to Auth's callback when the
// page's admitted origin is HTTPS, else to a loopback listener. The authorization server's own words, which may echo
// what was sent, stay out of failures.

import {
	awaitWithContext,
	BACKGROUND_CONTEXT,
	type Ctx,
	isLoopback,
	type JsonValue,
	type PiRoamPrincipal,
	type Static,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import type { MachineFetch } from "@earendil-works/pi-roam/v1/environments";
import {
	type Block,
	completeMcpSignIn,
	listenForLoopbackSignIn,
	type McpOAuthServerStore,
	type McpOAuthState,
	McpSignInCancelledError,
	type OAuthChallenge,
	OAuthError,
	runBlock,
	startMcpSignIn,
	ThingBlocks,
	Things,
	waitForLoopbackSignIn,
} from "@earendil-works/pi-roam/v1/server";
import {
	type CredentialFlow,
	type CredentialInteraction,
	OAUTH_CALLBACK_PATH,
	type OAuthReturnHandler,
	returnPageHtml,
} from "@earendil-works/pi-roam/v1/server/auth";
import { type MachineKeep, machineFetch } from "@earendil-works/pi-roam/v1/server/environments";
import { type Challenge, McpConnection } from "./connection.ts";
import { type McpServerId, McpServerKind } from "./contract.ts";
import { type FileCredential, type FileTarget, type McpCredential, PI_CLIENT, targetKey } from "./credential.ts";
import { type KeptChallenge, McpFileCredentials } from "./file-credentials.ts";
import type { McpFilesId } from "./files-kind.ts";
import { messages } from "./messages.ts";
import { MCP_FILES_FLOW, MCP_FLOW, OAUTH, OAUTH_LOOPBACK } from "./own.ts";
import { McpStore } from "./store.ts";

/** The ways both flows sign in: Pi's own return or a loopback one, the paste always beside it. */
const METHODS = [
	{ method: OAUTH, label: messages.message("signInBrowser"), browser: true },
	{ method: OAUTH_LOOPBACK, label: messages.message("signInLoopback"), browser: true },
] as const;

/** The MCP server's sign-in flow, with an explicit loopback/paste option for providers that decline HTTPS. */
export function mcpSignInFlow(returns: () => OAuthReturnHandler | undefined): CredentialFlow {
	return {
		flow: MCP_FLOW,
		// Its failures are its own words, written for the person (`failureOf` below), the server's own kept out.
		failures: "own",
		methods: METHODS,
		run: async (interaction, { thing, method, browserOrigin }, ctx) => {
			// Only the MCP server kind starts this flow for a thing (`startSignIn`): its own id.
			if (thing === null) throw new Refusal("Sign in from the MCP server's settings.");
			const server = thing as McpServerId;
			const url = await addressOf(server, ctx);
			// Signed in only where device policy lets the server run, and only while it does: the address its thing's
			// fact committed, held from here through completion (its change, or a block, ends the sign-in).
			const blocks = await ctx.get(ThingBlocks, { thing: server, kind: McpServerKind.name });
			const refusal = () => runBlock(blocks.judged.value, { kind: "url", url });
			const refuse = () => {
				const block = refusal();
				if (block !== undefined) throw new Refusal(blockedSignIn(block));
			};
			refuse();
			const gate = new AbortController();
			const watch = await blocks.judged.watch(ctx);
			// The judgement told from here on, a failed or ended watch as a block (fail closed); one that came while the
			// watch was taken is checked right after.
			watch.start(async (call) => {
				if (call.kind !== "value" || refusal() !== undefined) gate.abort();
			});
			void watch.closed.then(() => gate.abort());
			try {
				refuse();
				const challenge = await (await ctx.get(McpConnection, { server })).challenge(ctx);
				const https = httpsReturn(method, browserOrigin, returns);
				// Checked again right before OAuth: the challenge's wait may have let a block in.
				if (gate.signal.aborted) throw new Refusal(STOPPED);
				refuse();
				const gated: CredentialInteraction = {
					signal: AbortSignal.any([interaction.signal, gate.signal]),
					notify: (notice) => interaction.notify(notice),
					prompt: (question) => interaction.prompt(question),
				};
				const state = await signIn(url, challengeOf(challenge), gated, https, fetch).catch((error: unknown) => {
					if (gate.signal.aborted) throw new Refusal(STOPPED);
					throw failureOf(error, https !== undefined);
				});
				const credential: McpCredential = { url, state };
				// pi-mcp's state is JSON (its stores write it as files).
				return credential as unknown as JsonValue;
			} finally {
				await watch.stop();
			}
		},
	};
}

/** Why a sign-in stopped while it ran: its server changed, or device policy held it back. */
const STOPPED = "Signing in stopped because the server changed or device policy blocked it. Sign in again.";

/** Why a sign-in doesn't start for a server judged `block`: being changed, or held back by device policy. */
function blockedSignIn(block: Block): string {
	return block.reason === "checking"
		? "The server is being changed. Sign in again in a moment."
		: "Device policy blocks this server now.";
}

/**
 * The sign-in flow of an `mcp.json` file's server by URL: for the server its MCP files thing's `startSignIn` names
 * (`target`: its alias, address, and the machine and place whose row was pressed), every request of it (discovery,
 * metadata, registration, the code exchange) through that machine's fetch, so it reaches what only the machine
 * reaches; the browser step as for an MCP server. It answers the credential with its target (`FileCredential`), which
 * keeping it reads its key from. `keep` is the keeper's side now (`MachineConnections`).
 */
export function mcpFilesSignInFlow(
	returns: () => OAuthReturnHandler | undefined,
	keep: () => MachineKeep,
): CredentialFlow {
	return {
		flow: MCP_FILES_FLOW,
		failures: "own",
		methods: METHODS,
		run: async (interaction, { thing, method, browserOrigin, target: given }, ctx) => {
			// Only the MCP files kind starts this flow for a thing (`startSignIn`), with a target of its own making.
			if (thing === null || given === undefined) throw new Refusal("Sign in from the mcp.json settings.");
			const files = thing as McpFilesId;
			const target = given as FileTarget;
			if (!secure(new URL(target.url))) {
				throw new Refusal("To sign in, change the server's address to start with https://.");
			}
			const credentials = await ctx.get(McpFileCredentials, {});
			const challenge = await credentials.challenge({ files, key: targetKey(target) }, ctx);
			const things = await ctx.get(Things, {});
			const fetch = machineFetch(things, keep, target.workspace, target.machine);
			const https = httpsReturn(method, browserOrigin, returns);
			const state = await signIn(target.url, keptChallengeOf(challenge), interaction, https, fetch).catch(
				(error: unknown) => {
					throw failureOf(error, https !== undefined);
				},
			);
			const credential: FileCredential = { target, state };
			// pi-mcp's state is JSON (its stores write it as files); the target is the files kind's JSON.
			return credential as unknown as JsonValue;
		},
	};
}

/** Pi's own return, only on an HTTPS page; a page on this machine signs in through a loopback listener. */
function httpsReturn(method: string, browserOrigin: string | undefined, returns: () => OAuthReturnHandler | undefined) {
	return method === OAUTH && browserOrigin?.startsWith("https://") === true
		? { returns, redirectUrl: new URL(OAUTH_CALLBACK_PATH, browserOrigin).href }
		: undefined;
}

/** The address of HTTP MCP server `server`: refused for a program, and for clear text off this machine. */
async function addressOf(server: McpServerId, ctx: Ctx<PiRoamPrincipal>): Promise<string> {
	const stored = await (await ctx.get(McpStore, {})).servers.get(server, ctx);
	if (stored?.transport?.kind !== "http")
		throw new Refusal("Pi can only sign in to an MCP server with a web address.");
	const { url } = stored.transport;
	if (!secure(new URL(url))) throw new Refusal("To sign in, change the server's address to start with https://.");
	return url;
}

/** Whether `url` keeps a token from travelling in clear text: HTTPS, or HTTP on this machine. */
function secure(url: URL): boolean {
	return url.protocol === "https:" || isLoopback(url);
}

/** A challenge as pi-mcp takes it. */
function challengeOf(challenge: Challenge): OAuthChallenge {
	const { resourceMetadataUrl, scope, error } = challenge;
	return {
		...(resourceMetadataUrl === undefined ? {} : { resourceMetadataUrl: new URL(resourceMetadataUrl) }),
		...(scope === undefined ? {} : { scope }),
		...(error === undefined ? {} : { error }),
	};
}

/** A kept challenge as pi-mcp takes it (`""`: none). */
function keptChallengeOf({ resourceMetadataUrl, scope, error }: Static<typeof KeptChallenge>): OAuthChallenge {
	return {
		...(resourceMetadataUrl === "" || !URL.canParse(resourceMetadataUrl)
			? {}
			: { resourceMetadataUrl: new URL(resourceMetadataUrl) }),
		...(scope === "" ? {} : { scope }),
		...(error === "" ? {} : { error }),
	};
}

/** What the address step says if the browser returns to Pi (HTTPS), or can only open loopback on Pi's own machine. */
const RETURN_TO_PI =
	"After signing in, go back to Pi's Settings. If your browser then shows a page that can't be opened, copy that page's address.";
const RETURN_TO_LOCAL =
	"Sign in on the server's page. If your browser then shows a page that can't be opened, copy that page's address.";

/** The question for that address. */
const PASTE = "Paste the address your browser ended on.";

/** Starts OAuth and exchanges the response, regardless of how it reached Pi; its requests go through `fetch`. */
async function signIn(
	url: string,
	challenge: OAuthChallenge,
	interaction: CredentialInteraction,
	https: { readonly returns: () => OAuthReturnHandler | undefined; readonly redirectUrl: string } | undefined,
	fetch: MachineFetch,
) {
	const store = memoryStore();
	const client = { serverUrl: url, store, settings: {}, ...PI_CLIENT };
	const target =
		https ??
		(await listenForLoopbackSignIn({
			...client,
			// The server's own words in a failed return stay out, as on Auth's callback.
			renderPage: (page) => returnPageHtml(page.ok ? "received" : "failed"),
		}));
	try {
		const options = { ...client, challenge, redirectUrl: target.redirectUrl, signal: interaction.signal, fetch };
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
			interaction.notify({ type: "progress", message: "Finishing sign-in…" });
			await completeMcpSignIn({ ...options, authorization: start, response });
		}
	} finally {
		if ("callback" in target) await target.callback.close();
	}
	const state = await store.load();
	if (state?.tokens === undefined) throw new Refusal("The server didn't finish the sign-in. Try again.");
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
	if (returns === undefined)
		throw new Refusal(
			"Pi can't receive the sign-in from your browser here. Choose “Use a local return address instead”.",
		);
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
				throw new Refusal(
					"That address doesn't match this sign-in. Paste the whole address your browser ended on.",
				);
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
	if (error instanceof OAuthError) return new Error(`Signing in to the server failed (${error.code}). Try again.`);
	return new Error(
		https
			? "Pi couldn't finish signing in to the server. You can try again using a local return address instead."
			: "Pi couldn't finish signing in to the server. If you pasted an address, paste the whole address your browser ended on.",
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
