// Pi Roam's typed ids (target §2, "Typed ids"), each a brand: type-only, the same JSON, check and fingerprint as the
// plain schema. Each brand's values are made in one place (named on each), with its one cast; everything read back
// comes typed through these schemas. The base declares them, as its principals and the page's address hold them.

import { type Brand, int, str } from "@earendil-works/chord";
import { checkValue } from "./check-value.ts";
import { FULL_PATH_PATTERN, normalPath, PLACED_PATH_PATTERN } from "./full-paths.ts";

/** A workspace's id. Made by the things layer's make (a workspace's line) and the page's address parser. */
export type WorkspaceId = Brand<string, "workspace">;
export const WorkspaceId = str<WorkspaceId>();

/** A session's id: its session workspace's, so it passes as a `WorkspaceId` (not the reverse). */
export type SessionId = WorkspaceId & Brand<string, "session">;
export const SessionId = str<SessionId>();

/** A thing's id, of any kind. Made by the things layer's make. */
export type ThingId = Brand<string, "thing">;
export const ThingId = str<ThingId>();

/** A thing's or a workspace's id: a grant's target (a workspace's own ticks), a list row, a mark's or a fact's row. */
export type ThingOrWorkspaceId = ThingId | WorkspaceId;
export const ThingOrWorkspaceId = str<ThingOrWorkspaceId>();

/** A person's id. Made by the things layer's people writes. */
export type PersonId = Brand<string, "person">;
export const PersonId = str<PersonId>();

/** A group's id. Made by the things layer's people writes. */
export type GroupId = Brand<string, "group">;
export const GroupId = str<GroupId>();

/** A party's key: made only by `partyKey`. */
export type PartyKey = Brand<string, "partyKey">;
export const PartyKey = str<PartyKey>();

/** A caller's key (`person:<id>`, `worker:<session>`, `server`): made only by `callerKey` and `callerKeyOf`. */
export type CallerKey = Brand<string, "callerKey">;
export const CallerKey = str<CallerKey>();

/** A source's key: made only by `sourceKey`. */
export type SourceKey = Brand<string, "sourceKey">;
export const SourceKey = str<SourceKey>();

/** A switch's item's key: made only by `itemKey`. */
export type ItemKey = Brand<string, "itemKey">;
export const ItemKey = str<ItemKey>();

/** A group manager's key: made only by `managedByKey` (a source's is its `SourceKey`'s text). */
export type ManagedByKey = Brand<string, "managedByKey">;
export const ManagedByKey = str<ManagedByKey>();

/** A Selection's row: a workspace's line (its id) or a thing (its id; the ids share one space). */
export type SelectionRowKey = WorkspaceId | ThingId;
export const SelectionRowKey = str<SelectionRowKey>();

/**
 * A kind's, workspace kind's or interface's name: made by `plugin(...)`'s `thing`, `workspace`, `interface` and
 * `kindName`.
 */
export type KindName = Brand<string, "kind">;
export const KindName = str<KindName>();

/**
 * A plugin's name as it declares it (`plugin("pi.markdown-documents")`), the part of every name it declares before the
 * short name: what stored rows name a plugin by (a source, a manager) and what kinds, offers and plugin titles are
 * grouped by. Made by `plugin(...)` and, from a declared name, by the things layer's `pluginOfName`.
 */
export type PluginName = Brand<string, "plugin">;
export const PluginName = str<PluginName>();

/**
 * Chord's name of a plugin: its folder's path inside its root (`notes`, `acme-suite/polls`), never stored. Made where
 * Chord's plugins component hands the base its plugins: the discovery's rows, the marks, a report's failures, a
 * worker's report, a registry row's contributor.
 */
export type PluginPath = Brand<string, "pluginPath">;
export const PluginPath = str<PluginPath>();

/** A time: milliseconds since the epoch. Made by `epochNow()`, `epochPlus` (time + span), `epochOf`, `NO_TIME`. */
export type EpochMs = Brand<number, "epochMs">;
export const EpochMs = int<EpochMs>();

/** Now, in milliseconds since the epoch: the one place an `EpochMs` is made from the clock. */
export function epochNow(): EpochMs {
	return Date.now() as EpochMs;
}

/**
 * Milliseconds since the epoch from outside Pi Roam (Durable's or pi-ai's times, the process clock's origin) as a time,
 * rounded to whole milliseconds: the one place such a number becomes an `EpochMs`.
 */
export function epochOf(ms: number): EpochMs {
	return Math.round(ms) as EpochMs;
}

/** The time `ms` milliseconds after `at` (before it for a negative `ms`): a time from a time and a span. */
export function epochPlus(at: EpochMs, ms: number): EpochMs {
	return (at + ms) as EpochMs;
}

/** No time: a time column's value while nothing happened yet (0, before every real time; never `NULL`). */
export const NO_TIME = 0 as EpochMs;

/**
 * A placed folder: a full path on a machine as the machine spells it (`/home/anna`, `C:\Users\anna`), its links
 * resolved, its case and Unicode form the disk's. Minted only by `placedFolder` (`/v1/server`, through the machine's
 * environment), so every stored or answered folder is one and two of them name one folder exactly when they are `===`.
 * Its schema checks the joined spelling (`PLACED_PATH_PATTERN`) at the wire: a tripwire for a path that skipped the
 * machine. A request takes a `TypedPath`.
 */
export type FolderPath = Brand<string, "folder">;
export const FolderPath = str<FolderPath>({ min: 1, max: 4096, pattern: PLACED_PATH_PATTERN });

/**
 * A full path as a person, an agent or a program typed it (POSIX's `/…`, Windows' `C:\…`, `c:/…/`, a share's), in a
 * request: the server places it on its machine (`placedFolder`) before it stores or answers it.
 */
export const TypedPath = str({ min: 1, max: 4096, pattern: FULL_PATH_PATTERN });

/** A full path as typed (see `TypedPath`). */
export type TypedPath = string;

/**
 * The placed spelling of a machine's own full path `real` (a realpath it answered), joined and checked against
 * `FolderPath`'s schema (its length too: a short link can name a long folder), or why it is none. The one cast to the
 * brand: `placedFolder` (`/v1/server`) mints through it, and the base's home (`src/server.ts`).
 */
export function mintedFolder(
	real: string,
): { readonly ok: true; readonly value: FolderPath } | { readonly ok: false; readonly why: string } {
	const joined = normalPath(real);
	if (joined === undefined) return { ok: false, why: `${real} is no full path` };
	const wrong = checkValue(FolderPath, joined);
	// The machine's spelling, joined, checked against the brand's own schema.
	return wrong === undefined ? { ok: true, value: joined as FolderPath } : { ok: false, why: `${joined}: ${wrong}` };
}

/** A stored column of placed folders: no pattern (a column takes none: `FolderPath`'s is checked at the wire). */
export const FolderColumn = str<FolderPath>();

/** A sign-in's id: made only by the sign-in plugin's `issue`, read off a token by its parse (`signInOf`). */
export type SignInId = Brand<string, "signIn">;
export const SignInId = str<SignInId>();

/** A workspace's path as text: each workspace id from Pi down, each followed by a `/`. Made by the things layer. */
export type WorkspacePath = Brand<string, "workspacePath">;
export const WorkspacePath = str<WorkspacePath>();

/**
 * A view's or an app's id, as a pattern: a plugin name and a short name (`<plugin>.<short>`, made by `plugin(...).view`
 * and `.app`), dot-separated kebab-case parts each starting with a letter, at most 256 characters. They appear in
 * addresses as they are: in `?view=` and `?app=`, and inside a path segment (they hold no `/` or `~`). The one rule the
 * page's `VIEW_ID` and `DefaultApp.setApp` check.
 */
export const VIEW_ID_PATTERN = "^(?=.{1,256}$)[a-z][a-z0-9]*(-[a-z0-9]+)*(\\.[a-z][a-z0-9]*(-[a-z0-9]+)*)*$";

/** A view's or an app's id. Made where views and apps register and by the page's address parser. */
export type ViewId = Brand<string, "view">;
export const ViewId = str<ViewId>({ pattern: VIEW_ID_PATTERN });

/**
 * A modal route's id (target §21, "Modal routes"): a view id's characters (`VIEW_ID_PATTERN`), a brand of its own, so
 * it goes nowhere a view's or an app's id goes. Made by `plugin(...).modalRoute` and the page's address parser.
 */
export type ModalRouteId = Brand<string, "modal-route">;

/**
 * Pi, whatever its id, for `Workspace`, `SelectionList` and `ThingsList` (`Workspace { workspace: PI_WORKSPACE }` holds
 * the root workspace); never in a thing's params, whose workspace a kind reads as an id.
 */
export const PI_WORKSPACE = "" as WorkspaceId;
