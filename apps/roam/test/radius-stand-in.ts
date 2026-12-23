// A stand-in for Radius's sign-in endpoints, the one every plugin's test signing in to a stand-in Radius uses (the
// Radius plugin's, Auth's, a machines' or relay stand-in mounting it in its own, `handle`): the browser sign-in's
// discovery (`GET /v1/oauth`) and authorization page (`GET /oauth/authorize`, approving at once: the browser goes back
// to the request's `redirect_uri` with a code and its state; the addresses are kept), a device-code sign-in (`POST
// /v1/oauth/device`, then `POST /v1/oauth/token` answering `authorization_pending` until the case approves it; a start
// may be failed with a sentinel in its `error_description`), the token endpoint's code exchange (a code exchanged
// once, for the address it was issued for) and refreshes (each a new access token and refresh token; refused once the
// case says so, or its answer held), `GET /v1/context` for a current access token, naming whom it was granted for by
// ids alone as Radius does (a case may hold an answer), and that member's email at
// `GET /v1/organizations/<id>/members/<id>` (only their own). Access tokens are `access-<n>`, or every one the bearer the case names (a sentinel it
// looks for wherever it must never show, and the one token another stand-in's API takes). A case may also take a
// credential granted now (`credential`), as pi-ai's sign-in keeps one. `signInRadius` signs a test's Pi in to it.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { type Context, type Host, type PiRoamPrincipal, until } from "@earendil-works/pi-roam/v1";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { OneThing, ServerCommands } from "@earendil-works/pi-roam/v1/server";
import { RadiusAccess, type RadiusAccessValue } from "@earendil-works/pi-roam/v1/server/radius";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { ORGANIZATION, ORGANIZATION_NAME, PRINCIPAL, USER } from "./radius-names.ts";

export { ORGANIZATION, ORGANIZATION_NAME, PRINCIPAL, USER };

/** The stand-in's sign-in side: its state (change it freely) and what it saw. */
export type StandInOAuth = {
	/** Whether a device code is approved at once (no `authorization_pending`). */
	approveAtOnce: boolean;
	/**
	 * The principal and organization a new access token is granted for, which `/v1/context` names for it from then on
	 * (the organization's name is `ORGANIZATION_NAME` whatever its id).
	 */
	principal: string;
	organization: string;
	/** The email of the member a new access token is granted for (`USER` unless a case changes it). */
	user: string;
	/** Answers a device-code start 400 with this `error_description` (a sentinel a case looks for), when set. */
	failDevice: string | undefined;
	/** How long a new device code lasts, in seconds. */
	deviceExpiresIn: number;
	/** Holds the next device-code start's answer until it settles (one answer; cleared as it is taken). */
	holdDevice: Promise<void> | undefined;
	/** Holds the next `/v1/context` answer until it settles (one answer; cleared as it is taken). */
	holdContext: Promise<void> | undefined;
	/** Holds the next refresh's answer until it settles (one answer; cleared as it is taken). */
	holdRefresh: Promise<void> | undefined;
	/** How many `/v1/context` requests came. */
	contexts(): number;
	/** How long a new access token lasts, in seconds (the Pi takes it as expired a minute early). */
	expiresIn: number;
	/** Whether a refresh is refused (`invalid_grant`), as for a refresh token Radius revoked. */
	refuseRefresh: boolean;
	/** The addresses the authorization page sent the browser back to, in order. */
	readonly redirects: string[];
	/** How many refreshes were asked for. */
	refreshes(): number;
	/** Responses for organization rosters. An unlisted organization has an empty roster. */
	readonly rosters: Map<string, { readonly status: number; readonly body: unknown }>;
	/** Responses for organization groups. An unlisted organization has no groups. */
	readonly groups: Map<string, { readonly status: number; readonly body: unknown }>;
	/** The access tokens Radius takes now. */
	readonly valid: Set<string>;
	/** Approves the latest device code. */
	approve(): void;
	/** Denies the latest device code. */
	deny(): void;
	/** A credential granted now for the current principal, as pi-ai's Radius sign-in keeps one. */
	credential(): { type: "oauth"; access: string; refresh: string; expires: number; gateway: string };
	/** Answers a request of the sign-in side; `false`: not one of its paths. */
	handle(request: IncomingMessage, body: string, response: ServerResponse): boolean;
};

/** The user code of every stand-in sign-in. */
export const USER_CODE = "WDJB-MJHT";

/** A stand-in sign-in side whose every access token is `bearer` (`access-<n>` without). */
export function oauthStandIn(gateway: () => string, bearer?: string): StandInOAuth {
	const devices = new Map<string, "pending" | "approved" | "denied" | "used">();
	const refreshTokens = new Set<string>();
	// Each authorization code's redirect address, until it is exchanged.
	const authorizations = new Map<string, string>();
	let issued = 0;
	let refreshed = 0;
	let contexts = 0;
	/** Whom each access token was granted for. */
	const owners = new Map<
		string,
		{ readonly principal: string; readonly organization: string; readonly user: string }
	>();
	let latest: string | undefined;
	const grant = () => {
		issued += 1;
		const access = bearer ?? `access-${issued}`;
		const refresh = `refresh-${issued}`;
		state.valid.add(access);
		owners.set(access, { principal: state.principal, organization: state.organization, user: state.user });
		refreshTokens.add(refresh);
		return { access_token: access, refresh_token: refresh, expires_in: state.expiresIn, token_type: "Bearer" };
	};
	const state: StandInOAuth = {
		approveAtOnce: true,
		principal: PRINCIPAL,
		organization: ORGANIZATION,
		user: USER,
		failDevice: undefined,
		deviceExpiresIn: 600,
		holdDevice: undefined,
		holdContext: undefined,
		holdRefresh: undefined,
		contexts: () => contexts,
		expiresIn: 3600,
		refuseRefresh: false,
		redirects: [],
		refreshes: () => refreshed,
		valid: new Set(),
		rosters: new Map(),
		groups: new Map(),
		approve: () => {
			if (latest !== undefined) devices.set(latest, "approved");
		},
		deny: () => {
			if (latest !== undefined) devices.set(latest, "denied");
		},
		credential: () => {
			const granted = grant();
			const expires = Date.now() + granted.expires_in * 1000;
			return {
				type: "oauth",
				access: granted.access_token,
				refresh: granted.refresh_token,
				expires,
				gateway: gateway(),
			};
		},
		handle: (request, body, response) => {
			const url = new URL(request.url ?? "/", "http://stand-in");
			if (request.method === "GET" && url.pathname === "/v1/oauth") {
				send(response, 200, { authorizationEndpoint: `${gateway()}/oauth/authorize` });
				return true;
			}
			if (request.method === "GET" && url.pathname === "/oauth/authorize") {
				const redirect = url.searchParams.get("redirect_uri") ?? "";
				const code = `code-${state.redirects.push(redirect)}`;
				authorizations.set(code, redirect);
				const back = new URL(redirect);
				back.search = new URLSearchParams({ code, state: url.searchParams.get("state") ?? "" }).toString();
				response.writeHead(302, { location: back.href });
				response.end();
				return true;
			}
			if (request.method === "POST" && url.pathname === "/v1/oauth/device" && state.failDevice !== undefined) {
				send(response, 400, { error: "invalid_client", error_description: state.failDevice });
				return true;
			}
			if (request.method === "POST" && url.pathname === "/v1/oauth/device") {
				const device = `device-${devices.size + 1}`;
				latest = device;
				devices.set(device, state.approveAtOnce ? "approved" : "pending");
				const held = state.holdDevice ?? Promise.resolve();
				state.holdDevice = undefined;
				const answer = {
					device_code: device,
					user_code: USER_CODE,
					verification_uri: `${gateway()}/device`,
					verification_uri_complete: `${gateway()}/device?code=${USER_CODE}`,
					expires_in: state.deviceExpiresIn,
					interval: 1,
				};
				void held.then(() => send(response, 200, answer));
				return true;
			}
			if (request.method === "POST" && url.pathname === "/v1/oauth/token") {
				const form = new URLSearchParams(body);
				if (form.get("client_id") !== "pi-gateway") {
					send(response, 400, { error: "invalid_client" });
					return true;
				}
				if (form.get("grant_type") === "urn:ietf:params:oauth:grant-type:device_code") {
					const device = form.get("device_code") ?? "";
					const now = devices.get(device);
					if (now === "approved") {
						devices.set(device, "used");
						send(response, 200, grant());
					} else if (now === "pending") send(response, 400, { error: "authorization_pending" });
					else if (now === "denied") send(response, 400, { error: "access_denied" });
					else send(response, 400, { error: "invalid_grant" });
					return true;
				}
				if (form.get("grant_type") === "authorization_code") {
					const code = form.get("code") ?? "";
					if (authorizations.get(code) !== form.get("redirect_uri")) {
						send(response, 400, { error: "invalid_grant" });
						return true;
					}
					authorizations.delete(code);
					send(response, 200, grant());
					return true;
				}
				if (form.get("grant_type") === "refresh_token") {
					refreshed += 1;
					const refresh = form.get("refresh_token") ?? "";
					if (state.refuseRefresh || !refreshTokens.delete(refresh)) {
						send(response, 400, { error: "invalid_grant" });
						return true;
					}
					const held = state.holdRefresh ?? Promise.resolve();
					state.holdRefresh = undefined;
					const granted = grant();
					void held.then(() => send(response, 200, granted));
					return true;
				}
				send(response, 400, { error: "unsupported_grant_type" });
				return true;
			}
			if (request.method === "GET" && url.pathname === "/v1/context") {
				contexts += 1;
				const bearer = (request.headers.authorization ?? "").replace(/^Bearer /, "");
				const owner = owners.get(bearer);
				if (!state.valid.has(bearer) || owner === undefined) {
					send(response, 401, { error: "unauthorized" });
					return true;
				}
				const held = state.holdContext ?? Promise.resolve();
				state.holdContext = undefined;
				void held.then(() =>
					send(response, 200, {
						actor: { principal_id: owner.principal, principal_kind: "user" },
						organization: { id: owner.organization, name: ORGANIZATION_NAME },
					}),
				);
				return true;
			}
			const member = /^\/v1\/organizations\/([^/]+)\/members\/([^/]+)$/.exec(url.pathname);
			if (request.method === "GET" && member !== null) {
				const bearer = (request.headers.authorization ?? "").replace(/^Bearer /, "");
				const owner = state.valid.has(bearer) ? owners.get(bearer) : undefined;
				const [, organization, user] = member.map(decodeURIComponent);
				// Every member reads themselves; another member is an owner's or an admin's to read.
				if (owner === undefined || owner.organization !== organization || owner.principal !== user) {
					send(response, 403, { error: "forbidden" });
					return true;
				}
				send(response, 200, { ok: true, member: { user_id: owner.principal, email: owner.user, role: "owner" } });
				return true;
			}
			const roster = /^\/v1\/organizations\/([^/]+)\/(members|groups)$/.exec(url.pathname);
			if (request.method === "GET" && roster !== null) {
				const bearer = (request.headers.authorization ?? "").replace(/^Bearer /, "");
				const organization = decodeURIComponent(roster[1]!);
				if (!state.valid.has(bearer) || owners.get(bearer)?.organization !== organization) {
					send(response, 403, { error: "unauthorized" });
					return true;
				}
				const [, , collection] = roster;
				const answer = (collection === "members" ? state.rosters : state.groups).get(organization);
				send(response, answer?.status ?? 200, answer?.body ?? { ok: true, [collection!]: [] });
				return true;
			}
			return false;
		},
	};
	return state;
}

/** A stand-in Radius with only the sign-in side, on a loopback port: its gateway, the side, and its end. */
export type StandInRadius = { readonly gateway: string; readonly oauth: StandInOAuth; close(): Promise<void> };

/** Starts a stand-in Radius serving only the sign-in side. */
export async function startOAuthRadius(): Promise<StandInRadius> {
	let gateway = "";
	const oauth = oauthStandIn(() => gateway);
	const server: Server = createServer((request, response) => {
		let body = "";
		request.on("data", (chunk: Buffer) => {
			body += chunk.toString("utf8");
		});
		request.on("end", () => {
			if (oauth.handle(request, body, response)) return;
			// Its MCP server asks whoever isn't signed in to sign in; no other service is here.
			const asks = request.url === "/mcp" && request.headers.authorization === undefined;
			if (asks) send(response, 401, { error: "unauthorized" });
			else send(response, 404, { error: "not_found" });
		});
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	gateway = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	return {
		gateway,
		oauth,
		close: () =>
			new Promise<void>((resolve) => {
				server.closeAllConnections();
				server.close(() => resolve());
			}),
	};
}

/**
 * Connects the Pi of `host` (a test's server) to the stand-in Radius its `PI_ROAM_RADIUS_GATEWAY` names, through the
 * owner's command `radius-login` (a new Radius login), once the stand-in approves at once: the access then.
 */
export async function signInRadius(host: Host<PiRoamPrincipal>, context: Context): Promise<RadiusAccessValue> {
	await vaultSeeded(host, context);
	const commands = (await host.registry(ServerCommands, context)).value;
	await commands.get("radius-login")?.run(context);
	const access = await host.registry(RadiusAccess, context);
	const signedIn = await until(access, (value) => value !== undefined, within("the Pi signed in to Radius", context));
	// `until` answered a value that passed.
	return signedIn!;
}

/** Waits until the server `host` seeded its built-in vault: a login's credential can't be kept before. */
export async function vaultSeeded(host: Host<PiRoamPrincipal>, context: Context): Promise<void> {
	const vault = await host.get(OneThing, { kind: FileVaultKind.name }, context);
	await until(vault.thing, (thing) => thing !== "", within("the built-in vault", context));
	vault.release();
}

/** Answers `body` as JSON with `status`. */
function send(response: ServerResponse, status: number, body: unknown): void {
	response.writeHead(status, { "content-type": "application/json" });
	response.end(JSON.stringify(body));
}
