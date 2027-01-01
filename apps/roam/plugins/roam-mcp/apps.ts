// The personal Connected apps page. The browser supplies a requested ceiling, never whose authority to use.
import {
	bool,
	type Ctx,
	type FacetHost,
	forbidden,
	invalid,
	type NativeWatchable,
	PersonId,
	type PiRoamPrincipal,
	type Reference,
	type Rung,
	reaches,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { callerKey, OwnerAccess } from "@earendil-works/pi-roam/v1/server";
import { type AppGrant, AppId, ConnectedApps } from "./contract.ts";
import { roamMcpPlugin } from "./plugin.ts";
import { AppStore } from "./store.ts";

/** Hold while handling a request. Revoking an app or pausing guests also cuts off pending lookups. */
export const AppAccess = roamMcpPlugin.local("app-access", {
	version: 1,
	params: { person: PersonId, app: AppId },
	members: { allowed: bool() },
});

/** One live list per signed-in person, never a selectable person or a list across people. */
export function serveConnectedApps(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(AppAccess, ({ person, app }, self) => {
		const store = self.get(AppStore, {});
		const owner = self.get(OwnerAccess, { callerKey: callerKey({ kind: "person", person, name: "" }) });
		const current = self.liveQuery(store.apps.one, { person, app }, { first: 1 });
		return {
			allowed: self.derive(
				[current, owner.owner, store.allowGuests],
				([{ rows }, isOwner, allowGuests]) => rows.length === 1 && (isOwner || allowGuests),
			),
		};
	});
	host.serve(ConnectedApps, (_params, principal, self) => {
		if (principal.kind !== "person") throw forbidden("roam-mcp: personal settings require a person");
		const { person } = principal;
		const store = self.get(AppStore, {});
		const owner = self.get(OwnerAccess, { callerKey: callerKey(principal) }).owner;
		const apps = self.list("apps", [[store.apps.ofPerson, { person }]], { first: 50 });
		const activity = self.list("activity", [[store.activity.ofPerson, { person }]], { first: 50 });
		return {
			apps: apps.value,
			activity: activity.value,
			owner,
			allowGuests: store.allowGuests,
			moreApps: (ctx) => apps.more(ctx),
			moreActivity: (ctx) => activity.more(ctx),
			connect: async (grant, ctx) => {
				// A real device sign-in is required. An app's delegated principal never carries a sign-in.
				requireSignIn(ctx);
				const label = grant.label.trim();
				if (!label || /\p{Cc}/u.test(label)) throw invalid("args", "roam-mcp: expected a name for this app");
				const here = await ctx.get(Workspace, { workspace: grant.workspace });
				const info = here.info.value;
				if (!reaches(roleHere(here), grant.role) || (!owner.value && !store.allowGuests.value))
					throw forbidden("roam-mcp: cannot delegate this access");
				return store.issue({ ...grant, label, workspace: info.workspace, workspaceName: info.name, person }, ctx);
			},
			revoke: ({ app }, ctx) => {
				requireSignIn(ctx);
				return store.revoke({ person, app }, ctx);
			},
			setAllowGuests: ({ allow }, ctx) => {
				requireSignIn(ctx);
				if (!owner.value) throw forbidden("roam-mcp: only an owner may allow other people to connect apps");
				return store.setAllowGuests({ allow }, ctx);
			},
		};
	});
}

function requireSignIn(ctx: Ctx<PiRoamPrincipal>): void {
	if (ctx.principal?.kind !== "person" || !ctx.principal.signIn)
		throw forbidden("roam-mcp: requires a device sign-in");
}

// Workspace's fixed people ticks (target §8) already account for groups, private workspaces and elevations.
// Unlike a RolePlaces listing, a single hold does not enumerate all descendants of Global for every call.
function roleHere(here: Reference<typeof Workspace>): Rung {
	if (here.state.value.kind !== "live" || !here.info.value.present) throw forbidden("roam-mcp: not present");
	if (here.granted.has("share")) return "admin";
	if (here.granted.has("rename")) return "editor";
	if (here.granted.has("request")) return "participant";
	return "viewer";
}

/** Hold the path as the person. Recheck all edges and rungs together after awaits, including just before dispatch. */
export async function holdScope(app: AppGrant, at: WorkspaceId, ctx: Ctx) {
	if (at !== app.workspace && !app.descendants) throw forbidden("roam-mcp: out of scope");
	const path = new Map<WorkspaceId, Reference<typeof Workspace>>();
	let cursor: WorkspaceId | null = at;
	while (cursor !== null && !path.has(cursor)) {
		const here: Reference<typeof Workspace> = await ctx.get(Workspace, { workspace: cursor });
		path.set(cursor, here);
		if (cursor === app.workspace) break;
		cursor = here.info.value.parent;
	}
	// A move can change a link in the path without revoking any of these holds.
	function ceiling() {
		let expected: WorkspaceId | null = at;
		let role = app.role;
		for (const [workspace, here] of path) {
			const current = roleHere(here);
			const { workspace: live, parent } = here.info.value;
			if (expected !== workspace || live !== workspace) break;
			if (!reaches(current, role)) role = current;
			if (workspace === app.workspace) return role;
			expected = parent;
		}
		throw forbidden("roam-mcp: out of scope");
	}
	const grant: AppGrant = { ...app, role: ceiling() };
	const sources: NativeWatchable<unknown>[] = [...path.values()].flatMap((here) => [here.state, here.info]);
	return {
		at,
		here: path.get(at)!, // Dispatch through the same live reference we check.
		grant,
		sources,
		check: () => {
			if (ceiling() !== grant.role) throw forbidden("roam-mcp: access changed");
		},
	};
}
