// Where backups go: the target types (`BackupTargets`), a registry other plugins may contribute to: each target type
// names itself, the schema of its settings and how to open a target with them; the backup store keeps the owner's
// choice as `{ type, settings }` (`TargetChoice`), the settings opaque to it, and opens it through `openChoice`. A
// folder on one of the Pi's machines is the first target type, Radius the next (ERNDL-1161: then revisited as kinds,
// a credential being a thing's secret, target §15); any storage after it. Here while only this plugin reads it: it
// moves to `contract.server.ts`, promised through `/v1/server`, with the first other plugin that contributes one.

import {
	type Context,
	checkValue,
	type FacetHost,
	type JsonObject,
	type MessageData,
	type P4Principal,
	type Schema,
	type SessionId,
	type TableItem,
} from "@earendil-works/p4/v1";
import type { SessionSyncStore } from "@earendil-works/p4/v1/server";
import type { DeviceId, TargetChoice } from "./contract.ts";
import { messages } from "./messages.ts";
import { backupPlugin } from "./plugin.ts";

/**
 * An open target: where sync writes a store's slots, this Pi as the slots name it, and the deletion of a session's
 * backup (a session deleted on this Pi; Chord's sync remote has none: its clients never delete).
 */
export type OpenTarget = {
	readonly remote: SessionSyncStore;
	readonly device: DeviceId;
	/**
	 * Deletes session `session`'s backup (its slots, snapshots and metadata); nothing when there is none. Its copies
	 * (`<session>.<id>`: another Pi's version of it) stay.
	 */
	deleteSession(session: SessionId, context: Context): Promise<void>;
	/** Ends what the open started (a connection); nothing for a folder. */
	close(context: Context): Promise<void>;
};

/**
 * The description a target that cannot delete a session's slots (Radius) writes for a session deleted here, in place of
 * deleting them: a restore skips a session marked so (`restore.ts`).
 */
export const DELETED: JsonObject = { deleted: true };

/**
 * What opening a target gave: the target; or why not, as the owner reads it. `unreachable`: it may work later (another
 * machine asleep, a drive unplugged, the network down): retried by itself. `invalid`: it cannot work until the owner
 * changes it (a path that is a file, a target inside the Pi's own data).
 */
export type Opened =
	| { readonly kind: "open"; readonly target: OpenTarget }
	| { readonly kind: "unreachable"; readonly message: MessageData }
	| { readonly kind: "invalid"; readonly message: MessageData };

/**
 * A target type: its name (what a choice stores), its label in the owner's picker, the schema its settings are checked
 * against (`openChoice`, before every open), `open`, which opens a target with settings of that schema, and
 * `samePlace`, whether two settings of the type name the same place (a folder's machine and path): a choice naming
 * another place is another target, its sessions uploaded to it whole. A secret a target type needs (a bucket's keys)
 * is a reference in its settings, never the secret itself.
 */
export type BackupTargetType = {
	readonly type: string;
	readonly label: MessageData;
	readonly settings: Schema;
	open(settings: unknown, context: Context): Promise<Opened>;
	/**
	 * The settings `settings` (of `settings`' schema) as a choice stores them, completed with what the page cannot know
	 * (Radius: the organization this Pi is signed in to); unchanged for a type with nothing to add.
	 */
	complete(settings: unknown, context: Context): Promise<unknown>;
	/** Whether settings `a` and `b` (both of `settings`' schema) name the same place. */
	samePlace(a: unknown, b: unknown): boolean;
};

/** The target types, by name: plugins contribute them (the first by plugin name wins a name). */
export const BackupTargets = backupPlugin.registry<BackupTargetType, ReadonlyMap<string, TableItem<BackupTargetType>>>(
	"targets",
	{ version: 1 },
);

/** Serves `BackupTargets` on `host`: the first by plugin name wins a target type's name. */
export function serveTargets(host: FacetHost<P4Principal>): void {
	host.serve(BackupTargets, {
		compose: (table) => {
			const byName = new Map<string, (typeof table)[number]>();
			for (const item of table) if (!byName.has(item.value.type)) byName.set(item.value.type, item);
			return byName;
		},
	});
}

/**
 * Opens the owner's `choice` with the target types `types`: `invalid` when its target type is not installed or its
 * settings do not fit that type's schema (checked at every open: the type that wins its name may have changed since
 * the choice was set), else what the type's `open` answers.
 */
/** Choice `choice` as it is stored: its type's `complete`, once its settings are of its schema (else unchanged). */
export async function completeChoice(
	types: ReadonlyMap<string, TableItem<BackupTargetType>>,
	choice: TargetChoice,
	context: Context,
): Promise<TargetChoice> {
	const type = types.get(choice.type)?.value;
	// Refused by `openChoice` next, with why.
	if (type === undefined || checkValue(type.settings, choice.settings) !== undefined) return choice;
	return { ...choice, settings: await type.complete(choice.settings, context) };
}

export async function openChoice(
	types: ReadonlyMap<string, TableItem<BackupTargetType>>,
	choice: TargetChoice,
	context: Context,
): Promise<Opened> {
	const type = types.get(choice.type)?.value;
	if (type === undefined) return { kind: "invalid", message: messages.message("noTargetType", choice.type) };
	const wrong = checkValue(type.settings, choice.settings);
	if (wrong !== undefined) return { kind: "invalid", message: messages.message("badTargetSettings", wrong) };
	return type.open(choice.settings, context);
}
