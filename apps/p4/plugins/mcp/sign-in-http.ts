// The HTTPS return path for MCP OAuth. The authenticated start invokes the MCP server's Edit method, carrying
// the origin admitted by HTTP (never an origin from the browser's input). A provider's return is a public navigation:
// only the matching, still-running OAuth attempt may receive it. The Settings tab still adopts the credential.

import {
	type Context,
	type Ctx,
	checkValue,
	type FacetSelf,
	isChordError,
	type P4Principal,
	WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import { Http, type HttpRequest, type HttpResponse } from "@earendil-works/p4/v1/server";
import type { OAuthReturnHandler } from "@earendil-works/p4/v1/server/auth";
import { McpServerId, McpServerKind } from "./contract.ts";
import { OAUTH, OAUTH_CALLBACK_PATH, OAUTH_START_PATH } from "./own.ts";

const BROWSER_ORIGIN = { token: Symbol("mcp.browserOrigin") };

/** The admitted origin of an HTTP start, if this call came from that route. */
export function browserOriginOf(ctx: Context): string | undefined {
	return ctx.value<string>(BROWSER_ORIGIN);
}

/** Carries the admitted origin into the bound Edit call without adding an argument to its page contract. */
function withBrowserOrigin(origin: string, parent: Context): Context {
	return {
		get abortSignal() {
			return parent.abortSignal;
		},
		get telemetry() {
			return parent.telemetry;
		},
		value<T>(key: Parameters<typeof parent.value<T>>[0]): T | undefined {
			// Only the key read by browserOriginOf yields this string.
			return key.token === BROWSER_ORIGIN.token ? (origin as unknown as T) : parent.value(key);
		},
		toString: () => parent.toString(),
	};
}

/** Serves the two routes. The callback isn't authorized as a Pi user, even when the browser is signed in. */
export function serveMcpOAuth(self: FacetSelf, returns: () => OAuthReturnHandler | undefined): void {
	self.contribute(Http, {
		routes: {
			[`POST ${OAUTH_START_PATH}/:workspace/:thing`]: { handler: start },
			[`GET ${OAUTH_CALLBACK_PATH}`]: {
				crossSite: true,
				handler: async (request) =>
					page(request.method === "GET" ? (returns()?.receive(request) ?? "invalid") : "invalid"),
			},
		},
	});
}

/** Starts from the same origin as the Settings page, holding the MCP server as the requesting person. */
async function start(request: HttpRequest, ctx: Ctx): Promise<HttpResponse> {
	const principal = ctx.principal as P4Principal | undefined;
	if (principal?.kind !== "person" || !request.origin.startsWith("https://")) {
		return { kind: "error", status: 403 };
	}
	const { workspace, thing } = request.params;
	if (checkValue(WorkspaceId, workspace) !== undefined || checkValue(McpServerId, thing) !== undefined) {
		return { kind: "error", status: 400 };
	}
	try {
		const ref = await ctx.get(McpServerKind.contract, {
			workspace: workspace as WorkspaceId,
			thing: thing as McpServerId,
		});
		const edit = withTicks(ref, "edit");
		if (edit === undefined) return { kind: "error", status: 403 };
		const attempt = await edit.startSignIn({ method: OAUTH }, withBrowserOrigin(request.origin, ctx));
		return { kind: "json", value: attempt };
	} catch (error) {
		if (isChordError(error) && error.code === "invalid") return { kind: "error", status: 400 };
		throw error;
	}
}

/** A static response, without links or third-party resources: the query carries an authorization code. */
function page(result: "invalid" | "denied" | "received"): HttpResponse {
	const message =
		result === "received"
			? "Pi has the server's answer. Return to Pi’s Settings to finish signing in."
			: "Pi couldn't finish signing in. Return to Pi’s Settings to try again.";
	return {
		kind: "html",
		status: result === "invalid" ? 400 : 200,
		body: `<!doctype html><html lang="en"><meta charset="utf-8"><title>Signing in to an MCP server</title><p>${message}</p></html>`,
		headers: {
			"Cache-Control": "no-store",
			"Referrer-Policy": "no-referrer",
			"Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; sandbox",
		},
	};
}
