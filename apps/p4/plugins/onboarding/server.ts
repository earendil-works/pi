// The onboarding plugin on the server: the app building place's kind (`BuildPlace`), the record of each path's
// workspace (`PlacesStore`) and the owner's onboarding (`OnboardingPlaces`).
// A path's workspace is made on its first Start, not at the plugin's start, so a Pi whose owner never onboards gets none.

import { defineFacet, eq, type P4Principal, query, Workspace, withTicks } from "@earendil-works/p4/v1";
import { admitOwner, makeWorkspace, Things, workspaceServer } from "@earendil-works/p4/v1/server";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { BuildPlace, OnboardingApp, OnboardingPlaces } from "./contract.ts";
import { Places, PlacesStore, Shown } from "./own.ts";

export default defineFacet((host) => {
	// Written in the make's commit, as any kind with an app of its own: every link to the place opens the guide.
	workspaceServer(host, BuildPlace, { making: async () => ({ opensWith: { kind: "app", app: OnboardingApp } }) });
	host.serve(PlacesStore, (_params, self) => {
		const places = self.table(Places);
		const shown = self.table(Shown);
		return {
			session: self.derive(
				[
					self.query(
						places,
						query(Places).where((row) => eq(row.path, "coding")),
						1,
					),
				],
				([rows]) => rows[0]?.workspace ?? null,
			),
			shown: self.derive(
				[
					self.query(
						shown,
						query(Shown).where((row) => eq(row.slot, "owner")),
						1,
					),
				],
				([rows]) => rows.length > 0,
			),
			placeOf: ({ path }, ctx) => self.tx(async (tx) => (await tx.get(places, { path }))?.workspace ?? null, ctx),
			record: ({ path, workspace }, ctx) =>
				self.tx(async (tx) => {
					tx.put(places, { path, workspace });
					return null;
				}, ctx),
			markShown: (ctx) =>
				self.tx(async (tx) => {
					tx.put(shown, { slot: "owner" });
					return null;
				}, ctx),
			forget: (ctx) =>
				self.tx(async (tx) => {
					tx.delete(places, { path: "coding" });
					tx.delete(shown, { slot: "owner" });
					return null;
				}, ctx),
		};
	});
	host.serve(
		OnboardingPlaces,
		(_params, principal, _admitted, self) => {
			const store = self.get(PlacesStore, {});
			return {
				session: store.session,
				shown: store.shown,
				markShown: (ctx) => store.markShown(ctx),
				restart: async (ctx) => {
					const things = await ctx.get(Things, {});
					const session = await store.placeOf({ path: "coding" }, ctx);
					const [state] = session === null ? [] : await things.archivedOf({ workspaces: [session] }, ctx);
					// Archived, not removed: Restore in the coding app brings it back. Pi is the session's parent, where the
					// admitted owner has every tick.
					if (session !== null && state?.archived === false) {
						const pi = await ctx.get(Workspace, { workspace: await things.pi({}, ctx) });
						await withTicks(pi, "move")!.archiveWorkspace({ workspace: session, archived: true }, ctx);
					}
					await store.forget(ctx);
					return null;
				},
				open: async ({ path }, ctx) => {
					const things = await ctx.get(Things, {});
					const pi = await things.pi({}, ctx);
					let workspace = await store.placeOf({ path }, ctx);
					// One still live is the path's; one archived or removed (left out of the answer) is made anew.
					const [state] = workspace === null ? [] : await things.archivedOf({ workspaces: [workspace] }, ctx);
					if (workspace === null || state?.archived !== false) {
						// Admitted by `admitOwner`: the caller is a person.
						const { person } = principal as Extract<P4Principal, { kind: "person" }>;
						const by = { kind: "person", person } as const;
						const made = { workspace: pi, input: {}, by };
						({ workspace } =
							path === "coding"
								? await makeWorkspace(things, SessionWorkspace, { ...made, name: "Onboarding" }, ctx)
								: await makeWorkspace(things, BuildPlace, { ...made, name: "App building" }, ctx));
						await store.record({ path, workspace }, ctx);
					}
					// The coding path starts in Pi, as the coding app always does: its session waits for "Show me around".
					return path === "coding" ? pi : workspace;
				},
			};
		},
		{ admit: admitOwner },
	);
});
