// The onboarding plugin on the server: the owners' progress (`OnboardingStore`) and the calling owner's onboarding
// (`Onboarding`, owner-only). A track's session is made at the owner's first press that needs it (`open`), not at the
// plugin's start, so a Pi whose owners never take the tour gets none.

import {
	type Ctx,
	defineFacet,
	type P4Principal,
	type PersonId,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import { admitOwner, makeWorkspace, Things } from "@earendil-works/p4/v1/server";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { Onboarding } from "./contract.ts";
import type { Track } from "./steps.ts";
import { OnboardingStore, serveStore } from "./store.ts";

/** The name a track's session is made with: a stand-in its first message replaces (`nameFromFirstMessage`). */
const SESSION_NAME = "My first session";

export default defineFacet((host) => {
	serveStore(host);
	host.serve(
		Onboarding,
		(_params, principal, _admitted, self) => {
			// Admitted by `admitOwner`: the caller is a person, an owner.
			const { person } = principal as Extract<P4Principal, { kind: "person" }>;
			const store = self.get(OnboardingStore, {});
			const rows = self.liveQuery(store.progress.ofPerson, { person }, { first: TRACKS });
			// One `open` at a time per track (this object is the person's, shared by every tab and device): two shown at
			// once would each find no session and make one. A rejection doesn't hold up the next.
			const opening = new Map<Track, Promise<unknown>>();
			const oneAtATime = <T>(track: Track, fn: () => Promise<T>): Promise<T> => {
				const run = (opening.get(track) ?? Promise.resolve()).then(fn);
				opening.set(
					track,
					run.then(
						() => undefined,
						() => undefined,
					),
				);
				return run;
			};
			return {
				tracks: self.derive([rows], ([{ rows: tracks }]) => tracks),
				open: ({ track }, ctx) => oneAtATime(track, () => open(person, track, ctx)),
				reach: ({ track, step }, ctx) => store.reach({ person, track, step }, ctx),
				finish: ({ track }, ctx) => store.finish({ person, track }, ctx),
				startOver: async ({ track }, ctx) => {
					const session = await liveSession(await store.workspaceOf({ person, track }, ctx), ctx);
					if (session !== undefined) await archive(session, ctx);
					await store.forget({ person, track }, ctx);
					return null;
				},
			};

			/** The track's live session, made in Pi by `person` where none is stored or it was archived or removed. */
			async function open(person: PersonId, track: Track, ctx: Ctx<P4Principal>): Promise<WorkspaceId> {
				const live = await liveSession(await store.workspaceOf({ person, track }, ctx), ctx);
				if (live !== undefined) return live;
				const things = await ctx.get(Things, {});
				const pi = await things.pi({}, ctx);
				const { workspace } = await makeWorkspace(
					things,
					SessionWorkspace,
					{
						workspace: pi,
						name: SESSION_NAME,
						input: { nameFromFirstMessage: true },
						by: { kind: "person", person },
					},
					ctx,
				);
				await store.opened({ person, track, workspace }, ctx);
				return workspace;
			}
		},
		{ admit: admitOwner },
	);
});

/** How many tracks there are: the most rows a person has (one per track, the key). */
const TRACKS = 2;

/** `workspace` where it is live (not archived, not removed); `undefined` for none or one that isn't. */
async function liveSession(workspace: WorkspaceId | null, ctx: Ctx<P4Principal>): Promise<WorkspaceId | undefined> {
	if (workspace === null) return undefined;
	const things = await ctx.get(Things, {});
	// A removed workspace is left out of the answer.
	const [state] = await things.archivedOf({ workspaces: [workspace] }, ctx);
	return state?.archived === false ? workspace : undefined;
}

/**
 * Archives `session` in the place right above it (Pi, its project, or wherever a move put it), as the calling owner,
 * who has Move everywhere: archived, not removed, so Restore in Coding brings it back.
 */
async function archive(session: WorkspaceId, ctx: Ctx<P4Principal>): Promise<void> {
	const held = await ctx.get(Workspace, { workspace: session });
	const { info } = held;
	const { parent } = info.value;
	held.release();
	if (parent === null) return;
	const above = await ctx.get(Workspace, { workspace: parent });
	try {
		await withTicks(above, "move")?.archiveWorkspace({ workspace: session, archived: true }, ctx);
	} finally {
		above.release();
	}
}
