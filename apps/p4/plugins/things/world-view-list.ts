// A registered World view as a page lists it (target §14, "World views"): `serveWorldViews`, through which a plugin
// registers the views its screens show (`WorldViews`, one contributor object per view, `<view>.world-view`), and
// `ViewList`, one list object per screen, admitted for a person present in its scope (a view selecting thing kinds:
// an owner), its rows a Chord list (`self.list`) over the ordered member of its source object (`WorldViewSource`, one
// per screen). The source attaches to the World's view of the screen's key (registered name, scope, the person, its
// `since` and `keep`): the World's view of that key is shared by every screen with an equal key; its rows are the
// cached records themselves, projected only for what a window shows (Chord's ordered source over the owner's values).
// `since` and `keep` re-point the screen's source (`point`), never a view another screen shares; they live in the
// source, so the page sends them again at every hold that becomes live (a restart begins at none).

import {
	type Admission,
	type AdmitSelf,
	allow,
	arr,
	constant,
	contribute,
	deny,
	type FacetHost,
	int,
	local,
	method,
	type OrderedValueObserver,
	obj,
	opt,
	type P4Principal,
	str,
	type TableItem,
	ViewList,
	ViewRowOrder,
	type Watchable,
} from "@earendil-works/p4/v1";
import { callerKey } from "@earendil-works/p4/v1/server";
import { DENIED } from "./admission.ts";
import { callerOfKey } from "./callers.ts";
import { AccessHandles, attachToWorld, Gives, OwnerAccess, WorkspaceKinds, WorldViews } from "./contract.server.ts";
import { messages } from "./messages.ts";
import type { WorkspaceKindInfo } from "./workspace.ts";
import type { Ref } from "./world-view.ts";
import type { WorldView, WorldViewSpec } from "./world-view-spec.ts";
import type { ViewHold } from "./world-views.ts";

/**
 * Registers `views` on `host` (a plugin's server facet): each in `WorldViews` while the plugin is installed (the first
 * by plugin name wins a name).
 */
export function serveWorldViews(host: FacetHost<P4Principal>, views: readonly WorldView[]): void {
	for (const view of views) {
		contribute(host, `${view.name}.world-view`, (self) => self.contribute(WorldViews, view));
	}
}

/** How many rows a list's first page and each `more` take (target §14: a page of 50). */
const PAGE = 50;

/**
 * One screen's rows of a registered World view, as `caller` sees it under `scope`: the World's view of its key,
 * re-pointed by `point` (a `since` or a `keep` changed; one left out stays).
 */
const WorldViewSource = local("things.world-view-source", {
	version: 1,
	params: { view: str(), worldView: str(), scope: str(), caller: str() },
	members: {
		rows: ViewRowOrder,
		point: method(obj({ since: opt(int()), keep: opt(arr(str())) })),
	},
});

/** Serves `ViewList` on `host` over its source object `WorldViewSource`. */
export function serveViewList(host: FacetHost<P4Principal>): void {
	host.serve(WorldViewSource, ({ worldView, scope, caller }, self) => {
		const handles = self.registry(AccessHandles);
		// A store object that ended ends the attachment: the next store's handle attaches again.
		self.retryOn(handles);
		const of = callerOfKey(caller);
		// The admission lets in persons only.
		const person = of.kind === "person" ? of.person : "";
		// Kept by hand, not as an input of `self.ordered(over, attach)`: a new input restarts the windows at a first page,
		// while a re-pointed `since` or `keep` keeps each window's end (target §14).
		let since = 0;
		let keep: readonly string[] = [];
		/** The attachment now: what the windows project through and `point` re-points. */
		let hold: ViewHold | undefined;
		return {
			rows: self.ordered(
				async (observer: OrderedValueObserver<Ref>, ctx) => {
					const asked = { since, keep };
					const attached = await attachToWorld(
						handles,
						(handle) => handle.view({ worldView, person, scope, ...asked }, observer, ctx),
						ctx,
					);
					hold = attached;
					// Re-pointed while it attached: its value is the new key's (calls told before it resolved count for
					// nothing; the value it resolves with is the one).
					if (since !== asked.since || keep !== asked.keep) attached.point(since, keep);
					return {
						value: attached.value,
						detach: () => {
							attached.detach();
							if (hold === attached) hold = undefined;
						},
					};
				},
				// Chord projects only while an attachment stands: the hold it resolved with.
				{ project: (ref: Ref) => hold!.project(ref) },
			),
			point: async (next) => {
				since = next.since ?? since;
				keep = next.keep ?? keep;
				hold?.point(since, keep);
				return null;
			},
		};
	});
	host.serve(
		ViewList,
		({ view, worldView, scope }, principal, _admitted, self) => {
			const source = self.get(WorldViewSource, { view, worldView, scope, caller: callerKey(principal) });
			const list = self.list("rows", source.rows, { first: PAGE });
			return {
				list: list.value,
				more: (ctx) => list.more(ctx),
				since: (since, ctx) => source.point({ since }, ctx),
				keep: (keep, ctx) => source.point({ keep }, ctx),
			};
		},
		{ admit: admitView },
	);
}

/**
 * `ViewList`'s admission: a person present in its scope (their answer on its own thing, through `Gives`), its name
 * registered, and an owner for a view selecting thing kinds (anyone else's things are a workspace's lists), live.
 */
function admitView(
	{ worldView, scope }: { readonly worldView: string; readonly scope: string },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<Present>> {
	if (principal.kind !== "person") return constant(NOT_A_PERSON);
	const caller = callerKey(principal);
	const gives = self.get(Gives, { workspace: scope, caller }).answers;
	const owner = self.get(OwnerAccess, { caller }).owner;
	return self.derive(
		[self.registry(WorldViews), self.registry(WorkspaceKinds), gives, owner],
		([views, workspaceKinds, answers, isOwner]) => {
			const registered = views.get(worldView)?.value;
			if (registered === undefined) return UNKNOWN;
			if (answers[scope] === undefined) return DENIED;
			return !isOwner && selectsThings(registered.spec.of, workspaceKinds) ? OWNERS : PRESENT;
		},
	);
}

/**
 * Whether `of` may select thing kinds: every kind, an interface's, or a name that is no registered workspace kind (an
 * uninstalled one counts as a thing kind: the narrower admission).
 */
function selectsThings(
	of: WorldViewSpec["of"],
	workspaceKinds: ReadonlyMap<string, TableItem<WorkspaceKindInfo>>,
): boolean {
	return of.kind !== "kinds" || of.kinds.some((kind) => !workspaceKinds.has(kind));
}

/** What a present caller is admitted with: nothing (a list has no ticks). */
type Present = Record<string, never>;

/** A present caller's admission: one value, so an unchanged one re-admits nobody. */
const PRESENT: Admission<Present> = allow({});

const NOT_A_PERSON: Admission<never> = deny("things: a World view is a person's", messages.message("notGiven"));
const UNKNOWN: Admission<never> = deny("things: no such World view", messages.message("worldViewUnknown"));
const OWNERS: Admission<never> = deny(
	"things: a World view of things is an owner's",
	messages.message("worldViewOwners"),
);
