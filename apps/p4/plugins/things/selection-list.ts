// A registered Selection as a page lists it (target §14, "Selections"): `serveSelections`, through which a plugin
// registers the Selections its screens show (`Selections`, one contributor object per Selection,
// `<selection>.selection`), and `SelectionList`, one list object per screen, admitted for a person present in its scope
// (a Selection of thing kinds: an owner), its rows a Chord list (`self.list`) over the ordered member of its source
// object (`SelectionSource`, one per screen). The source attaches to the World's view of the screen's key (registered
// name, scope, the person, its `since`): the World's view of that key is shared by every screen with an equal key; its
// rows are the cached records themselves, projected only for what a window shows (Chord's ordered source over the
// owner's values). `since` re-points the screen's source (`point`), never a view another screen shares; it lives in the
// source, so the page sends it again at every hold that becomes live (a restart begins at none).

import {
	type Admission,
	type AdmitSelf,
	allow,
	constant,
	contribute,
	deny,
	type FacetHost,
	int,
	local,
	method,
	type OrderedValueObserver,
	type P4Principal,
	SelectionList,
	SelectionRowOrder,
	str,
	type TableItem,
	type Watchable,
} from "@earendil-works/p4/v1";
import { callerKey } from "@earendil-works/p4/v1/server";
import { DENIED } from "./admission.ts";
import { callerOfKey } from "./callers.ts";
import { AccessHandles, attachToWorld, Gives, OwnerAccess, Selections, WorkspaceKinds } from "./contract.server.ts";
import { messages } from "./messages.ts";
import type { Selection, SelectionSpec } from "./selection-spec.ts";
import type { WorkspaceKindInfo } from "./workspace.ts";
import type { Ref } from "./world-view.ts";
import type { ViewHold } from "./world-views.ts";

/**
 * Registers `selections` on `host` (a plugin's server facet): each in `Selections` while the plugin is installed (the
 * first by plugin name wins a name).
 */
export function serveSelections(host: FacetHost<P4Principal>, selections: readonly Selection[]): void {
	for (const selection of selections) {
		contribute(host, `${selection.name}.selection`, (self) => self.contribute(Selections, selection));
	}
}

/** How many rows a list's first page and each `more` take (target §14: a page of 50). */
const PAGE = 50;

/**
 * One screen's rows of a registered Selection, as `caller` sees it under `scope`: the World's view of its key,
 * re-pointed by `point` (its `since` changed).
 */
const SelectionSource = local("things.selection-source", {
	version: 1,
	params: { view: str(), selection: str(), scope: str(), caller: str() },
	members: {
		rows: SelectionRowOrder,
		point: method(int({ min: 0 })),
	},
});

/** Serves `SelectionList` on `host` over its source object `SelectionSource`. */
export function serveSelectionList(host: FacetHost<P4Principal>): void {
	host.serve(SelectionSource, ({ selection, scope, caller }, self) => {
		const handles = self.registry(AccessHandles);
		// A store object that ended ends the attachment: the next store's handle attaches again.
		self.retryOn(handles);
		const of = callerOfKey(caller);
		// The admission lets in persons only.
		const person = of.kind === "person" ? of.person : "";
		// Kept by hand, not as an input of `self.ordered(over, attach)`: a new input restarts the windows at a first page,
		// while a re-pointed `since` keeps each window's end (target §14).
		let since = 0;
		/** The attachment now: what the windows project through and `point` re-points. */
		let hold: ViewHold | undefined;
		return {
			rows: self.ordered(
				async (observer: OrderedValueObserver<Ref>, ctx) => {
					const asked = since;
					const attached = await attachToWorld(
						handles,
						(handle) => handle.view({ selection, person, scope, since: asked }, observer, ctx),
						ctx,
					);
					hold = attached;
					// Re-pointed while it attached: its value is the new key's (calls told before it resolved count for
					// nothing; the value it resolves with is the one).
					if (since !== asked) attached.point(since);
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
				since = next;
				hold?.point(since);
				return null;
			},
		};
	});
	host.serve(
		SelectionList,
		({ view, selection, scope }, principal, _admitted, self) => {
			const source = self.get(SelectionSource, { view, selection, scope, caller: callerKey(principal) });
			const list = self.list("rows", source.rows, { first: PAGE });
			return {
				list: list.value,
				more: (ctx) => list.more(ctx),
				since: (since, ctx) => source.point(since, ctx),
			};
		},
		{ admit: admitSelection },
	);
}

/**
 * `SelectionList`'s admission: a person present in its scope (their answer on its own thing, through `Gives`), its name
 * registered, and an owner for a Selection of thing kinds (anyone else's things are a workspace's lists), live.
 */
function admitSelection(
	{ selection, scope }: { readonly selection: string; readonly scope: string },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<Present>> {
	if (principal.kind !== "person") return constant(NOT_A_PERSON);
	const caller = callerKey(principal);
	const gives = self.get(Gives, { workspace: scope, caller }).answers;
	const owner = self.get(OwnerAccess, { caller }).owner;
	return self.derive(
		[self.registry(Selections), self.registry(WorkspaceKinds), gives, owner],
		([views, workspaceKinds, answers, isOwner]) => {
			const registered = views.get(selection)?.value;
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
	of: SelectionSpec["of"],
	workspaceKinds: ReadonlyMap<string, TableItem<WorkspaceKindInfo>>,
): boolean {
	return of.kind !== "kinds" || of.kinds.some((kind) => !workspaceKinds.has(kind));
}

/** What a present caller is admitted with: nothing (a list has no ticks). */
type Present = Record<string, never>;

/** A present caller's admission: one value, so an unchanged one re-admits nobody. */
const PRESENT: Admission<Present> = allow({});

const NOT_A_PERSON: Admission<never> = deny("things: a Selection is a person's", messages.message("notGiven"));
const UNKNOWN: Admission<never> = deny("things: no such Selection", messages.message("selectionUnknown"));
const OWNERS: Admission<never> = deny(
	"things: a Selection of things is an owner's",
	messages.message("selectionOwners"),
);
