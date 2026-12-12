// A registered Selection as a page or server code lists it (target §14, "Selections"): `serveSelections`, through
// which a plugin registers the Selections its screens show (`Selections`, one contributor object per Selection,
// `<selection>.selection`), and `SelectionList`, one list object per screen, admitted for a person present in its
// workspace (a Selection of thing kinds: an owner) or the server (present everywhere), its rows a Chord list
// (`self.list`) over the ordered member of its source object (`SelectionSource`, one per key: registered name,
// workspace and the caller). The source attaches to the World's view of that key, shared by every screen with an equal
// key; its rows are the cached records themselves, projected only for what a window shows (Chord's ordered source over
// the owner's values). Time windows age rows out in the World (`expiries.ts`): no param of the list moves with time.

import {
	type Admission,
	type AdmitSelf,
	allow,
	CallerKey,
	constant,
	contribute,
	deny,
	type FacetHost,
	type KindName,
	type OrderedValueObserver,
	type P4Principal,
	SelectionList,
	str,
	type TableItem,
	type Watchable,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { callerKey } from "@earendil-works/p4/v1/server";
import { DENIED } from "./admission.ts";
import { callerOfKey } from "./callers.ts";
import {
	AccessHandles,
	attachToWorld,
	Gives,
	heldIdOf,
	OwnerAccess,
	Selections,
	WorkspaceKinds,
} from "./contract.server.ts";
import type { Caller } from "./contract.ts";
import { messages } from "./messages.ts";
import { thingsPlugin } from "./plugin.ts";
import type { Selection, SelectionSpec } from "./selection-spec.ts";
import { SelectionRowOrder } from "./selection-spec.ts";
import type { WorkspaceKindInfo } from "./workspace.ts";
import type { SelectionViewer } from "./world.ts";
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
export const SELECTION_PAGE = 50;

/**
 * The rows of a registered Selection as `callerKey` (a person's or the server's) sees it under `workspace`: the World's
 * view of that key, one source for every screen asking it (each screen's list keeps its own windows over it).
 */
const SelectionSource = thingsPlugin.local("selection-source", {
	version: 2,
	params: { selection: str(), workspace: WorkspaceId, callerKey: CallerKey },
	members: { rows: SelectionRowOrder },
});

/** Serves `SelectionList` on `host` over its source object `SelectionSource`. */
export function serveSelectionList(host: FacetHost<P4Principal>): void {
	host.serve(SelectionSource, ({ selection, workspace, callerKey: caller }, self) => {
		const handles = self.registry(AccessHandles);
		// A store object that ended ends the attachment: the next store's handle attaches again.
		self.retryOn(handles);
		const viewer = viewerOf(callerOfKey(caller));
		/** The attachment now: what the windows project through. */
		let hold: ViewHold | undefined;
		return {
			rows: self.ordered(
				async (observer: OrderedValueObserver<Ref>, ctx) => {
					const attached = await attachToWorld(
						handles,
						(handle) => handle.view({ selection, viewer, workspace }, observer, ctx),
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
		({ selection, workspace }, principal, _admitted, self) => {
			const source = self.get(SelectionSource, { selection, workspace, callerKey: callerKey(principal) });
			const list = self.list("rows", source.rows, { first: SELECTION_PAGE });
			return { list: list.value, more: (ctx) => list.more(ctx) };
		},
		{ admit: admitSelection },
	);
}

const SERVER_VIEWER: SelectionViewer = { kind: "server" };

/**
 * Whose eyes the caller sees a Selection with: a person's, or the server's (the admission lets in no one else, so no
 * other caller reaches a source).
 */
function viewerOf(caller: Caller): SelectionViewer {
	return caller.kind === "person" ? { kind: "person", person: caller.person } : SERVER_VIEWER;
}

/**
 * `SelectionList`'s admission, live: its name registered; then the server, for any workspace id (one of no workspace
 * is an empty view); a person present in its workspace (their answer on its own thing, through `Gives`; Pi's id read
 * for `PI_WORKSPACE`), and an owner for a Selection of thing kinds (anyone else's things are a workspace's lists).
 */
function admitSelection(
	{ selection, workspace }: { readonly selection: string; readonly workspace: WorkspaceId },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<Present>> {
	const selections = self.registry(Selections);
	if (principal.kind === "server")
		return self.derive([selections], ([views]) => (views.has(selection) ? PRESENT : UNKNOWN));
	if (principal.kind !== "person") return constant(NOT_A_PERSON);
	const caller = callerKey(principal);
	// For `""` (Pi) the sources resolve it themselves (the World); its own answer is keyed by Pi's id.
	const gives = self.get(Gives, { workspace, callerKey: caller }).answers;
	const owner = self.get(OwnerAccess, { callerKey: caller }).owner;
	return self.derive(
		[selections, self.registry(WorkspaceKinds), heldIdOf(workspace, self), gives, owner],
		([views, workspaceKinds, id, answers, isOwner]) => {
			const registered = views.get(selection)?.value;
			if (registered === undefined) return UNKNOWN;
			if (answers[id] === undefined) return DENIED;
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

const NOT_A_PERSON: Admission<never> = deny(
	"things: a Selection is a person's or the server's",
	messages.message("notGiven"),
);
const UNKNOWN: Admission<never> = deny("things: no such Selection", messages.message("selectionUnknown"));
const OWNERS: Admission<never> = deny(
	"things: a Selection of things is an owner's",
	messages.message("selectionOwners"),
);
