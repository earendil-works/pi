// HTTP and authentication live together. Only an app bearer on this plugin's POST route can act for its person.
import {
	collectedByKey,
	contribute,
	defineFacet,
	forbidden,
	type PersonId,
	reportError,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	Authenticators,
	Http,
	type HttpRequest,
	type HttpRoute,
	People,
	ThingKinds,
} from "@earendil-works/pi-roam/v1/server";
import { AppAccess, holdScope, serveConnectedApps } from "./apps.ts";
import { builtins } from "./builtins.ts";
import { catalog } from "./catalog.ts";
import { McpThings } from "./contract.server.ts";
import type { ConnectedApp } from "./contract.ts";
import { roamMcpPlugin } from "./plugin.ts";
import { respond } from "./protocol.ts";
import { AppStore, serveAppStore } from "./store.ts";

const path = roamMcpPlugin.route("mcp");
const scopedPath = roamMcpPlugin.route("mcp/:workspace");
type Access = { person: PersonId; app: ConnectedApp };

export default defineFacet((host, self) => {
	serveAppStore(host);
	serveConnectedApps(host);
	host.serve(McpThings, {
		compose: (table, { report }) => collectedByKey(table, (entry) => entry.kind.name, report),
	});
	self.contribute(McpThings, builtins);
	contribute(host, roamMcpPlugin.id("http"), (scope) => {
		const registered = scope.registry(McpThings);
		const kinds = scope.registry(ThingKinds);
		const store = scope.get(AppStore, {});
		const people = scope.get(People, {});
		// Bind the verified grant to this request only. A principal from another authenticator (including
		// a normal device sign-in) is not sufficient. The app principal never carries a sign-in id.
		const authorized = new WeakMap<HttpRequest, Access>();
		scope.contribute(Authenticators, async (request, ctx) => {
			const token = credential(request);
			if (!token) return undefined;
			const access = await store.authenticate({ token }, ctx);
			if (!access) return undefined;
			const person = await people.named({ person: access.person }, ctx);
			if (!person) return undefined;
			authorized.set(request, access);
			return { kind: "person", ...person };
		});
		const post: HttpRoute = async (request, ctx) => {
			const access = authorized.get(request);
			if (!access || ctx.principal?.kind !== "person" || ctx.principal.person !== access.person)
				return { kind: "error", status: 401 };
			if (request.query.size) return { kind: "error", status: 400 };
			const { person, app } = access;
			// The path selects a workspace inside the grant. The short URL selects its root, not Global.
			const at = (request.params.workspace ?? app.workspace) as WorkspaceId;
			if (at !== app.workspace && !app.descendants) return { kind: "error", status: 403 };
			const who = { person, app: app.app };
			const permission = await ctx.get(AppAccess, who);
			if (!permission.allowed.value) return { kind: "error", status: 403 };
			return respond(
				request,
				ctx,
				async (requested, thing) => {
					const held = await holdScope(app, at, ctx);
					const registry = { registrations: registered.value, kinds: kinds.value };
					const check = () => {
						if (
							permission.state.value.kind !== "live" ||
							!permission.allowed.value ||
							registry.registrations !== registered.value ||
							registry.kinds !== kinds.value
						)
							throw forbidden("roam-mcp: authorization changed");
						held.check();
					};
					const sources = [permission.state, permission.allowed, registered, kinds, ...held.sources];
					return catalog({ ...held, registry, check, sources }, ctx, requested, thing);
				},
				async (entry, input) => {
					// Record the app (not arguments or results) and recheck revocation in one transaction.
					const action = await store.start({ ...who, workspace: at, tool: entry.tool.name }, ctx);
					let outcome: "completed" | "failed" = "failed";
					try {
						const result = await entry.call(input);
						outcome = "completed";
						return result;
					} finally {
						// Don't tell the client to retry a successful mutation if the activity update fails.
						try {
							await store.finish({ action, outcome }, ctx);
						} catch {
							if (!ctx.abortSignal?.aborted) reportError("roam-mcp", "Could not finish app activity", ctx);
						}
					}
				},
			);
		};
		const noStream: HttpRoute = async () => ({ kind: "error", status: 405, headers: { Allow: "POST" } });
		scope.contribute(Http, {
			routes: {
				[`POST ${path}`]: post,
				[`POST ${scopedPath}`]: post,
				[`GET ${path}`]: { public: true, handler: noStream },
				[`GET ${scopedPath}`]: { public: true, handler: noStream },
			},
		});
	});
});

// Never authenticate a socket, URL token, unrelated route, or request through a separate identity relay.
function credential(request: HttpRequest) {
	if (request.method !== "POST" || request.provenance.kind === "relayed" || request.headers.has("upgrade")) return;
	const workspace = request.params.workspace;
	if (request.path !== (workspace === undefined ? path : roamMcpPlugin.route(`mcp/${encodeURIComponent(workspace)}`)))
		return;
	return /^Bearer (pr_mcp_[A-Za-z0-9_-]+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
}
