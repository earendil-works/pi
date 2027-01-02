// The page's address (target §21, "The address"): the base owns the front; everything after a `-` segment is the piece
// of the app or view drawing the main area. A view or an app never writes the address: its host hands it a `ViewRoute`
// over its piece. History steps go through the page's one history owner. Browser only, but `routeOf` and the formatters
// are pure.
//
// The address has two parts: the page (its path and query) and the modal route drawn over it
// (`?modal=<id>[/<segment>…]`, always last). What decides the page reads the page's part only (`useAddress`,
// `useRoute`), so a step that opens, closes or changes the modal route renders nothing of the page and restarts none of
// its effects; the modal route's host reads its own part (`useModalRouteAddress`). A modal route is one history entry:
// opening it is a step, any change of its piece is made in place (`navigate` decides so from the address: the same page
// under the same modal route), and Close goes back. A correction of the page (`redirect`) keeps the modal route; a step
// to another page (`navigate`) drops it, unless the address it goes to names one; a host's replace (`replaceAddress`)
// writes both parts as given.

import { useMemo, useSyncExternalStore } from "react";
import { sameTarget } from "../../../things/target-key.ts";
import { BACKGROUND_CONTEXT, reportError, VIEW_ID_PATTERN } from "../index.ts";
import { pageAddress } from "../shared/app-prefix.ts";
import type { GroupId, ModalRouteId, PersonId, ThingId, ViewId, WorkspaceId } from "../shared/ids.ts";
import { isTextField } from "./key-dispatch.ts";
import { type HistoryWindow, historyOf } from "./page-history.ts";
import { sheetsOf } from "./sheet.ts";

/**
 * What is displayed: a workspace, or a thing, a person or a group as seen from a workspace (a thing's ticks are per
 * place, so a thing is always named with one). Ids only: the address carries the workspace's path beside it.
 */
export type Target =
	| { readonly kind: "workspace"; readonly workspace: WorkspaceId }
	| { readonly kind: "thing"; readonly workspace: WorkspaceId; readonly thing: ThingId }
	| { readonly kind: "person"; readonly workspace: WorkspaceId; readonly person: PersonId }
	| { readonly kind: "group"; readonly workspace: WorkspaceId; readonly group: GroupId };

/**
 * How a target shows: its Settings face (`/settings`: the base's, where no app draws it), or what the address names to
 * draw the main area: an app (`?app=`: the one the path's Opens with gives, a move from an app, or the switcher's view
 * of this place in another app), a view (`?view=`: no app), or nothing yet (the page host resolves it, in place).
 */
export type Face =
	| {
			readonly kind: "settings";
			/**
			 * The app a link to it was made in that draws no Settings face of its own (`?from=`, kept from the arrival):
			 * its way up goes back to that app instead.
			 */
			readonly from?: ViewId;
	  }
	| { readonly kind: "app"; readonly app: ViewId }
	| { readonly kind: "view"; readonly view: ViewId }
	| { readonly kind: "none" };

/** How the address names an app: `?app=` (see `Face`). */
export type AppChoice = Extract<Face, { readonly kind: "app" }>;

/**
 * Where the page is: home (`/`, the app `?app=` names, `undefined` while it names none, and the app's piece), a target
 * at its path (every workspace id from Pi down to `target.workspace`, the last) in a face with its piece, a target by
 * its ids alone (`at`: an arrival address, resolved on arrival, in a face, with `from`, the app the link was made in,
 * and its piece), or an address that is none of these (two choices among `?app=`, `?view=` and `?from=`, a Settings
 * face of a person or a group, which have none, and an arrival address no link writes). `stray`: the Settings face
 * carries a choice anyway (`?app=` or `?view=`), which the page host replaces away. The modal route is no part of it.
 */
export type Route =
	| { readonly kind: "home"; readonly app: AppChoice | undefined; readonly piece: readonly string[] }
	| {
			readonly kind: "target";
			readonly path: readonly WorkspaceId[];
			readonly target: Target;
			readonly face: Face;
			readonly piece: readonly string[];
			readonly stray: boolean;
	  }
	| {
			readonly kind: "at";
			readonly target: Target;
			readonly face: Face;
			/** The app the link was made in (`?from=`): only with no face or the Settings face, and no piece. */
			readonly from: ViewId | undefined;
			readonly piece: readonly string[];
	  }
	| { readonly kind: "unknown" };

/** A route of kind `kind`. */
export type RouteOf<K extends Route["kind"]> = Extract<Route, { readonly kind: K }>;

/**
 * What the address names over its page (target §21, "Modal routes"): no modal route, the modal route registered as
 * `modalRoute` with its piece, or a value naming none readably (a malformed escape, an id of other characters: the host
 * says "Not available", as for an id no plugin registers).
 */
export type ModalRouteAddress =
	| { readonly kind: "none" }
	| { readonly kind: "modal-route"; readonly modalRoute: ModalRouteId; readonly piece: readonly string[] }
	| { readonly kind: "malformed" };

/**
 * What a view or an app gets from its host: its own segments parsed (`value`), what follows them (`inner`: the piece of
 * a view it hosts), and the two ways to change them: a history entry, or in place. `inner` left out is `[]`. A control
 * calling `go` inside a pane is a button or a link, so a press on it focuses no pane first (target §21, "The pane
 * grid").
 */
export type ViewRoute<R> = {
	readonly value: R;
	readonly inner: readonly string[];
	// Function properties, not methods: checked contravariantly, so a component sending `undefined` takes no route of a
	// shape that can't format it.
	readonly go: (value: R, inner?: readonly string[]) => void;
	readonly replace: (value: R, inner?: readonly string[]) => void;
};

/**
 * The shape of a view's or an app's piece: `parse` reads its own segments from the front (`[]` is the start;
 * `undefined`: malformed, a trust boundary: anything may be typed into an address) and leaves the rest as `inner`;
 * `format` writes them, none `""`, `.` or `..` (no address carries those back: the formatters throw for one).
 */
export type RouteShape<R> = {
	parse(segments: readonly string[]): { readonly value: R; readonly inner: readonly string[] } | undefined;
	// A function property (not a method): checked contravariantly, so a shape that formats `string` is no shape of
	// `string | undefined` (an app or a view whose component may send `undefined` needs a shape that formats it).
	readonly format: (value: R) => readonly string[];
};

/**
 * Any piece's shape, its value's type erased: what the base's registries keep of a view's or an app's `route` (a
 * value its `parse` answers goes back only to the same shape's `format`). Not exported from `/v1/web`.
 */
export type AnyRouteShape = {
	parse(segments: readonly string[]): { readonly value: unknown; readonly inner: readonly string[] } | undefined;
	readonly format: (value: never) => readonly string[];
};

/**
 * The route over a piece whose shape the base keeps erased (`AnyRouteShape`): its value of no type the host knows, and
 * no value it can send, since the shape may format none but its own. The host hands it to the registration's own
 * component, the one place that knows its type (a cast there, at the pairing). Not exported from `/v1/web`.
 */
export type ErasedRoute = {
	readonly value: unknown;
	readonly inner: readonly string[];
	readonly go: (value: never, inner?: readonly string[]) => void;
	readonly replace: (value: never, inner?: readonly string[]) => void;
};

/** How a hosted part records a change of its piece: a history entry (`push`), or in place (`replace`). */
export type OnPiece = (piece: readonly string[], how: "push" | "replace") => void;

/** A view's or an app's id's characters (in `?view=`, `?app=`, a tab's `~v.<view>`): `/v1`'s `VIEW_ID_PATTERN`. */
export const VIEW_ID = new RegExp(VIEW_ID_PATTERN);

/** The segment after which the piece of what draws the main area starts. */
export const PIECE = "-";

/** The segments the base reads after a path's ids; no id is one of them. */
export const RESERVED_SEGMENTS: ReadonlySet<string> = new Set(["t", "p", "g", "settings", PIECE]);

/**
 * Where the page is, following the browser's history: the same object while the page's part of the address stays. What a
 * component asks instead of `location.pathname`; outside one, `currentAddress`.
 */
export function useRoute(): Route {
	const at = useAddress();
	return useMemo(() => routeOf(at), [at]);
}

/**
 * The page's part of the address (its path and query, the modal route left out), following the browser's history: what
 * `useRoute` reads. A step that changes only the modal route changes nothing it answers.
 */
export function useAddress(): string {
	return useSyncExternalStore(subscribe, currentPage);
}

/**
 * The address the page is at: its path and query, the modal route among them, without the installed app's prefix. What
 * code outside React asks instead of `location` (the page's one reader of it), and what `navigate` takes back; a
 * component's is `useRoute`.
 */
export function currentAddress(): string {
	return pageAddress(location.pathname + location.search);
}

/** The page's part of the address the page is at. */
function currentPage(): string {
	return addressParts(currentAddress()).page;
}

/** The modal route the address names, following the browser's history: the same object while its part stays. */
export function useModalRouteAddress(): ModalRouteAddress {
	const raw = useSyncExternalStore(subscribe, currentModalRoute);
	return useMemo(() => modalRouteOfValue(raw), [raw]);
}

/** The modal route `at` (a path and its query) names (see `ModalRouteAddress`). */
export function modalRouteOf(at: string): ModalRouteAddress {
	return modalRouteOfValue(addressParts(at).modalRoute);
}

/** The modal route's part of the address the page is at, as written (`undefined`: none). */
function currentModalRoute(): string | undefined {
	return addressParts(currentAddress()).modalRoute;
}

/**
 * The page's part of `at` (a path and its query): `at` without its modal route. What the page draws is decided by it
 * alone, so two addresses with one page part draw one page.
 */
export function pageOf(at: string): string {
	return addressParts(at).page;
}

/** `at` (a path and its query) as a route; its modal route is no part of it. */
export function routeOf(at: string): Route {
	const url = new URL(pageAddress(at), "http://page");
	const segments = segmentsOf(url.pathname);
	if (segments === undefined) return UNKNOWN;
	// Whether the address names a choice is read off the query as it is; only the id is minted from a valid value.
	const asked = { app: url.searchParams.get("app"), view: url.searchParams.get("view") };
	if (asked.app !== null && asked.view !== null) return UNKNOWN;
	const appId = choiceOf(asked.app);
	const app: AppChoice | undefined = appId === undefined ? undefined : { kind: "app", app: appId };
	const view = choiceOf(asked.view);
	const [first, ...after] = segments;
	if (first === undefined) return { kind: "home", app, piece: [] };
	if (first === PIECE) return { kind: "home", app, piece: after };
	if (first === "at") return atRoute(after, asked, app, view, url.searchParams.get("from"));
	if (first !== "w") return UNKNOWN;
	const ids = after.findIndex((segment) => RESERVED_SEGMENTS.has(segment));
	// The address's ids are made here: a path's segments are workspaces' ids.
	const path = (ids === -1 ? after : after.slice(0, ids)) as WorkspaceId[];
	const workspace = path.at(-1);
	if (workspace === undefined) return UNKNOWN;
	const named = targetNamed(workspace, after.slice(path.length));
	if (named === undefined) return UNKNOWN;
	const { target, settings, piece } = named;
	// The app a Settings face was opened from (`?from=`): only on a face carrying no choice and no piece.
	const from =
		settings && asked.app === null && asked.view === null && piece.length === 0
			? choiceOf(url.searchParams.get("from"))
			: undefined;
	const face: Face = settings
		? from === undefined
			? SETTINGS
			: { kind: "settings", from }
		: (app ?? (view !== undefined ? { kind: "view", view } : NONE));
	return { kind: "target", path, target, face, piece, stray: settings && (asked.app !== null || asked.view !== null) };
}

/**
 * An arrival address's route from its segments after `at` (`w`, the workspace's id, the rest), its query's choice
 * (`asked`, `app`, `view`) and `?from=` (see `Route`).
 */
function atRoute(
	segments: readonly string[],
	asked: { readonly app: string | null; readonly view: string | null },
	app: AppChoice | undefined,
	view: ViewId | undefined,
	fromAsked: string | null,
): Route {
	const [w, id, ...rest] = segments;
	if (w !== "w" || id === undefined || RESERVED_SEGMENTS.has(id)) return UNKNOWN;
	// The address's id is made here: the segment after `w` is a workspace's.
	const named = targetNamed(id as WorkspaceId, rest);
	if (named === undefined) return UNKNOWN;
	const { target, settings, piece } = named;
	const choices = [asked.app, asked.view, fromAsked].filter((value) => value !== null).length;
	if (choices > 1) return UNKNOWN;
	const from = choiceOf(fromAsked);
	// Only what a link writes (`atPath`): `from` bare or with the Settings face; a Settings face with no other choice.
	if (fromAsked !== null && piece.length > 0) return UNKNOWN;
	if (settings && (asked.app !== null || asked.view !== null)) return UNKNOWN;
	const face: Face = settings ? SETTINGS : (app ?? (view !== undefined ? { kind: "view", view } : NONE));
	return { kind: "at", target, face, from, piece };
}

/**
 * The target `rest` names after its workspace `workspace` (`/t/<thing>`, `/p/<person>`, `/g/<group>`, or none),
 * whether it asks its Settings face (a workspace's or a thing's only), and the piece after `-`; `undefined` for
 * anything else.
 */
function targetNamed(
	workspace: WorkspaceId,
	rest: readonly string[],
): { readonly target: Target; readonly settings: boolean; readonly piece: readonly string[] } | undefined {
	let target: Target = { kind: "workspace", workspace };
	let after = rest;
	const [inner, id] = after;
	if (inner === "t" || inner === "p" || inner === "g") {
		if (id === undefined || RESERVED_SEGMENTS.has(id)) return undefined;
		const decoded = inner === "g" ? groupIdOf(id) : id;
		if (decoded === undefined) return undefined;
		target = innerTarget(workspace, inner, decoded);
		after = after.slice(2);
	}
	const settings = after[0] === "settings";
	if (settings && (target.kind === "person" || target.kind === "group")) return undefined;
	if (settings) after = after.slice(1);
	if (after.length > 0 && after[0] !== PIECE) return undefined;
	return { target, settings, piece: after.slice(1) };
}

/**
 * The address of `target` at `path` (every workspace id from Pi down to `target.workspace`) in `face` (its Settings
 * face, an app, a view, or nothing named) with `piece` after it.
 */
export function targetPath(
	path: readonly WorkspaceId[],
	target: Target,
	face: Face = NONE,
	piece: readonly string[] = [],
): string {
	const segments = ["w", ...path, ...targetSegments(target)];
	if (face.kind === "settings") segments.push("settings");
	if (piece.length > 0) segments.push(PIECE, ...piece);
	return withChoice(pathOf(segments), face);
}

/**
 * The arrival address `at` names (see `Route`): its target by its ids alone, in its face with its piece, made in the
 * app `from` (only with no face or the Settings face, and no piece); the page resolves it on arrival and replaces it
 * with the full address.
 */
export function atPath(at: RouteOf<"at">): string {
	const { target, face, piece, from } = at;
	const segments = ["at", "w", target.workspace, ...targetSegments(target)];
	if (face.kind === "settings") segments.push("settings");
	if (piece.length > 0) segments.push(PIECE, ...piece);
	const path = pathOf(segments);
	// A view's or an app's id holds only characters a query value carries as they are (`VIEW_ID_PATTERN`).
	return from === undefined ? withChoice(path, face) : `${path}?from=${from}`;
}

/** The address of home drawn by app `app` (none: the page host resolves it) with that app's `piece`. */
export function homePath(piece: readonly string[], app?: ViewId): string {
	const path = piece.length === 0 ? "/" : pathOf([PIECE, ...piece]);
	return withChoice(path, app === undefined ? NONE : { kind: "app", app });
}

/**
 * The address of page `page` (a path and its query, as `targetPath` or `homePath` write it) with modal route
 * `modalRoute` over it at `piece` (its segments, none `""`, `.` or `..`: it throws for one, as the formatters do).
 */
export function modalRoutePath(page: string, modalRoute: ModalRouteId, piece: readonly string[] = []): string {
	return withModalRoute(page, modalRouteValue(modalRoute, piece));
}

/**
 * Goes to `path` without reloading the page: a new history entry. A step to another page has a key of its own
 * (`useScreenId`) and drops the modal route, unless `path` names one. Over this very page, decided from the address:
 * one that opens a modal route keeps the page's key, so the page under it stays its screen (its lists kept); one naming
 * the modal route open (another piece of it: a section) changes it in place (`replaceModalRoute`), one history entry
 * per modal route; one without the modal route closes it (`closeModalRoute`). With sheets open, the new page takes the
 * entry of their stack, which closes (`sheet.ts`). The modal route is written last, whatever order `path` gives. A
 * step to the arrival address the page is at renews its entry also from under open sheets: the page may still be
 * resolving it, and a new entry decides it anew (a tap on a row whose switch seems stuck tries it again).
 */
export function navigate(path: string): void {
	const to = addressParts(path);
	const here = addressParts(currentAddress());
	// The modal route over this very page, as written (also one naming none readably, which a link without it closes too).
	const over = to.page === here.page ? here.modalRoute : undefined;
	const open = modalRouteIdOf(over);
	if (over === undefined) step(to, routeOf(to.page).kind === "at");
	else if (to.modalRoute === undefined) closeModalRoute();
	else if (open !== undefined && modalRouteIdOf(to.modalRoute) === open) modalRouteInPlace(open, to.modalRoute);
	else step(to);
}

/** Renews the screen shown, after closing any sheets over it. Only the base's plain-link listener calls this. */
export function reactivateScreen(): void {
	step(addressParts(currentAddress()), true);
}

/**
 * `navigate`'s step to address `to` (see there): a new history entry, the page's key kept where only the modal route
 * opens.
 */
function step(to: AddressParts, renewAfterSheets = false): void {
	historyOf(window).push(
		withModalRoute(to.page, to.modalRoute),
		(state) => {
			// Read when the move is made (after a traversal on its way): the entry it is made from. Only the key comes
			// along: a stack of sheets' marker never does, so a stack the step leaves closes.
			const now = addressParts(currentAddress());
			const kept = now.page === to.page && now.modalRoute !== to.modalRoute ? keyOf(state) : "";
			// A screen's key lives only in this tab's history, never stored or compared across pages: random is enough.
			return { [ENTRY]: kept || crypto.randomUUID() };
		},
		renewAfterSheets,
	);
}

/**
 * Goes to `path` in place of where the page is: going back skips the path it left; at `path` already, it writes
 * nothing. For an address resolved or corrected in place (the app or view the page resolved written in, a malformed
 * piece replaced by the start), so no Back step lands on it again. The modal route stays as the page's entry has it
 * when the move is made (one `path` names takes its place), so a correction never opens or closes one. The entry keeps
 * its key and the rest of its state (an open sheet's marker): it is the same screen (`useScreenId`), its lists kept,
 * and a sheet open on it stays its sheet.
 */
export function redirect(path: string): void {
	const to = addressParts(path);
	historyOf(window).replace((here, state) =>
		correction(withModalRoute(to.page, to.modalRoute ?? addressParts(here).modalRoute), here, state),
	);
}

/**
 * Puts `path` in place of where the page is exactly as given, its page and its modal route (none: the modal route
 * closes in place), written also where the page is already, so its entry change always comes: a host's replace (the
 * host bridge's `navigate`), whose address is the whole of the page's. Unlike `redirect`, a correction of the page, it
 * never keeps the modal route the entry has. The entry keeps its key and the rest of its state, as `redirect`'s.
 */
export function replaceAddress(path: string): void {
	const { page, modalRoute } = addressParts(path);
	const url = withModalRoute(page, modalRoute);
	historyOf(window).replace((_here, state) => ({ url, state: keyed(state) }));
}

/**
 * Opens modal route `modalRoute` at `piece` over the page shown when the move is made: a history step that keeps the
 * page's screen (`navigate`), for code holding no link (a command). A link to it is `useModalRouteHref`'s.
 */
export function openModalRoute(modalRoute: ModalRouteId, piece: readonly string[] = []): void {
	navigate(modalRoutePath(pageOf(currentAddress()), modalRoute, piece));
}

/**
 * Changes the piece of modal route `modalRoute` in place, over the page's part as the entry has it when the move is
 * made: a modal route's own `replace` (its section, a malformed piece's start), one history entry per modal route. Only
 * while that entry still names that modal route: one closed meanwhile (or another opened) gets no write, so a late
 * correction never brings it back.
 */
export function replaceModalRoute(modalRoute: ModalRouteId, piece: readonly string[]): void {
	modalRouteInPlace(modalRoute, modalRouteValue(modalRoute, piece));
}

/**
 * Closes the modal route the address names: the sheets open over it close first, then back to the entry below where it
 * is this very page without the modal route (a traversal, so Forward opens it again), else in place, the entry keeping
 * its key (`useScreenId`), so the page under it stays its screen. Through the page's history owner, decided when the
 * move is made: a cold link's page, or one reloaded since the modal route opened, closes in place, never leaving the
 * site nor loading the page anew; where no modal route is open by then, nothing moves.
 */
export function closeModalRoute(): void {
	historyOf(window).backTo((here, state) => {
		const { page, modalRoute } = addressParts(here);
		return modalRoute === undefined
			? undefined
			: { url: page, state: { [ENTRY]: keyOf(state) || crypto.randomUUID() } };
	});
}

/**
 * Writes modal route value `value` (as written: `modalRoute`'s id, then its piece) in place over the page's part as the
 * entry has it when the move is made, only while that entry names modal route `modalRoute` (see `replaceModalRoute`).
 */
function modalRouteInPlace(modalRoute: ModalRouteId, value: string): void {
	historyOf(window).replace((here, state) => {
		const { page, modalRoute: open } = addressParts(here);
		return modalRouteIdOf(open) === modalRoute ? correction(withModalRoute(page, value), here, state) : undefined;
	});
}

/**
 * A correction in place of the entry at `here` (its path and query, its state `state`): to `url`, the entry's key and
 * the rest of its state kept; where the entry already is, with its key, nothing is written: an effect that corrects the
 * address may run again before the page renders the corrected one (StrictMode's replayed mount, a dependency changed
 * meanwhile).
 */
function correction(
	url: string,
	here: string,
	state: unknown,
): { readonly url: string; readonly state: object } | undefined {
	return url === here && keyOf(state) !== "" ? undefined : { url, state: keyed(state) };
}

/**
 * Starts the page's history, once, from the page's entry before it renders (no plugin calls it). The entry and
 * `/v1/web` import this one module, so the page has one history owner and one sheets' coordinator (a release compiles
 * the entry with the API, so both import the same compiled file). The coordinator starts first, so a page loaded on a
 * stack of sheets' entry asks its way back to the entry under it; then the entry the document loaded on, or the one the
 * way back reaches, gets a key of its own (`useScreenId`) where it has none, in place, keeping what its state holds: a
 * reload or Back to it keeps the key, and two documents (two browser tabs, a link opened cold) are two screens. The
 * keying waits behind the way back and reads that entry when it is made, so an entry with its key gets no write.
 */
export function startPageHistory(): void {
	startHistoryOf(window);
}

/**
 * `startPageHistory`'s work on `window` (its tests give it a recorded one); an address typed with its modal route
 * before the page's own query is written with the modal route last, in the same write.
 */
export function startHistoryOf(window: HistoryWindow): void {
	sheetsOf(window);
	historyOf(window).replace((here, state) => {
		const { page, modalRoute } = addressParts(here);
		const url = withModalRoute(page, modalRoute);
		return keyOf(state) === "" || url !== here ? { url, state: keyed(state) } : undefined;
	});
}

/**
 * The id of the screen a component is on, for a list's `view` (target §14: each screen keeps its own list ends): the
 * history entry's key. Back to an entry gives its lists the id they had there, so `useHeld` holds them again within its
 * linger with no fetch, and two entries of one address are two screens with their own ends. Components of one screen
 * asking for the same list with the same filters share it (one object, one window: a page more shows in both). The open
 * sheets' entry keeps its screen's key (`useSheet`), so a sheet opening changes no list. Every entry has a key:
 * `navigate` gives a step to another page a new one and keeps the page's where only the modal route opens, changes or
 * closes; `redirect`, `replaceAddress` and `closeModalRoute` keep the entry's; the page's entry gives the one the
 * document loaded on its own (`startPageHistory`), so two documents of one person are two screens.
 */
export function useScreenId(): string {
	return useSyncExternalStore(subscribe, currentEntry);
}

const pressedSinceArrival = new WeakSet<Window>();

/**
 * Whether a view arriving late may take the focus, asked at the handoff itself. A pointer or key down reaching
 * a control gives the focus to the person. Not typing into empty space before the field arrived, but Tab from
 * there to a control counts. A click or key up finishing the press that navigated doesn't count, nor does the
 * page moving the focus to a row. A selection, a focused field or a focused frame always stays the reader's.
 */
export function mayTakeFocus(): boolean {
	if (pressedSinceArrival.has(window) || getSelection()?.isCollapsed === false) return false;
	// The terminal focuses its field from a click on plain text, the editor is inside a shadow root, and a
	// widget's presses never reach the page. None needs a press on a control the page saw.
	for (let focused = document.activeElement; focused !== null; focused = focused.shadowRoot?.activeElement ?? null) {
		if (focused.tagName === "IFRAME" || isTextField(focused)) return false;
	}
	return true;
}

/** At a plugin apply's end the page mounts anew: no control the person pressed survives the remount. */
export function resetFocusOnRemount(): void {
	pressedSinceArrival.delete(window);
}

/** A press inside a control counts too. The page and pane bodies take focus for scrolling, not as controls. */
const CONTROLS = [
	"a[href]",
	"button",
	"input",
	"select",
	"textarea",
	"summary",
	'[contenteditable]:not([contenteditable="false"])',
	'[tabindex]:not([tabindex="-1"])',
	'[role="menu"]',
	'[role="menuitem"]',
	'[role="button"]',
].join(", ");

/** For the page facet: follow the presses since the last move to a new screen or another target in place. */
export function followFocus(): () => void {
	const page = window;
	const pressed = (event: Event) => {
		if (pressedSinceArrival.has(page)) return;
		// The DOM can send either event to the document itself. Tab moves focus even from an empty page.
		if (
			(event instanceof KeyboardEvent && event.key === "Tab") ||
			(event.target instanceof Element && event.target.closest(CONTROLS) !== null)
		)
			pressedSinceArrival.add(page);
	};
	page.addEventListener("pointerdown", pressed, true);
	page.addEventListener("keydown", pressed, true);
	let screen = currentEntry();
	let target = currentTarget();
	const stop = subscribe(() => {
		const next = currentEntry();
		const to = currentTarget();
		// Archive replaces the session with its parent, keeping the screen id. Resolving a link to the same
		// target, a sheet opening or a modal route closing is not a new arrival.
		if (next !== screen || (target && to ? !sameTarget(target, to) : target !== to)) pressedSinceArrival.delete(page);
		screen = next;
		target = to;
	});
	return () => {
		stop();
		page.removeEventListener("pointerdown", pressed, true);
		page.removeEventListener("keydown", pressed, true);
		pressedSinceArrival.delete(page);
	};
}

/** The target before or after resolving an arrival address; none at home. */
function currentTarget(): Target | undefined {
	const route = routeOf(currentPage());
	return route.kind === "target" || route.kind === "at" ? route.target : undefined;
}

const UNKNOWN = { kind: "unknown" } as const;

const MALFORMED = { kind: "malformed" } as const;

const SETTINGS = { kind: "settings" } as const;

const NONE = { kind: "none" } as const;

/** The query field naming the modal route. */
const MODAL = "modal";

/**
 * An address's two parts: the page's (its path and query without the modal route's field, the other fields as written,
 * in order) and the modal route's value as written, still escaped (`undefined`: none).
 */
type AddressParts = { readonly page: string; readonly modalRoute: string | undefined };

/**
 * `address` (a path and its query) as its two parts (of two modal routes' fields, the first). Split before anything is
 * decoded: a decoded value would read an escaped `/` (`%2F`) as a segment's end.
 */
function addressParts(address: string): AddressParts {
	// What a plugin read off `location` in the installed app's window has its prefix.
	const at = pageAddress(address);
	const start = at.indexOf("?");
	if (start === -1) return { page: at, modalRoute: undefined };
	let modalRoute: string | undefined;
	const kept: string[] = [];
	for (const field of at.slice(start + 1).split("&")) {
		const equals = field.indexOf("=");
		const name = equals === -1 ? field : field.slice(0, equals);
		if (name !== MODAL) kept.push(field);
		else modalRoute ??= equals === -1 ? "" : field.slice(equals + 1);
	}
	const path = at.slice(0, start);
	return { page: kept.length === 0 ? path : `${path}?${kept.join("&")}`, modalRoute };
}

/**
 * The address of page `page` (its path and query) with the modal route's value `modalRoute` (as written) last; none:
 * `page`.
 */
function withModalRoute(page: string, modalRoute: string | undefined): string {
	if (modalRoute === undefined) return page;
	return `${page}${page.includes("?") ? "&" : "?"}${MODAL}=${modalRoute}`;
}

/**
 * Modal route `modalRoute` at `piece` as the address writes it: its id, then its piece's segments (see `segmentsText`).
 */
function modalRouteValue(modalRoute: ModalRouteId, piece: readonly string[]): string {
	return segmentsText([modalRoute, ...piece]).join("/");
}

/**
 * The modal route a value as written names readably (`undefined`: none, or a value naming none: see
 * `ModalRouteAddress`).
 */
function modalRouteIdOf(value: string | undefined): ModalRouteId | undefined {
	const route = modalRouteOfValue(value);
	return route.kind === "modal-route" ? route.modalRoute : undefined;
}

/**
 * The modal route a value as written names (see `ModalRouteAddress`): its segments split as written, then each decoded,
 * its empty ones dropped as a path's are; the first its id. A trust boundary: anything may be typed into an address.
 */
function modalRouteOfValue(raw: string | undefined): ModalRouteAddress {
	if (raw === undefined) return NONE;
	const segments = decodedSegments(raw.split("/"));
	const [id, ...piece] = segments ?? [];
	// The address's modal route id is made here, of a view id's characters (`VIEW_ID`).
	const modalRoute = id !== undefined && VIEW_ID.test(id) ? (id as ModalRouteId) : undefined;
	return modalRoute === undefined ? MALFORMED : { kind: "modal-route", modalRoute, piece };
}

/** A path's segments, decoded (`undefined`: a malformed escape, a trust boundary: anything may be typed). */
function segmentsOf(pathname: string): string[] | undefined {
	return decodedSegments(pathname.split("/"));
}

/** `written`'s segments decoded, the empty ones dropped (`undefined`: a malformed escape, typed into an address). */
function decodedSegments(written: readonly string[]): string[] | undefined {
	try {
		return written.filter((segment) => segment !== "").map(decodeURIComponent);
	} catch {
		return undefined;
	}
}

/**
 * A query's `?app=` or `?view=` value as an id, made here: `undefined` when absent or no id's characters
 * (`VIEW_ID`), so a malformed one names nothing, as a missing app or view does, and the formatter, which writes ids as
 * they are, writes the address back unchanged.
 */
function choiceOf(value: string | null): ViewId | undefined {
	return value !== null && VIEW_ID.test(value) ? (value as ViewId) : undefined;
}

/** The target `<path>/<inner>/<id>` names, `workspace` the path's last. */
function innerTarget(workspace: WorkspaceId, inner: "t" | "p" | "g", id: string): Target {
	switch (inner) {
		// The address's ids are made here, each by the segment naming it.
		case "t":
			return { kind: "thing", workspace, thing: id as ThingId };
		case "p":
			return { kind: "person", workspace, person: id as PersonId };
		case "g":
			return { kind: "group", workspace, group: id as GroupId };
	}
}

/** The segments after a path that name `target` inside its workspace. */
function targetSegments(target: Target): string[] {
	switch (target.kind) {
		case "workspace":
			return [];
		case "thing":
			return ["t", target.thing];
		case "person":
			return ["p", target.person];
		case "group":
			return ["g", groupSegment(target.group)];
	}
}

/** Marks group ids that need an extra escape so the HTTP router's one decode leaves a single safe segment. */
const ESCAPED_GROUP = "~";

/** A group id's segment before the URL's own encoding. Synced ids can contain path separators. */
function groupSegment(group: GroupId): string {
	return /[/\\]/.test(group) || group.includes("\0") || group.startsWith(ESCAPED_GROUP)
		? ESCAPED_GROUP + encodeURIComponent(group)
		: group;
}

/** Reverses the extra escape after the URL's own decoding. Malformed input names no group. */
function groupIdOf(segment: string): string | undefined {
	if (!segment.startsWith(ESCAPED_GROUP)) return segment;
	try {
		const group = decodeURIComponent(segment.slice(ESCAPED_GROUP.length));
		return group === "" ? undefined : group;
	} catch {
		return undefined;
	}
}

/** `path` with the query `face` names: `?app=`, `?view=`, or none (nothing named, or the Settings face). */
function withChoice(path: string, face: Face): string {
	switch (face.kind) {
		// A view's or an app's id holds only characters a query value carries as they are (`VIEW_ID_PATTERN`).
		case "app":
			return `${path}?app=${face.app}`;
		case "view":
			return `${path}?view=${face.view}`;
		case "settings":
			return face.from === undefined ? path : `${path}?from=${face.from}`;
		case "none":
			return path;
	}
}

/**
 * `segments` as a path, each encoded but for `:`, which a segment carries as it is (a composed key, readable): no name
 * or id holds another character to keep. Throws for a segment `""`, `.` or `..`, which no address carries back (the
 * parser drops an empty one, the browser resolves the dots): a piece's `format` broke its contract (`RouteShape`).
 */
function pathOf(segments: readonly string[]): string {
	return `/${segmentsText(segments).join("/")}`;
}

/** `segments` as written in an address (see `pathOf`), the same in a path and in the modal route's value. */
function segmentsText(segments: readonly string[]): string[] {
	const bad = segments.find((segment) => segment === "" || segment === "." || segment === "..");
	if (bad !== undefined) throw new Error(`an address segment can't be "${bad}": ${segments.join("/")}`);
	return segments.map((segment) => encodeURIComponent(segment).replaceAll("%3A", ":"));
}

/** The field of `history.state` holding the entry's key. */
const ENTRY = "roamEntry";

/** The current entry's key, `""` when it has none (before `startPageHistory`, or a state other page code wrote). */
function currentEntry(): string {
	return keyOf(history.state);
}

/** The key in an entry's state `state`, `""` for none (the history's state is any page code's: a trust boundary). */
function keyOf(state: unknown): string {
	const key = typeof state === "object" && state !== null ? (state as Record<string, unknown>)[ENTRY] : undefined;
	return typeof key === "string" ? key : "";
}

/** Entry state `state` with its key kept, or a new one where it has none: what a replace writes. */
function keyed(state: unknown): object {
	const kept = typeof state === "object" && state !== null ? state : {};
	// As `navigate`'s: a key of this tab's history only.
	return { ...kept, [ENTRY]: keyOf(state) || crypto.randomUUID() };
}

/** Who reads the route (`subscribe`). */
const readers = new Set<() => void>();

/**
 * Subscribes `changed` to the route's changes: the page's current entry (a move, Back, Forward), told by the
 * Navigation API, or by `popstate` alone where the browser withholds the entry change (WebKit's Back in a cross-origin
 * frame); told twice, the second read finds the same route.
 *
 * One listener for all of them: WebKit runs the microtasks after each listener of a Back, so React drew the page once
 * for every reader, the first times with the new address in some components and the old one in the rest.
 */
function subscribe(changed: () => void): () => void {
	if (readers.size === 0) {
		navigation.addEventListener("currententrychange", tellReaders);
		window.addEventListener("popstate", tellReaders);
	}
	readers.add(changed);
	return () => {
		readers.delete(changed);
		if (readers.size > 0) return;
		navigation.removeEventListener("currententrychange", tellReaders);
		window.removeEventListener("popstate", tellReaders);
	};
}

/** Tells every reader, each on its own: a throw is reported, and the readers after it still hear of the step. */
function tellReaders(): void {
	for (const changed of readers) {
		try {
			changed();
		} catch (error) {
			reportError("pi-roam web: a reader of the page's address failed", error, BACKGROUND_CONTEXT);
		}
	}
}
