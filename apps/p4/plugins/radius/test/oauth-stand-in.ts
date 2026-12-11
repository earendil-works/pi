// A stand-in for Radius's sign-in endpoints, for the Radius plugin's tests and for every plugin's test that signs a Pi
// in to a stand-in Radius (the machines' stand-in, `radius.ts`, mounts it in its own): a device-code sign-in (`POST /v1/oauth/device`, then
// `POST /v1/oauth/token` answering `authorization_pending` until the case approves or declines it), refreshes (each a
// new access token and refresh token; refused once the case says so), and `GET /v1/context` for a current access token.
// Access tokens are `access-<n>`, or every one the bearer the case names (a sentinel it looks for wherever it must never
// show, and the one token another stand-in's API takes). What the cases check is kept: the refreshes asked for, the access tokens Radius takes now. `signInRadius` signs
// a test's Pi in to it.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { type Context, type Host, type P4Principal, until } from "@earendil-works/p4/v1";
import { ServerCommands } from "@earendil-works/p4/v1/server";
import { within } from "@earendil-works/p4/v1/testing";
import { RadiusAccess, type RadiusAccessValue } from "../contract.server.ts";

/** The organization and the person a stand-in sign-in is. */
export const ORGANIZATION = "org-1";
export const ORGANIZATION_NAME = "Acme";
export const USER = "ann@example.com";

/** The stand-in's sign-in side: its state (change it freely) and what it saw. */
export type StandInOAuth = {
	/** Whether a device code is approved at once (no `authorization_pending`). */
	approveAtOnce: boolean;
	/** The organization `/v1/context` names (its name is `ORGANIZATION_NAME` whatever its id). */
	organization: string;
	/** How long a new access token lasts, in seconds (the Pi takes it as expired a minute early). */
	expiresIn: number;
	/** Whether a refresh is refused (`invalid_grant`), as for a refresh token Radius revoked. */
	refuseRefresh: boolean;
	/** Holds every refresh's answer until it settles (the refresh token is rotated when asked, as Radius does). */
	holdRefresh: Promise<void> | undefined;
	/** The device codes asked for, in order. */
	readonly codes: string[];
	/** How many refreshes were asked for. */
	refreshes(): number;
	/** The access tokens Radius takes now. */
	readonly valid: Set<string>;
	/** Approves the latest device code. */
	approve(): void;
	/** Declines the latest device code. */
	decline(): void;
	/** Answers a request of the sign-in side; `false`: not one of its paths. */
	handle(request: IncomingMessage, body: string, response: ServerResponse): boolean;
};

/** The user code of every stand-in sign-in. */
export const USER_CODE = "WDJB-MJHT";

/** A stand-in sign-in side whose every access token is `bearer` (`access-<n>` without). */
export function oauthStandIn(gateway: () => string, bearer?: string): StandInOAuth {
	const devices = new Map<string, "pending" | "approved" | "declined" | "used">();
	const refreshTokens = new Set<string>();
	let issued = 0;
	let refreshed = 0;
	let latest: string | undefined;
	const grant = () => {
		issued += 1;
		const access = bearer ?? `access-${issued}`;
		const refresh = `refresh-${issued}`;
		state.valid.add(access);
		refreshTokens.add(refresh);
		return { access_token: access, refresh_token: refresh, expires_in: state.expiresIn, token_type: "Bearer" };
	};
	const state: StandInOAuth = {
		approveAtOnce: true,
		organization: ORGANIZATION,
		expiresIn: 3600,
		refuseRefresh: false,
		holdRefresh: undefined,
		codes: [],
		refreshes: () => refreshed,
		valid: new Set(),
		approve: () => {
			if (latest !== undefined) devices.set(latest, "approved");
		},
		decline: () => {
			if (latest !== undefined) devices.set(latest, "declined");
		},
		handle: (request, body, response) => {
			const url = new URL(request.url ?? "/", "http://stand-in");
			if (request.method === "POST" && url.pathname === "/v1/oauth/device") {
				const device = `device-${state.codes.length + 1}`;
				state.codes.push(device);
				latest = device;
				devices.set(device, state.approveAtOnce ? "approved" : "pending");
				send(response, 200, {
					device_code: device,
					user_code: USER_CODE,
					verification_uri: `${gateway()}/device`,
					expires_in: 600,
					interval: 1,
				});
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
					else if (now === "declined") send(response, 400, { error: "access_denied" });
					else send(response, 400, { error: "invalid_grant" });
					return true;
				}
				if (form.get("grant_type") === "refresh_token") {
					refreshed += 1;
					const refresh = form.get("refresh_token") ?? "";
					if (state.refuseRefresh || !refreshTokens.delete(refresh)) {
						send(response, 400, { error: "invalid_grant" });
						return true;
					}
					const granted = grant();
					void (state.holdRefresh ?? Promise.resolve()).then(() => send(response, 200, granted));
					return true;
				}
				send(response, 400, { error: "unsupported_grant_type" });
				return true;
			}
			if (request.method === "GET" && url.pathname === "/v1/context") {
				const bearer = (request.headers.authorization ?? "").replace(/^Bearer /, "");
				if (!state.valid.has(bearer)) {
					send(response, 401, { error: "unauthorized" });
					return true;
				}
				send(response, 200, {
					actor: { principal_id: "principal-1", principal_kind: "user", email: USER },
					organization: { id: state.organization, name: ORGANIZATION_NAME },
				});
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
			if (!oauth.handle(request, body, response)) send(response, 404, { error: "not_found" });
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
 * Signs the Pi of `host` (a test's server) in to the stand-in Radius its `P4_RADIUS_GATEWAY` names, through the owner's
 * command `radius-login`, once the stand-in approves at once: the access then.
 */
export async function signInRadius(host: Host<P4Principal>, context: Context): Promise<RadiusAccessValue> {
	const commands = (await host.registry(ServerCommands, context)).value;
	await commands.get("radius-login")?.run(context);
	const access = await host.registry(RadiusAccess, context);
	const signedIn = await until(access, (value) => value !== undefined, within("the Pi signed in to Radius", context));
	// `until` answered a value that passed.
	return signedIn!;
}

/** Answers `body` as JSON with `status`. */
function send(response: ServerResponse, status: number, body: unknown): void {
	response.writeHead(status, { "content-type": "application/json" });
	response.end(JSON.stringify(body));
}
