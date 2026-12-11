// The fake MCP server over HTTP that asks for a sign-in (`fake-tools.ts` says what it answers), with its own OAuth
// authorization server at the same origin, on a port of 127.0.0.1: protected resource and authorization server
// metadata, dynamic client registration, an authorization that redirects at once (no person at a page), PKCE, and
// rotating refresh tokens (each used once). `/mcp` answers only a request carrying an access token it issued and has not
// let run out (`expire`), else 401 with its resource metadata's address. `refuseRefresh` answers every refresh with
// `invalid_grant`, as a revoked grant. With `metadataAt` its resource metadata is at that path only, which its 401
// names (`resource_metadata`), not at the well-known one. `browse` follows an authorization address as a browser does,
// up to the redirect.

import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { type FakeState, FIRST_TOOLS, respond } from "./fake-tools.ts";

/** A running fake server: its address, what it saw, how it answers, its end. */
export type OAuthMcp = {
	readonly url: string;
	/** How many clients registered, and how many refreshes it answered with tokens. */
	registrations(): number;
	refreshes(): number;
	/** The access tokens it issued run out: the next request is refused. */
	expire(): void;
	/** Every refresh is refused from now. */
	refuseRefresh(): void;
	close(): Promise<void>;
};

/** Starts the fake server. */
export async function oauthMcp(options: { readonly metadataAt?: string } = {}): Promise<OAuthMcp> {
	const metadataPath = options.metadataAt ?? "/.well-known/oauth-protected-resource/mcp";
	const state: FakeState = { tools: FIRST_TOOLS };
	const access = new Set<string>();
	const refresh = new Set<string>();
	const challenges = new Map<string, string>();
	let registrations = 0;
	let refreshes = 0;
	let issued = 0;
	let refusing = false;
	let origin = "";
	const issue = () => {
		issued++;
		access.add(`access-${issued}`);
		refresh.add(`refresh-${issued}`);
		return { access_token: `access-${issued}`, refresh_token: `refresh-${issued}`, token_type: "Bearer" };
	};
	const answer = async (request: IncomingMessage, response: ServerResponse) => {
		const url = new URL(request.url ?? "/", origin);
		switch (url.pathname) {
			case metadataPath:
				return json(response, 200, { resource: `${origin}/mcp`, authorization_servers: [origin] });
			case "/.well-known/oauth-authorization-server":
				return json(response, 200, {
					issuer: origin,
					authorization_endpoint: `${origin}/authorize`,
					token_endpoint: `${origin}/token`,
					registration_endpoint: `${origin}/register`,
					response_types_supported: ["code"],
					code_challenge_methods_supported: ["S256"],
					token_endpoint_auth_methods_supported: ["none"],
				});
			case "/register": {
				const metadata = JSON.parse(await body(request)) as Record<string, unknown>;
				registrations++;
				return json(response, 201, { ...metadata, client_id: `client-${registrations}` });
			}
			case "/authorize": {
				const code = `code-${challenges.size + 1}`;
				challenges.set(code, url.searchParams.get("code_challenge") ?? "");
				const back = new URL(url.searchParams.get("redirect_uri") ?? "");
				back.searchParams.set("code", code);
				back.searchParams.set("state", url.searchParams.get("state") ?? "");
				response.writeHead(302, { location: back.href }).end();
				return;
			}
			case "/token": {
				const params = new URLSearchParams(await body(request));
				if (params.get("grant_type") === "authorization_code") {
					const code = params.get("code") ?? "";
					const verifier = createHash("sha256")
						.update(params.get("code_verifier") ?? "")
						.digest("base64url");
					if (challenges.get(code) !== verifier) return json(response, 400, { error: "invalid_grant" });
					challenges.delete(code);
					return json(response, 200, issue());
				}
				if (refusing || !refresh.delete(params.get("refresh_token") ?? "")) {
					return json(response, 400, { error: "invalid_grant" });
				}
				refreshes++;
				return json(response, 200, issue());
			}
			case "/mcp":
				return mcp(request, response);
			default:
				response.writeHead(404).end();
		}
	};
	const mcp = async (request: IncomingMessage, response: ServerResponse) => {
		const bearer = request.headers.authorization?.replace(/^Bearer /, "") ?? "";
		if (!access.has(bearer)) {
			const metadata = `${origin}${metadataPath}`;
			response.writeHead(401, { "www-authenticate": `Bearer resource_metadata="${metadata}"` }).end();
			return;
		}
		if (request.method !== "POST") {
			response.writeHead(405).end();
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
		registrations: () => registrations,
		refreshes: () => refreshes,
		expire: () => access.clear(),
		refuseRefresh: () => {
			refusing = true;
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
