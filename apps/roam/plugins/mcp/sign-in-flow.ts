// The MCP servers' sign-in flows (`CredentialFlows`): the MCP server kind's (`MCP_FLOW`), OAuth at the HTTP MCP
// server's authorization server, and the MCP files kind's (`MCP_FILES_FLOW`), for a server an `mcp.json` file names by
// URL, every request of it through the fetch of the machine whose row was pressed: TLS ends on that machine, which
// handles the tokens the exchange answers in transit. Only the kind starts one (`startSignIn`, behind Edit), so a flow
// reads the server's address and last challenge without checking the person. An address that isn't HTTPS signs in only
// on this machine (loopback): a token never travels in clear text. The browser returns to Auth's callback when the
// page's admitted origin is HTTPS, else to a loopback listener. A server signing in with the person's own client always
// returns to loopback, the address registered with their app (`http://127.0.0.1:<its port>/callback`), on whatever
// device the page is: there the pasted return address finishes it; a service's entry (`services.ts`) may name another
// loopback host and the scopes asked for. The authorization server's own words, which may echo
// what was sent, stay out of failures.

import {
	awaitWithContext,
	BACKGROUND_CONTEXT,
	type Ctx,
	isLoopback,
	type JsonValue,
	type KeptFrom,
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
	OAuthRegistrationUnsupportedError,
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
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { type ClientSettings, clientSettings } from "./client-settings.ts";
import { type Challenge, McpConnection } from "./connection.ts";
import { type McpServerId, McpServerKind } from "./contract.ts";
import { type FileCredential, type FileTarget, type McpCredential, PI_CLIENT, targetKey } from "./credential.ts";
import { type KeptChallenge, McpFileCredentials } from "./file-credentials.ts";
import type { McpFilesId } from "./files-kind.ts";
import { messages } from "./messages.ts";
import { clientIdOf, MCP_FILES_FLOW, MCP_FLOW, OAUTH, OAUTH_LOOPBACK } from "./own.ts";
import { McpStore, type StoredServer } from "./store.ts";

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
			const { url, clientId, stored } = await addressOf(server, ctx);
			// Signed in only where device policy lets the server run, and only while it does: the address its thing's
			// fact committed, held from here through completion (a change of it or of its client, or a block, ends the
			// sign-in).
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
				const client = await clientSettings(await ctx.get(Secrets, {}), server, stored, ctx);
				const own = clientId !== "";
				const https = own ? undefined : httpsReturn(method, browserOrigin, returns);
				// Checked again right before OAuth: the waits may have let a block in.
				if (gate.signal.aborted) throw new Refusal(STOPPED);
				refuse();
				const gated: CredentialInteraction = {
					signal: AbortSignal.any([interaction.signal, gate.signal]),
					notify: (notice) => interaction.notify(notice),
					prompt: (question) => interaction.prompt(question),
				};
				const state = await signIn(url, client, challengeOf(challenge), gated, https, fetch).catch(
					async (error: unknown) => {
						if (gate.signal.aborted) throw new Refusal(STOPPED);
						if (error instanceof OAuthRegistrationUnsupportedError) {
							const kept = await (await ctx.get(Things, {})).keptOf({ thing: server }, ctx);
							throw new Refusal(`${REGISTERED_ONLY} ${kept === null ? NAME_IN_SETTINGS : nameInFile(kept)}`);
						}
						throw failureOf(error, own ? "own" : https === undefined ? "loopback" : "https");
					},
				);
				const credential: McpCredential = { url, clientId, state };
				// pi-mcp's state is JSON (its stores write it as files).
				return credential as unknown as JsonValue;
			} finally {
				await watch.stop();
			}
		},
	};
}

/** Why a sign-in stopped while it ran: its server changed, or device policy held it back. */
const STOPPED = "The server changed, or device policy held it back, while you were signing in. Sign in again.";

/** Why a sign-in doesn't start for a server judged `block`: being changed, or held back by device policy. */
function blockedSignIn(block: Block): string {
	return block.reason === "checking"
		? "The server is being changed. Sign in again in a moment."
		: "Device policy doesn't let this server be reached now.";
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
				throw new Refusal("Signing in needs the server's address to start with https://.");
			}
			const credentials = await ctx.get(McpFileCredentials, {});
			const challenge = await credentials.challenge({ files, key: targetKey(target) }, ctx);
			const things = await ctx.get(Things, {});
			const fetch = machineFetch(things, keep, target.workspace, target.machine);
			const https = httpsReturn(method, browserOrigin, returns);
			// As Pi: these files name no client of the person's own (`file-config.ts`).
			const state = await signIn(target.url, {}, keptChallengeOf(challenge), interaction, https, fetch).catch(
				(error: unknown) => {
					if (error instanceof OAuthRegistrationUnsupportedError)
						throw new Refusal(`${REGISTERED_ONLY} ${NAME_ELSEWHERE}`);
					throw failureOf(error, https === undefined ? "loopback" : "https");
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

/**
 * The address of HTTP MCP server `server`, the person's own client ID it signs in with (`""`: as Pi) and the document
 * both are read from: refused for a program, and for clear text off this machine.
 */
async function addressOf(
	server: McpServerId,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<{ readonly url: string; readonly clientId: string; readonly stored: StoredServer }> {
	const stored = await (await ctx.get(McpStore, {})).servers.get(server, ctx);
	if (stored?.transport?.kind !== "http") throw new Refusal("Only an MCP server with a web address signs in.");
	const { url } = stored.transport;
	if (!secure(new URL(url))) throw new Refusal("Signing in needs the server's address to start with https://.");
	return { url, clientId: clientIdOf(stored.transport), stored };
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
	"After signing in, switch back to Pi’s Settings. If the return page doesn't open, copy its address.";
const RETURN_TO_LOCAL =
	"Sign in on the server's page. If your browser then shows a page that can't be opened, copy that page's address.";

/** The question for that address. */
const PASTE = "Paste the address your browser ended on.";

/**
 * Starts OAuth as the client `settings` name (`{}`: Pi) and exchanges the response, regardless of how it reached Pi;
 * its requests go through `fetch`. Where the settings name the scopes, exactly those are asked for: a challenge asking
 * for more (an agent called a tool that writes) never widens them.
 */
async function signIn(
	url: string,
	settings: ClientSettings,
	challenge: OAuthChallenge,
	interaction: CredentialInteraction,
	https: { readonly returns: () => OAuthReturnHandler | undefined; readonly redirectUrl: string } | undefined,
	fetch: MachineFetch,
) {
	const store = memoryStore();
	const client = { serverUrl: url, store, settings, ...PI_CLIENT };
	const target =
		https ??
		(await listenForLoopbackSignIn({
			...client,
			// The server's own words in a failed return stay out, as on Auth's callback.
			renderPage: (page) => returnPageHtml(page.ok ? "received" : "failed"),
		}).catch((error: unknown) => {
			throw settings.callbackPort === undefined ? error : new Refusal(portRefusal(settings.callbackPort, error));
		}));
	try {
		const { resourceMetadataUrl } = challenge;
		const asked: OAuthChallenge =
			settings.scope === undefined
				? challenge
				: { ...(resourceMetadataUrl === undefined ? {} : { resourceMetadataUrl }) };
		const options = {
			...client,
			challenge: asked,
			redirectUrl: target.redirectUrl,
			signal: interaction.signal,
			fetch,
		};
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

/** Why Pi can't sign in as itself where no client registers dynamically; one of the ways out follows. */
const REGISTERED_ONLY = "This service only signs in apps registered beforehand.";

/** The way out for a server of Pi's Settings. */
const NAME_IN_SETTINGS = "In this server's Settings, set Sign-in app to Your own app.";

/** The way out for a server kept from a config file. */
function nameInFile({ layer, file }: KeptFrom): string {
	const whose = layer === "admin" ? `the ${file} of this machine's administrator` : `this Pi's ${file}`;
	return `Name your own app in the server's entry in ${whose}: "oauth": { "clientId": "…" }.`;
}

/** The way out for a server of the agents' mcp.json files, which name no app (`file-config.ts`). */
const NAME_ELSEWHERE =
	"An mcp.json file here can't name one: add the server in Settings (New, MCP server), with Sign-in app set to Your own app.";

/** Why the fixed return port `port` couldn't be listened on, failing with `error`. */
function portRefusal(port: number, error: unknown): string {
	// A trust boundary: Node's errors carry their code untyped.
	const used = error instanceof Error && "code" in error && error.code === "EADDRINUSE";
	return used
		? `Port ${port}, this server's return port, is in use on Pi's machine: by another program, or by someone else ` +
				"signing in here. Close it or wait until they are done, then sign in again."
		: `Pi can't listen on port ${port}, this server's return port. Use another one, registered with your app too.`;
}

/** A refusal of this flow's own, in words for the person. */
class Refusal extends Error {}

/** How a sign-in returned and as whom: to Pi over HTTPS or to loopback as Pi, or to loopback as the person's own app. */
type Way = "https" | "loopback" | "own";

/** What to try after a sign-in that couldn't be finished. */
const HINTS: Readonly<Record<Way, string>> = {
	https: "You can try again using a local return address instead.",
	loopback: "A pasted address must be the whole address your browser ended on.",
	own:
		"Check the client ID, the client secret and the return address registered with your app. A pasted address must " +
		"be the whole address your browser ended on.",
};

/**
 * The error a failed sign-in ends with: a cancel and the flow's own refusals as they are, an OAuth refusal by its code
 * only, anything else (a server unreachable, its answers not fitting, a pasted address that doesn't fit) in general
 * words.
 */
function failureOf(error: unknown, way: Way): Error {
	if (error instanceof McpSignInCancelledError || error instanceof Refusal) return error;
	if (error instanceof OAuthError)
		return new Error(`Signing in to the server failed (${error.code}).${way === "own" ? ` ${HINTS.own}` : ""}`);
	return new Error(`Pi couldn't finish signing in to the server. ${HINTS[way]}`);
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
