// The fake MCP server over HTTP that asks for a sign-in (`fake-tools.ts` says what it answers), with its own OAuth
// authorization server at the same origin, on a port of 127.0.0.1: protected resource and authorization server
// metadata, dynamic client registration, an authorization that redirects at once (no person at a page), exact redirect
// URI and PKCE checks, and rotating refresh tokens (each used once). `/mcp` answers only a request carrying an access
// token it issued and has not let run out (`expire`), else 401 with its resource metadata's address. `refuseRefresh`
// answers every refresh with `invalid_grant`, as a revoked grant, or another code. With `metadataAt` its resource
// metadata is only at that path, which its 401 names (`resource_metadata`). `rejectHttpsRegistration` models a
// provider that requires a loopback return. With `app` it registers no client dynamically (Slack's way): only that
// app, registered beforehand with its return address, signs in, authenticating with its secret if it has one at every
// token request (`tokenRequests` says who asked); `leakRefresh` answers a refresh with an error echoing what it was
// sent. Signed in or not (`open`), it can refuse with a status (`fail`), hold back what it is asked (`stall`), or list
// other tools (`list`). `browse` follows the authorization address up to the redirect.

import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { type FakeState, type FakeTool, FIRST_TOOLS, respond } from "./fake-tools.ts";

/** A running fake server: its address, what it saw, how it answers, its end. */
export type OAuthMcp = {
	readonly url: string;
	/** How many clients registered, registration attempts and code exchanges it received, and refreshes it granted. */
	registrations(): number;
	registrationRequests(): number;
	exchanges(): number;
	refreshes(): number;
	/** The access tokens it issued run out: the next request is refused. */
	expire(): void;
	/** Every refresh is refused from now, with `code` (`codes.refresh` unless given) and HTTP `status` (400). */
	refuseRefresh(code?: string, status?: number): void;
	/** Refreshes are granted again. */
	allowRefresh(): void;
	/** Every refresh is refused from now with a description repeating the request's secrets. */
	leakRefresh(): void;
	/** The token requests received, in order: their grant, and the client ID and secret (`""`: none) they came with. */
	tokenRequests(): readonly TokenRequest[];
	/** The redirect URIs of the authorizations asked, in order. */
	redirects(): readonly string[];
	/** The scopes of the authorizations asked, in order (`""`: none named). */
	scopes(): readonly string[];
	/** The app's secret is `secret` from now. */
	rotateSecret(secret: string): void;
	/** Only `app` signs in from now, as with the option `app`; `undefined`: whoever registers. */
	takes(app: RegisteredApp | undefined): void;
	/** Whether `/mcp` answers without a sign-in too from now on. */
	open(on: boolean): void;
	/** Every request let in is refused with `status` from now on; 0: answered again. */
	fail(status: number): void;
	/** Every request let in waits until the answer is called. */
	stall(): () => void;
	/** The tools it lists from now on. */
	list(tools: readonly FakeTool[]): void;
	close(): Promise<void>;
};

/** A token request as the server got it (see `OAuthMcp.tokenRequests`). */
export type TokenRequest = { readonly grant: string; readonly client: string; readonly secret: string };

/**
 * An app registered beforehand: its client ID, secret and return address (one without a port takes any port, without a
 * path any).
 */
export type RegisteredApp = { readonly clientId: string; readonly secret?: string; readonly redirect: string };

/** Starts the fake server. */
export async function oauthMcp(
	options: {
		readonly metadataAt?: string;
		readonly rejectHttpsRegistration?: true;
		readonly app?: RegisteredApp;
		/** How clients authenticate at its token endpoint, as advertised (Slack: `client_secret_post` alone). */
		readonly authMethods?: readonly string[];
		/** Its codes for a refused client and a refused refresh (OAuth's unless given). */
		readonly codes?: { readonly client: string; readonly refresh: string };
		/** The scopes its resource metadata lists (`supported`) and its 401 asks for (`challenged`). */
		readonly scopes?: { readonly supported: readonly string[]; readonly challenged: string };
	} = {},
): Promise<OAuthMcp> {
	let { app } = options;
	let leaking = false;
	const tokenRequests: TokenRequest[] = [];
	const redirects: string[] = [];
	const scopes: string[] = [];
	/** Whether client `client` registered return address `redirect`. */
	const registered = (client: string, redirect: string): boolean => {
		if (app === undefined) return clients.get(client)?.has(redirect) === true;
		if (client !== app.clientId) return false;
		const asked = new URL(redirect);
		const saved = new URL(app.redirect);
		if (saved.port === "") asked.port = "";
		// Without a path either, any (Slack's rule).
		if (saved.pathname === "/") asked.pathname = "/";
		return asked.href === saved.href;
	};
	const metadataPath = options.metadataAt ?? "/.well-known/oauth-protected-resource/mcp";
	const state: FakeState = { tools: FIRST_TOOLS };
	const access = new Set<string>();
	/** The refresh tokens, each the client's it was issued to. */
	const refresh = new Map<string, string>();
	const clients = new Map<string, ReadonlySet<string>>();
	const codes = new Map<string, { client: string; redirect: string; challenge: string }>();
	let registrationRequests = 0;
	let authorized = 0;
	let exchanges = 0;
	let refreshes = 0;
	let issued = 0;
	let refusing: { readonly code: string; readonly status: number } | undefined;
	let openToAll = false;
	let failing = 0;
	let stalled: Promise<void> | undefined;
	let origin = "";
	const issue = (client: string) => {
		issued++;
		access.add(`access-${issued}`);
		refresh.set(`refresh-${issued}`, client);
		return {
			access_token: `access-${issued}`,
			refresh_token: `refresh-${issued}`,
			token_type: "Bearer",
		};
	};
	const answer = async (request: IncomingMessage, response: ServerResponse) => {
		const url = new URL(request.url ?? "/", origin);
		switch (url.pathname) {
			case metadataPath:
				return json(response, 200, {
					resource: `${origin}/mcp`,
					authorization_servers: [origin],
					...(options.scopes === undefined ? {} : { scopes_supported: options.scopes.supported }),
				});
			case "/.well-known/oauth-authorization-server":
				return json(response, 200, {
					issuer: origin,
					authorization_endpoint: `${origin}/authorize`,
					token_endpoint: `${origin}/token`,
					...(app === undefined ? { registration_endpoint: `${origin}/register` } : {}),
					response_types_supported: ["code"],
					code_challenge_methods_supported: ["S256"],
					token_endpoint_auth_methods_supported: options.authMethods ?? [
						app?.secret === undefined ? "none" : "client_secret_basic",
					],
				});
			case "/register": {
				registrationRequests++;
				if (app !== undefined) return json(response, 403, { error: "access_denied" });
				const metadata = JSON.parse(await body(request)) as Record<string, unknown>;
				const redirects = metadata.redirect_uris;
				if (
					!Array.isArray(redirects) ||
					redirects.length === 0 ||
					!redirects.every((uri) => typeof uri === "string") ||
					(options.rejectHttpsRegistration && redirects.some((uri) => URL.parse(uri)?.protocol === "https:"))
				) {
					return json(response, 400, { error: "invalid_redirect_uri" });
				}
				const client = `client-${clients.size + 1}`;
				clients.set(client, new Set(redirects));
				return json(response, 201, { ...metadata, client_id: client });
			}
			case "/authorize": {
				const client = url.searchParams.get("client_id") ?? "";
				const redirect = url.searchParams.get("redirect_uri") ?? "";
				const challenge = url.searchParams.get("code_challenge") ?? "";
				const back = URL.parse(redirect);
				redirects.push(redirect);
				scopes.push(url.searchParams.get("scope") ?? "");
				if (back === null || !registered(client, redirect)) {
					return json(response, 400, { error: "invalid_redirect_uri" });
				}
				if (challenge === "" || url.searchParams.get("code_challenge_method") !== "S256") {
					return json(response, 400, { error: "invalid_request" });
				}
				const code = `code-${++authorized}`;
				codes.set(code, { client, redirect, challenge });
				back.searchParams.set("code", code);
				back.searchParams.set("state", url.searchParams.get("state") ?? "");
				response.writeHead(302, { location: back.href }).end();
				return;
			}
			case "/token": {
				const params = new URLSearchParams(await body(request));
				const basic = /^Basic (.+)$/.exec(request.headers.authorization ?? "")?.[1];
				const [client = "", secret = ""] =
					basic === undefined
						? [params.get("client_id") ?? "", params.get("client_secret") ?? ""]
						: Buffer.from(basic, "base64").toString("utf8").split(":");
				tokenRequests.push({ grant: params.get("grant_type") ?? "", client, secret });
				if (app !== undefined && (client !== app.clientId || secret !== (app.secret ?? "")))
					return json(response, 401, { error: options.codes?.client ?? "invalid_client" });
				if (params.get("grant_type") === "authorization_code") {
					exchanges++;
					const code = params.get("code") ?? "";
					const grant = codes.get(code);
					const verifier = createHash("sha256")
						.update(params.get("code_verifier") ?? "")
						.digest("base64url");
					if (
						grant === undefined ||
						grant.client !== client ||
						grant.redirect !== params.get("redirect_uri") ||
						grant.challenge !== verifier
					) {
						return json(response, 400, { error: "invalid_grant" });
					}
					codes.delete(code);
					return json(response, 200, issue(client));
				}
				const token = params.get("refresh_token") ?? "";
				if (leaking)
					return json(response, 400, {
						error: "invalid_request",
						error_description: `got ${secret} and ${token}`,
					});
				if (refusing !== undefined || refresh.get(token) !== client)
					return json(response, refusing?.status ?? 400, {
						error: refusing?.code ?? options.codes?.refresh ?? "invalid_grant",
					});
				refresh.delete(token);
				refreshes++;
				return json(response, 200, issue(client));
			}
			case "/mcp":
				return mcp(request, response);
			default:
				response.writeHead(404).end();
		}
	};
	const mcp = async (request: IncomingMessage, response: ServerResponse) => {
		const bearer = request.headers.authorization?.replace(/^Bearer /, "") ?? "";
		if (!openToAll && !access.has(bearer)) {
			const metadata = `${origin}${metadataPath}`;
			const scope = options.scopes === undefined ? "" : `, scope="${options.scopes.challenged}"`;
			response.writeHead(401, { "www-authenticate": `Bearer resource_metadata="${metadata}"${scope}` }).end();
			return;
		}
		if (request.method !== "POST") {
			response.writeHead(405).end();
			return;
		}
		await stalled;
		if (failing !== 0) {
			response.writeHead(failing).end();
			return;
		}
		const { reply } = respond(JSON.parse(await body(request)), state);
		if (reply === undefined) response.writeHead(202).end();
		else json(response, 200, reply);
	};
	const server = createServer((request, response) => void answer(request, response));
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	return {
		url: `${origin}/mcp`,
		registrations: () => clients.size,
		registrationRequests: () => registrationRequests,
		exchanges: () => exchanges,
		refreshes: () => refreshes,
		expire: () => access.clear(),
		refuseRefresh: (code = options.codes?.refresh ?? "invalid_grant", status = 400) => {
			refusing = { code, status };
		},
		allowRefresh: () => {
			refusing = undefined;
		},
		leakRefresh: () => {
			leaking = true;
		},
		tokenRequests: () => tokenRequests,
		redirects: () => redirects,
		scopes: () => scopes,
		rotateSecret: (secret) => {
			if (app !== undefined) app = { ...app, secret };
		},
		takes: (next) => {
			app = next;
		},
		open: (on) => {
			openToAll = on;
		},
		fail: (status) => {
			failing = status;
		},
		stall: () => {
			const held = Promise.withResolvers<void>();
			stalled = held.promise;
			return () => {
				stalled = undefined;
				held.resolve();
			};
		},
		list: (tools) => {
			state.tools = tools;
		},
		close: () =>
			new Promise<void>((resolve) => {
				server.closeAllConnections();
				server.close(() => resolve());
			}),
	};
}

/** Follows authorization address `url` as a browser does, up to the redirect back: that address. */
export async function browse(url: string): Promise<string> {
	const response = await fetch(url, { redirect: "manual" });
	return response.headers.get("location") ?? "";
}

/** Answers `body` as JSON with `status`. */
function json(response: ServerResponse, status: number, value: unknown): void {
	response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
}

/** A request's body as text. */
async function body(request: IncomingMessage): Promise<string> {
	const chunks: Buffer[] = [];
	for await (const chunk of request) chunks.push(chunk as Buffer);
	return Buffer.concat(chunks).toString("utf8");
}
