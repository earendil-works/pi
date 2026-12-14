// The things layer's lists on the page (target §14, §18): one hook per list object of `lists.ts`, `useSelection` for a
// registered Selection (one generic hook, `SelectionList`), `useLocate`, and `useTargetNames` (workspaces and things by
// id, a chunk of ids per object). A workspace's children are its hold's (`useWorkspace(id, ["children"])`, ready
// `held.data.children`). Each holds its object through `useHeld` (the page's one reference per params) and answers in
// the hold's words: loading, unavailable (not present there; for the pickers, no Share there), failed (the hold itself
// refused, its words), or ready with its rows: a whole list (`WholeHold`: things, the management listing, people, the
// people and groups picker) with every row, one object for every component and screen asking it; a paged one
// (`PagedHold`: the agents picker's read-now pages; a Selection and the archive list, one object per screen,
// `useScreenId` or the `screen` a page-wide caller names) with the rows loaded so far, whether more follow and `more`
// (a window told with no row while more follow asks its next page itself). The page sorts and filters whole lists
// itself (`compareNames`, `matchesWords`). Filters take tokens and the hook sends their names. Hooks only, in the
// base's page code (`/v1/web`).

import {
	BACKGROUND_CONTEXT,
	type Context,
	type Contract,
	type KindName,
	type ParamsOf,
	type PersonId,
	type Reference,
	type SelectionRowKey,
	type ThingId,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/p4/v1";
import {
	type Hold,
	PageConnection,
	type Read,
	type Target,
	useHeld,
	useHeldEach,
	useHost,
	useRegistry,
	useScreenId,
} from "@earendil-works/p4/v1/web";
import { useEffect, useMemo, useState } from "react";
import { NO_READ } from "../api/v1/web/access.ts";
import { answerCache } from "../api/v1/web/answer-cache.ts";
import { LOADING, UNAVAILABLE } from "../api/v1/web/held.ts";
import { NO_KIND } from "./contract.ts";
import type { ThingInterface } from "./interface.ts";
import type { AnyKind } from "./kind.ts";
import {
	type AgentsAfter,
	AgentsPicker,
	AllGroups,
	AllInviteLinks,
	AllPeople,
	ArchivedList,
	type ArchivedRow,
	InviteLink,
	InviteLinks,
	type LinkPerson,
	type LinkRow,
	type ManagedRow,
	ManagedThingsList,
	type PersonRoleRow,
	PersonRoles,
	PickerList,
	type PickerRow,
	type PiGroupRow,
	type PiLinkRow,
	type PiPersonRow,
	type PrivateLeaving,
	PrivatePreview,
	type RolePlaceRow,
	RolePlaces,
	SelectionList,
	ShareList,
	type ShareRow,
	type ThingListRow,
	ThingsList,
} from "./lists.ts";
import { Locate, type LocateAnswer, NOT_ASKED } from "./locate.ts";
import type { InviteId } from "./people.ts";
import type { Selection, SelectionRow } from "./selection-spec.ts";
import { type ChunkState, type Chunks, NO_CHUNKS, nextChunks, releasedChunks } from "./target-chunks.ts";
import { TargetNames, type TargetThing, type TargetWorkspace } from "./target-names.ts";
import { useErrorText } from "./texts.ts";
import type { WorkspaceKind } from "./workspace.ts";

/**
 * A whole list as a hook answers it, in a hold's words: loading, unavailable (`why`, the host's words where it gave
 * some), failed (`error`, in the reader's words: the host refused the hold, its params refused), or ready with every
 * row.
 */
export type WholeHold<R> = NotReady | { readonly kind: "ready"; readonly rows: readonly R[] };

/** What a list or a lookup answers before it is ready: a hold's own non-ready states, word for word. */
export type NotReady = Exclude<Hold<Contract>, { readonly kind: "ready" }>;

/**
 * A paged list as a hook answers it: a whole list's states, but ready with its rows so far, whether more follow, and
 * `more`.
 */
export type PagedHold<R> =
	| Exclude<WholeHold<R>, { readonly kind: "ready" }>
	| {
			readonly kind: "ready";
			readonly rows: readonly R[];
			readonly moreAfter: boolean;
			/** Loads the next page; `null` when it is in (nothing when nothing follows). */
			readonly more: (context: Context) => Promise<null>;
	  };

/**
 * What a list filter's `kind` takes: a thing kind, a workspace kind or an interface (one name space); its name is
 * sent.
 */
export type ListKind =
	| Pick<AnyKind, "kind" | "name">
	| Pick<ThingInterface, "kind" | "name">
	| Pick<WorkspaceKind, "name" | "info">;

/** Where the things of a list come from: here, above, or both (left out). */
export type ListFrom = "here" | "above";

/**
 * Which screen a paged list belongs to (its list object's `screen`): the history entry's by default (`useScreenId`); a
 * page-wide caller names a fixed one (`"pi.page"`), so its list is the page's and one hold serves it across
 * navigations.
 */
export type ListScreen = { readonly screen?: string };

/**
 * Things linked in `workspace` or coming down to it, that the caller is let in on (`ThingsList`), whole, nearest last
 * (the farthest above first, down the path, those linked here last, ties by key; a page sorts them by name to show
 * them).
 */
export function useThings(
	workspace: WorkspaceId,
	filter: { readonly kind?: ListKind; readonly from?: ListFrom } = {},
): WholeHold<ThingListRow> {
	return useWhole<ThingListRow, typeof ThingsList>(ThingsList, {
		workspace,
		kind: filter.kind?.name ?? NO_KIND,
		from: filter.from ?? "",
	});
}

/**
 * The management listing of `workspace` (`ManagedThingsList`), whole: bare rows too for a Move, Hide or Share holder
 * there; anyone else present gets `useThings`' rows.
 */
export function useManagedThings(
	workspace: WorkspaceId,
	filter: { readonly kind?: ListKind; readonly from?: ListFrom } = {},
): WholeHold<ManagedRow> {
	return useWhole<ManagedRow, typeof ManagedThingsList>(ManagedThingsList, {
		workspace,
		kind: filter.kind?.name ?? NO_KIND,
		from: filter.from ?? "",
	});
}

/**
 * The parties with a role at `workspace`, and on `thing` there when given (`ShareList`, target §11, §14): the people
 * list and Share's, whole.
 */
export function usePeople(workspace: WorkspaceId, options: { readonly thing?: ThingId } = {}): WholeHold<ShareRow> {
	return useWhole<ShareRow, typeof ShareList>(ShareList, { workspace, thing: options.thing ?? ("" as ThingId) });
}

/** Every open invite link in the Pi (`AllInviteLinks`), whole, for its owners: This Pi's All invite links. */
export function useAllInviteLinks(): WholeHold<PiLinkRow> {
	return useWhole<PiLinkRow, typeof AllInviteLinks>(AllInviteLinks, {});
}

/** Every person in the Pi (`AllPeople`), whole, for its owners: This Pi's All people. */
export function useAllPeople(): WholeHold<PiPersonRow> {
	return useWhole<PiPersonRow, typeof AllPeople>(AllPeople, {});
}

/** Every group in the Pi (`AllGroups`), whole, for its owners: This Pi's All groups. */
export function useAllGroups(): WholeHold<PiGroupRow> {
	return useWhole<PiGroupRow, typeof AllGroups>(AllGroups, {});
}

/** The open invite links of `workspace` (`InviteLinks`), whole, for its Admins: Share's links list. */
export function useInviteLinks(workspace: WorkspaceId): WholeHold<LinkRow> {
	return useWhole<LinkRow, typeof InviteLinks>(InviteLinks, { workspace });
}

/**
 * The people open link `invite` of `workspace` brought (`InviteLink`), whole and live, for its Admins: a link's sheet
 * and its Revoke (whether a revoke removes each from the Pi, `goes`).
 */
export function useInviteLink(workspace: WorkspaceId, invite: InviteId): WholeHold<LinkPerson> {
	const hold = useHeld(InviteLink, { workspace, invite }, PEOPLE);
	return hold.kind === "ready" ? (wholeOf(hold.held.data.people) as WholeHold<LinkPerson>) : hold;
}

/** What a link's people's hold reads. */
const PEOPLE = ["people"] as const;

/** Every role row naming `person` at a live place (`PersonRoles`), whole and live, for the owners: a person's sheet. */
export function usePersonRoles(person: PersonId): WholeHold<PersonRoleRow> {
	const hold = useHeld(PersonRoles, { person }, ROLES);
	return hold.kind === "ready" ? (wholeOf(hold.held.data.roles) as WholeHold<PersonRoleRow>) : hold;
}

/** What a person's roles' hold reads. */
const ROLES = ["roles"] as const;

/**
 * The parties Private would stop coming in at `workspace` (`PrivatePreview`), whole and live, for its Share holders:
 * Share's Private confirm, held while it asks.
 */
export function usePrivatePreview(workspace: WorkspaceId): WholeHold<PrivateLeaving> {
	const hold = useHeld(PrivatePreview, { workspace }, LEAVING);
	return hold.kind === "ready" ? (wholeOf(hold.held.data.leaving) as WholeHold<PrivateLeaving>) : hold;
}

/** What Private's preview's hold reads. */
const LEAVING = ["leaving"] as const;

/**
 * The live workspaces at or below `under` where the caller has a role (`RolePlaces`), with `containers` only those of a
 * kind holding workspaces (the server's catalog decides), and with `makes` only where they may make that kind (its make
 * rule over their role there, inherited or their own), whole, by key (a page sorts them by path): the start screen's
 * Where, the places a session can be made in, the places a mention names.
 */
export function useRolePlaces(
	under: WorkspaceId,
	filter: { readonly containers?: true; readonly makes?: { readonly name: KindName } },
): WholeHold<RolePlaceRow> {
	return useWhole<RolePlaceRow, typeof RolePlaces>(RolePlaces, {
		under,
		kind: "",
		containers: filter.containers === true,
		makes: filter.makes?.name ?? "",
	});
}

/**
 * The picker of persons and groups in `workspace` (`PickerList`), whole and live: those the caller may put in or give
 * ticks (`people`) or the groups an invite from here may join (`inviteGroup`); the page filters them by words.
 */
export function usePicker(
	workspace: WorkspaceId,
	filter: { readonly purpose: "people" | "inviteGroup" },
): WholeHold<PickerRow> {
	return useWhole<PickerRow, typeof PickerList>(PickerList, { workspace, purpose: filter.purpose });
}

/**
 * The sessions' agents the picker offers in `workspace` (`AgentsPicker`), never a whole list: the newest first, or by
 * name from `query` (the page debounces it), read a page at a time by its `agents` (its first page at each query and
 * at each hold that goes live, the next at `more`; a repeated key dropped).
 */
export function useAgentsPicker(workspace: WorkspaceId, filter: { readonly query: string }): PagedHold<PickerRow> {
	return useAgentPages(useHeld(AgentsPicker, { workspace }, NO_READ), filter.query);
}

/**
 * The archive list of `workspace` (`ArchivedList`): the archived workspaces anywhere below it that a restore brings
 * back, those the caller would be present in and whose parent they stand at, for a caller present or inert there, the
 * newest archived first, a page at a time.
 */
export function useArchived(workspace: WorkspaceId, options: ListScreen = {}): PagedHold<ArchivedRow> {
	const screen = useView(options);
	return usePagedHold<ArchivedRow>(useHeld(ArchivedList, { workspace, screen }, LIST));
}

/**
 * A registered Selection's rows as the caller sees them under `workspace` (`SelectionList`, sending its name), paged;
 * the hold names its list, so its first answer carries the rows. The page merges the rows it keeps open (its open
 * sessions) with these itself.
 */
export function useSelection<K extends SelectionRowKey>(
	selection: Pick<Selection<K>, "name" | "~row">,
	options: { readonly workspace: WorkspaceId } & ListScreen,
): PagedHold<SelectionRow<K>> {
	const screen = useView(options);
	const params = { screen, selection: selection.name, workspace: options.workspace };
	// The server's rows are of the Selection's kinds (`rowsOf`), so their keys are `K`s.
	return usePagedHold<SelectionRow<K>>(useHeld(SelectionList, params, LIST));
}

/**
 * Where `target` sits, by its ids (`Locate`): a thing, a person or a group as seen from its workspace, or the workspace
 * itself; the path rows from Pi down to its workspace and its row. In a hold's words: loading, unavailable (one answer,
 * naming nothing, for every case no list would show), failed (the hold refused, its words), or where it sits. No
 * target: nothing held, loading (for a component that locates only some of what it shows).
 */
export function useLocate(target: Target | undefined): NotReady | Extract<LocateAnswer, { readonly kind: "ready" }> {
	const hold = useHeld(Locate, target === undefined ? undefined : locateParams(target), LOCATED);
	if (hold.kind !== "ready") return hold;
	const { located } = hold.held.data;
	// `Locate`'s one denial for every case no list would show: unavailable, naming nothing.
	return located.kind === "denied" ? UNAVAILABLE : located;
}

/** What `Locate` is asked for `target`: its workspace and its own id, nothing else named. */
function locateParams(target: Target): ParamsOf<typeof Locate> {
	switch (target.kind) {
		case "workspace":
			return { ...NOT_ASKED, workspace: target.workspace };
		case "thing":
			return { ...NOT_ASKED, workspace: target.workspace, thing: target.thing };
		case "person":
			return { ...NOT_ASKED, workspace: target.workspace, person: target.person };
		case "group":
			return { ...NOT_ASKED, workspace: target.workspace, group: target.group };
	}
}

/**
 * What `useTargetNames` answers: the rows of the ids asked about, by id (an id the caller may not hold has none, as one
 * that doesn't exist), and whether a chunk still loads.
 */
export type TargetNamesAnswer = {
	readonly loading: boolean;
	readonly workspaces: ReadonlyMap<WorkspaceId, TargetWorkspace>;
	readonly things: ReadonlyMap<ThingId, TargetThing>;
};

/**
 * The workspaces of `asked.workspaces` and the things of `asked.things` the caller may hold, by id (`TargetNames`):
 * each workspace's kind, name and whether they are present there (else inert: named, never opened); each thing's place,
 * kind and name, or, for a thing the caller isn't let in on at home, `asked.at` where they are let in on it (a session a
 * guest's things come down to; changing `at` asks the things again). Live and whole. The ids are held in chunks of up to `TARGET_NAMES_CHUNK`, one object each
 * (`target-chunks.ts`): an id keeps its chunk until it leaves, new ids fill free room first, order means nothing, the
 * count stays near `ceil(n / 50)`; the chunks a commit showed are React state of this page's host (an abandoned render
 * leaves nothing, another host starts from none). A chunk whose ids change is a new object, and its old one is kept
 * until the new one has settled (make-before-break): its ids keep their names meanwhile, from a live hold. A caller may
 * pass a new array each render; the same ids, one by one, change nothing. The same answer while it shows the same (each
 * id's row object, `loading`), a release included.
 */
export function useTargetNames(asked: {
	readonly workspaces?: readonly WorkspaceId[];
	readonly things?: readonly ThingId[];
	readonly at?: WorkspaceId;
}): TargetNamesAnswer {
	const host = useHost();
	const workspaceIds = asked.workspaces ?? NO_IDS;
	const thingIds = asked.things ?? NO_IDS;
	const at = asked.at ?? NO_PLACE;
	const thingsSide = useMemo(() => thingsAt(at), [at]);
	// The chunks this page committed are state; each render derives the chunks of the ids asked now from them (a pure
	// step, `nextChunks`), and a commit stores what it showed. A render React abandons stores nothing, so no hold is
	// ever taken for its ids. Another host starts from none: its params are never another host's.
	const [committed, commit] = useState<Sides | undefined>(undefined);
	const sides = sidesFor(host, workspaceIds, thingIds, committed);
	useEffect(() => {
		if (sides !== committed) commit(sides);
	}, [sides, committed]);
	const workspaceHolds = useChunkHolds(sides.workspaces, WORKSPACES);
	const thingHolds = useChunkHolds(sides.things, thingsSide);
	// Once a replacement has settled, the object it replaced goes: its key leaves the holds, and `useHeldEach` gives
	// back only that one.
	useEffect(() => {
		commit((now) => {
			if (now === undefined || now.host !== host) return now;
			const workspaces = releasedChunks(now.workspaces, (text) => stateOf(workspaceHolds.get(text)));
			const things = releasedChunks(now.things, (text) => stateOf(thingHolds.get(text)));
			return workspaces === now.workspaces && things === now.things ? now : { host, workspaces, things };
		});
	}, [host, workspaceHolds, thingHolds]);
	const shownNow = useMemo(() => {
		const shownWorkspaces = shown(sides.workspaces, workspaceHolds, (data) => data.workspaces.rows, rowWorkspace);
		const shownThings = shown(sides.things, thingHolds, (data) => data.things.rows, rowThing);
		return {
			loading: shownWorkspaces.loading || shownThings.loading,
			workspaces: shownWorkspaces.rows,
			things: shownThings.rows,
		};
	}, [sides.workspaces, sides.things, workspaceHolds, thingHolds]);
	return useSameAnswer(shownNow);
}

/** One `useTargetNames` call's chunks, per side, for the host they were made on. */
type Sides = { readonly host: PageHost; readonly workspaces: Chunks; readonly things: Chunks };

/** The page's host, as `useHost` answers it. */
type PageHost = ReturnType<typeof useHost>;

/**
 * The chunks for `host` and the ids asked: `previous` while nothing changed; from none on another host (or at the
 * start); else each side's next.
 */
function sidesFor(
	host: PageHost,
	workspaceIds: readonly WorkspaceId[],
	thingIds: readonly ThingId[],
	previous: Sides | undefined,
): Sides {
	const from = previous?.host === host ? previous : undefined;
	const workspaces = nextChunks(from?.workspaces ?? NO_CHUNKS, workspaceIds);
	const things = nextChunks(from?.things ?? NO_CHUNKS, thingIds);
	if (from !== undefined && workspaces === from.workspaces && things === from.things) return from;
	return { host, workspaces, things };
}

/**
 * `answer`, or the answer given last while it shows the same (each map's ids with the same row objects, the same
 * `loading`): a handover's release changes the holds, not what is shown, and makes no new answer. Kept as state that
 * follows a value (React's "storing information from previous renders"): stored during render only when what it shows
 * changed, so no render stores the same twice. It compares the maps only while the holds' answer differs from the one
 * kept (each id once).
 */
function useSameAnswer(answer: TargetNamesAnswer): TargetNamesAnswer {
	const [kept, keep] = useState(answer);
	if (answer === kept || sameAnswer(kept, answer)) return kept;
	keep(answer);
	return answer;
}

/** Whether two answers show the same: `loading`, and each map's ids with the same row objects. */
function sameAnswer(a: TargetNamesAnswer, b: TargetNamesAnswer): boolean {
	return a.loading === b.loading && sameRows(a.workspaces, b.workspaces) && sameRows(a.things, b.things);
}

/** Whether two maps hold the same ids with the same row objects. */
function sameRows<K, R>(a: ReadonlyMap<K, R>, b: ReadonlyMap<K, R>): boolean {
	if (a.size !== b.size) return false;
	for (const [key, row] of a) if (b.get(key) !== row) return false;
	return true;
}

/** What one side of `TargetNames` reads: its workspaces' names, or its things'. */
type SideRead = readonly ["workspaces"] | readonly ["things"];

/** A side of `TargetNames`: how its chunks' params are made, and what its holds read (`S`). */
type Side<S extends SideRead> = {
	readonly params: (text: string) => ParamsOf<typeof TargetNames>;
	readonly read: S;
};

/** No `at` (`TargetNames`' `""`). */
const NO_PLACE = "" as WorkspaceId;

const WORKSPACES: Side<readonly ["workspaces"]> = {
	params: (text) => ({ workspaces: text, things: "", at: NO_PLACE }),
	read: ["workspaces"],
};

/** The things side asked with `at` (`NO_PLACE`: none). */
function thingsAt(at: WorkspaceId): Side<readonly ["things"]> {
	return { params: (text) => ({ workspaces: "", things: text, at }), read: ["things"] };
}

/** A `TargetNames` chunk's hold of side `S`, as `useTargetNames` reads it. */
type NamesHold<S extends SideRead> = Hold<typeof TargetNames, S>;

/** What a ready chunk's hold of side `S` has. */
type NamesData<S extends SideRead> = Extract<NamesHold<S>, { readonly kind: "ready" }>["held"]["data"];

/** No ids asked. */
const NO_IDS: readonly never[] = [];

/** The holds of one side's chunks, current and retiring, by their text. */
function useChunkHolds<S extends SideRead>(chunks: Chunks, side: Side<S>): ReadonlyMap<string, NamesHold<S>> {
	const { current, retiringTexts } = chunks;
	const texts = useMemo(() => [...current, ...retiringTexts], [current, retiringTexts]);
	const params = useMemo(() => texts.map(side.params), [texts, side]);
	const holds: readonly NamesHold<S>[] = useHeldEach(TargetNames, params, side.read);
	return useMemo(() => new Map(texts.map((text, at) => [text, holds[at]!])), [texts, holds]);
}

/** Where a chunk's hold stands, as the chunks read it (none yet: loading). */
function stateOf<S extends SideRead>(hold: NamesHold<S> | undefined): ChunkState {
	if (hold === undefined || hold.kind === "loading") return "loading";
	return hold.kind === "ready" ? "ready" : "settled";
}

/** A workspace row's id. */
const rowWorkspace = (row: TargetWorkspace): WorkspaceId => row.workspace;

/** A thing row's id. */
const rowThing = (row: TargetThing): ThingId => row.thing;

/**
 * One side's rows by id, and whether one of its chunks still loads: each id's row from its chunk's object once that
 * answered (none: not the caller's to see), else from a retiring object that held it and is ready (make-before-break).
 */
function shown<K extends string, R, S extends SideRead>(
	chunks: Chunks,
	byText: ReadonlyMap<string, NamesHold<S>>,
	rowsOf: (data: NamesData<S>) => readonly R[],
	idOf: (row: R) => K,
): { readonly loading: boolean; readonly rows: ReadonlyMap<K, R> } {
	const rows = new Map<K, R>();
	const settled = (text: string) => stateOf(byText.get(text)) !== "loading";
	for (const text of chunks.retiringTexts) {
		const hold = byText.get(text);
		if (hold?.kind !== "ready") continue;
		for (const row of rowsOf(hold.held.data)) {
			const at = chunks.of.get(idOf(row));
			if (at !== undefined && !settled(at.text)) rows.set(idOf(row), row);
		}
	}
	let loading = false;
	for (const text of chunks.current) {
		const hold = byText.get(text);
		if (hold === undefined || hold.kind === "loading") loading = true;
		if (hold?.kind !== "ready") continue;
		for (const row of rowsOf(hold.held.data)) rows.set(idOf(row), row);
	}
	return { loading, rows };
}

/** A paged list's screen: the caller's `screen`, else the history entry's (`useScreenId`, asked either way: a hook). */
export function useView({ screen }: ListScreen): string {
	const entry = useScreenId();
	return screen ?? entry;
}

/** Every list object's hold reads its rows: the first answer carries them (one round trip, not hold then follow). */
const LIST = ["list"] as const;

/** What `useLocate` reads. */
const LOCATED = ["located"] as const;

/** The whole list objects of `lists.ts`: each has a `list` member of all its rows, given by no tick. */
type WholeContract =
	| typeof ThingsList
	| typeof ManagedThingsList
	| typeof ShareList
	| typeof InviteLinks
	| typeof AllInviteLinks
	| typeof AllGroups
	| typeof AllPeople
	| typeof PickerList
	| typeof RolePlaces;

/** `Type(params)` held as a whole list of `R`, its own row (see `WholeHold`). */
function useWhole<R, C extends WholeContract = WholeContract>(Type: C, params: ParamsOf<C>): WholeHold<R> {
	// Every whole list object has its `list` (`lists.ts`), which TypeScript can't see of the union's generic member.
	const hold = useHeld(Type, params, LIST as unknown as Read<C>);
	if (hold.kind !== "ready") return hold;
	// Each caller names `Type`'s own row as `R` (`lists.ts`); the union of the list objects can't carry which. Through
	// `unknown`: a generic `C`'s `Read<C>` maps to no member TypeScript knows (`ReadData` distributes over it).
	const data = hold.held.data as unknown as { readonly list: { readonly rows: readonly unknown[] } };
	return wholeOf(data.list) as WholeHold<R>;
}

/** A list object's read set, as code over any list object takes it. */
type ReadList = typeof LIST;

/** A whole list's value ready: one answer per value the list tells, shared by every reader. */
const wholeOf = answerCache(
	(list: { readonly rows: readonly unknown[] }): WholeHold<unknown> => ({
		kind: "ready",
		rows: list.rows,
	}),
);

/** A refused call (a `more`, an agents page) as a list answers it, in the reader's words: one answer per refusal and language. */
const failedOf = answerCache(
	(refusal: { readonly error: unknown }, errorText: (error: unknown) => string): NotReady => ({
		kind: "failed",
		error: errorText(refusal.error),
	}),
);

/** A paged list's value as its hold's `list` member tells it. */
type PagedValue = { readonly rows: readonly unknown[]; readonly moreAfter: boolean };

/**
 * A paged list object's hold as a `PagedHold` of its own row `R`. A window told with no row while more follow asks its
 * next page itself, once per such value, and answers `loading` meanwhile, so no empty state is drawn before the rows
 * come: a window's end is a position, and rows sorted past it leave the window (Chord's window, as designed), as every
 * row of a list ordered by place does when a container above them is renamed or moved. A refused `more` answers
 * `failed` until the list tells its next value.
 */
function usePagedHold<R>(
	hold: Hold<typeof ArchivedList, ReadList> | Hold<typeof SelectionList, ReadList>,
): PagedHold<R> {
	const held = hold.kind === "ready" ? hold.held : undefined;
	// Both paged list objects have a plain `more` and their `list` (`lists.ts`).
	const more = held?.plain.more as ((context: Context) => Promise<null>) | undefined;
	const list = held?.data.list as PagedValue | undefined;
	const empty = list !== undefined && list.rows.length === 0 && list.moreAfter;
	const [refused, setRefused] = useState<{ readonly list: PagedValue; readonly error: unknown } | undefined>();
	const errorText = useErrorText();
	useEffect(() => {
		if (more === undefined || list === undefined || !empty) return;
		// Never cancelled: a page asked is the list's next whatever the page does meanwhile; its value is told.
		more(BACKGROUND_CONTEXT).catch((error: unknown) => setRefused({ list, error }));
	}, [more, list, empty]);
	if (hold.kind !== "ready") return hold;
	if (more === undefined || list === undefined) return LOADING;
	if (refused?.list === list) return failedOf(refused, errorText);
	if (empty) return LOADING;
	// Each caller names `Type`'s own row as `R` (`lists.ts`); the union of the list objects can't carry which.
	return pagedOf(list, more) as PagedHold<R>;
}

/** A paged list's value ready with its reference's `more`: one answer per value, shared by every reader. */
const pagedOf = answerCache(
	(list: PagedValue, more: (context: Context) => Promise<null>): PagedHold<unknown> => ({
		kind: "ready",
		rows: list.rows,
		moreAfter: list.moreAfter,
		more,
	}),
);

/**
 * The agents' pages read so far for one query, by the picker reference whose `agents` read them: their rows (each key
 * once) and where the next page reads on; or the refusal of that query's first page.
 */
type AgentPages =
	| {
			readonly kind: "pages";
			readonly agents: AgentsOf;
			readonly query: string;
			readonly rows: readonly PickerRow[];
			readonly next: AgentsAfter | null;
	  }
	/** The query's first page refused: the picker answers `failed` until a query's first page is in. */
	| { readonly kind: "refused"; readonly agents: AgentsOf; readonly query: string; readonly error: unknown };

/** The picker's `agents`, as a hold's `plain` has it. */
type AgentsOf = Reference<typeof AgentsPicker>["agents"];

/**
 * The agents the picker offers for `query`, a page at a time through the held object's `agents`: its first page at
 * each query and each time the page's connection is up again (`PageConnection`: a reconnect), the next at `more`, rows
 * appended with a repeated key dropped (a session moved across the cursor between pages). The rows of the last query
 * stay shown until the new query's first page is in; those of another picker (another workspace) never show.
 */
function useAgentPages(hold: Hold<typeof AgentsPicker>, query: string): PagedHold<PickerRow> {
	const agents = hold.kind === "ready" ? hold.held.plain.agents : undefined;
	const connected = useRegistry(PageConnection) === "connected";
	const [pages, setPages] = useState<AgentPages | undefined>(undefined);
	useEffect(() => {
		if (agents === undefined || !connected) return;
		const abort = new AbortController();
		agents({ query }, withAbortSignal(abort.signal, BACKGROUND_CONTEXT)).then(
			(page) => {
				if (!abort.signal.aborted) setPages({ kind: "pages", agents, query, rows: page.rows, next: page.next });
			},
			(error: unknown) => {
				if (!abort.signal.aborted) setPages({ kind: "refused", agents, query, error });
			},
		);
		return () => abort.abort();
	}, [agents, connected, query]);
	const errorText = useErrorText();
	// The ready answer by its pages alone: a change of language makes a refusal's words anew, never the rows' answer.
	const ready = useMemo((): PagedHold<PickerRow> | undefined => {
		if (agents === undefined || pages?.agents !== agents || pages.kind === "refused") return undefined;
		return {
			kind: "ready",
			rows: pages.rows,
			moreAfter: pages.next !== null,
			more: async (ctx) => {
				if (pages.next === null) return null;
				const page = await agents({ query: pages.query, after: pages.next }, ctx);
				setPages((now) =>
					now === pages ? { ...pages, rows: appended(pages.rows, page.rows), next: page.next } : now,
				);
				return null;
			},
		};
	}, [agents, pages]);
	if (hold.kind !== "ready") return hold;
	if (pages?.kind === "refused" && pages.agents === agents) return failedOf(pages, errorText);
	return ready ?? LOADING;
}

/** `rows` with `more` after them, a key already shown dropped. */
function appended(rows: readonly PickerRow[], more: readonly PickerRow[]): PickerRow[] {
	const shown = new Set(rows.map(({ partyKey }) => partyKey));
	return [...rows, ...more.filter(({ partyKey }) => !shown.has(partyKey))];
}
