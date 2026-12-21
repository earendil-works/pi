// A test's typed ids (`/v1/testing`): the one place a test makes an id, key-free brand or time from a literal.
// Types only, but a folder goes through the placed spelling's mint: no machine asked, so a test folder is placed only
// where the test made it real, `realpath` first.

import type { Brand, Contract } from "@earendil-works/chord";
import type { EntryId } from "@earendil-works/pi-durable";
import type {
	EpochMs,
	FolderPath,
	GroupId,
	IdOf,
	KindName,
	PersonId,
	PluginName,
	PluginPath,
	SessionId,
	SignInId,
	ThingId,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { ModelId } from "@earendil-works/pi-roam/v1/providers";
import { mintedFolder } from "../shared/ids.ts";

/** Full folder path `path` minted as a placed folder is (`mintedFolder`: joined, `FolderPath`'s schema checked). */
function folder(path: string): FolderPath {
	const minted = mintedFolder(path);
	if (!minted.ok) throw new Error(`ids.folder: ${minted.why}`);
	return minted.value;
}

/** A kind or interface whose things' ids `ids.thing(id, Kind)` makes (`IdOf<typeof Kind>`). */
type OfKind = { readonly contract: Contract; readonly "~interface"?: unknown };

/** A thing's id: of any kind, or of `Kind`'s (`IdOf<typeof Kind>`). */
function thing(id: string): ThingId;
function thing<K extends OfKind>(id: string, Kind: K): IdOf<K>;
function thing(id: string): ThingId {
	return id as ThingId;
}

/** Ids, names and times a test writes as literals, each typed as the code's own. */
export const ids = {
	/** A workspace's id. */
	workspace: (id: string) => id as WorkspaceId,
	/** A session's id (a session workspace's). */
	session: (id: string) => id as SessionId,
	thing,
	/** A person's id. */
	person: (id: string) => id as PersonId,
	/** A group's id. */
	group: (id: string) => id as GroupId,
	/** A kind's name (prefer the kind's own `Kind.name`). */
	kind: (name: string) => name as KindName,
	/** A time, milliseconds since the epoch. */
	epochMs: (ms: number) => ms as EpochMs,
	/** A full folder path on a machine, as a placed folder spells it (`mintedFolder`); throws for one it refuses. */
	folder,
	/** A view's or an app's id, its text kept in the type (as `plugin(...).view` keeps it). */
	view: <const S extends string>(id: S) => id as Brand<S, "view">,
	/** A modal route's id, its text kept in the type (as `plugin(...).modalRoute` keeps it). */
	modalRoute: <const S extends string>(id: S) => id as Brand<S, "modal-route">,
	/** A conversation's key (Durable's conversation id as decimal text; `"1"` its root, `ROOT_CONVERSATION`). */
	conversation: (key: string) => key as ConversationKey,
	/** A transcript entry's id (Durable's `EntryId`). */
	entry: (id: number) => id as EntryId,
	/** A model's id within its model provider (pi-ai's `Model.id`). */
	model: (id: string) => id as ModelId,
	/** A plugin's name as it declares it (a test plugin's, a fixture's). */
	plugin: (name: string) => name as PluginName,
	/** Chord's name of a plugin, its folder's path in its root (a test plugin's, a fixture's). */
	pluginPath: (path: string) => path as PluginPath,
	/** A sign-in's id (another authenticator's, a fixture's). */
	signIn: (id: string) => id as SignInId,
} as const;

/** Durable's root conversation's key: a test session's main conversation, until a test names another main. */
export const ROOT_CONVERSATION = ids.conversation("1");
