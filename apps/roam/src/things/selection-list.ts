// A registered Selection as a page or server code lists it (target §14, "Selections").
// Admitted for a person present in its workspace, or the server; which rows a person gets is the World's to say
// (`World.#seesLine`, `#seesThing`): the workspaces they have a role at, and the things on which their role gives a tick.
// Its source attaches to the World's view of its key, shared by every screen with an equal key; its rows are the
// cached records themselves, projected only for what a window shows. Time windows age rows out in the World: no param
// of the list moves with time.

import {
	type Admission,
	type AdmitSelf,
	allow,
	CallerKey,
	constant,
	contribute,
	deny,
	type FacetHost,
	type OrderedValueObserver,
	type PiRoamPrincipal,
	SelectionList,
	str,
	type Watchable,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { callerKey } from "@earendil-works/pi-roam/v1/server";
import { DENIED } from "./admission.ts";
import { callerOfKey } from "./callers.ts";
import { AccessHandles, attachToWorld, Gives, heldIdOf, Selections } from "./contract.server.ts";
import type { Caller } from "./contract.ts";
import { messages } from "./messages.ts";
import { thingsPlugin } from "./plugin.ts";
import { type Selection, SelectionRowOrder } from "./selection-spec.ts";
import type { SelectionViewer } from "./world.ts";
import type { Ref } from "./world-view.ts";
import type { ViewHold } from "./world-views.ts";

/**
 * Registers `selections` on `host` (a plugin's server facet): each in `Selections` while the plugin is installed (the
 * first by plugin name wins a name).
 */
export function serveSelections(host: FacetHost<PiRoamPrincipal>, selections: readonly Selection[]): void {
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
	version: 1,
	params: { selection: str(), workspace: WorkspaceId, callerKey: CallerKey },
	members: { rows: SelectionRowOrder },
});

/** Serves `SelectionList` on `host` over its source object `SelectionSource`. */
export function serveSelectionList(host: FacetHost<PiRoamPrincipal>): void {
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
 * for `PI_WORKSPACE`), whatever kinds it selects: the World judges each row for them. An agent is refused.
 */
function admitSelection(
	{ selection, workspace }: { readonly selection: string; readonly workspace: WorkspaceId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<Present>> {
	const selections = self.registry(Selections);
	if (principal.kind === "server")
		return self.derive([selections], ([views]) => (views.has(selection) ? PRESENT : UNKNOWN));
	if (principal.kind !== "person") return constant(NOT_A_PERSON);
	const caller = callerKey(principal);
	// For `""` (Pi) the sources resolve it themselves (the World); its own answer is keyed by Pi's id.
	const gives = self.get(Gives, { workspace, callerKey: caller }).answers;
	return self.derive([selections, heldIdOf(workspace, self), gives], ([views, id, answers]) => {
		if (!views.has(selection)) return UNKNOWN;
		return answers[id] === undefined ? DENIED : PRESENT;
	});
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
