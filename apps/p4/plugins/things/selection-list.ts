// A registered Selection as a page lists it (target §14, "Selections"): `serveSelections`, through which a plugin
// registers the Selections its screens show (`Selections`, one contributor object per Selection,
// `<selection>.selection`), and `SelectionList`, one list object per screen, admitted for a person present in its scope
// (a Selection of thing kinds: an owner), its rows a Chord list (`self.list`) over the ordered member of its source
// object (`SelectionSource`, one per key: registered name, scope, the person and the screen's `since`, a param of the
// list). The source attaches to the World's view of that key, shared by every screen with an equal key; its rows are
// the cached records themselves, projected only for what a window shows (Chord's ordered source over the owner's
// values). A screen whose `since` changes holds another list object (rare: a screen's `since` moves when its person
// asks).

import {
	type Admission,
	type AdmitSelf,
	allow,
	CallerKey,
	constant,
	contribute,
	deny,
	type EpochMs,
	type FacetHost,
	int,
	type KindName,
	local,
	type OrderedValueObserver,
	type P4Principal,
	SelectionList,
	SelectionRowOrder,
	str,
	type TableItem,
	type Watchable,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { callerKey } from "@earendil-works/p4/v1/server";
import { DENIED } from "./admission.ts";
import { callerOfKey } from "./callers.ts";
import { AccessHandles, attachToWorld, Gives, OwnerAccess, Selections, WorkspaceKinds } from "./contract.server.ts";
import { NO_PERSON } from "./contract.ts";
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
 * The rows of a registered Selection as `caller` sees it under `scope` from `since` on: the World's view of that key,
 * one source for every screen asking it (each screen's list keeps its own windows over it).
 */
const SelectionSource = local("things.selection-source", {
	version: 1,
	params: { selection: str(), scope: WorkspaceId, callerKey: CallerKey, since: int<EpochMs>({ min: 0 }) },
	members: { rows: SelectionRowOrder },
});

/** Serves `SelectionList` on `host` over its source object `SelectionSource`. */
export function serveSelectionList(host: FacetHost<P4Principal>): void {
	host.serve(SelectionSource, ({ selection, scope, callerKey: caller, since }, self) => {
		const handles = self.registry(AccessHandles);
		// A store object that ended ends the attachment: the next store's handle attaches again.
		self.retryOn(handles);
		const asker = callerOfKey(caller);
		// The admission lets in persons only.
		const person = asker.kind === "person" ? asker.person : NO_PERSON;
		/** The attachment now: what the windows project through. */
		let hold: ViewHold | undefined;
		return {
			rows: self.ordered(
				async (observer: OrderedValueObserver<Ref>, ctx) => {
					const attached = await attachToWorld(
						handles,
						(handle) => handle.view({ selection, person, scope, since }, observer, ctx),
						ctx,
					);
					hold = attached;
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
		};
	});
	host.serve(
		SelectionList,
		({ selection, scope, since }, principal, _admitted, self) => {
			const source = self.get(SelectionSource, { selection, scope, callerKey: callerKey(principal), since });
			const list = self.list("rows", source.rows, { first: PAGE });
			return { list: list.value, more: (ctx) => list.more(ctx) };
		},
		{ admit: admitSelection },
	);
}

/**
 * `SelectionList`'s admission: a person present in its scope (their answer on its own thing, through `Gives`), its name
 * registered, and an owner for a Selection of thing kinds (anyone else's things are a workspace's lists), live.
 */
function admitSelection(
	{ selection, scope }: { readonly selection: string; readonly scope: WorkspaceId },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<Present>> {
	if (principal.kind !== "person") return constant(NOT_A_PERSON);
	const caller = callerKey(principal);
	const gives = self.get(Gives, { workspace: scope, callerKey: caller }).answers;
	const owner = self.get(OwnerAccess, { callerKey: caller }).owner;
	return self.derive(
		[self.registry(Selections), self.registry(WorkspaceKinds), gives, owner],
		([views, workspaceKinds, answers, isOwner]) => {
			const registered = views.get(selection)?.value;
			if (registered === undefined) return UNKNOWN;
			if (answers[scope] === undefined) return DENIED;
			return !isOwner && selectsThings(registered.spec.rows, workspaceKinds) ? OWNERS : PRESENT;
		},
	);
}

/**
 * Whether `rows` may select thing kinds: every kind, an interface's, or a name that is no registered workspace kind (an
 * uninstalled one counts as a thing kind: the narrower admission).
 */
function selectsThings(
	rows: SelectionSpec["rows"],
	workspaceKinds: ReadonlyMap<KindName, TableItem<WorkspaceKindInfo>>,
): boolean {
	return rows.kind !== "kinds" || rows.kinds.some((kind) => !workspaceKinds.has(kind));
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
