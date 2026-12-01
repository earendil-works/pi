// Where backups go: the kinds of backup target (`BackupTargets`), a registry other plugins contribute to, modelled on
// the machine types (`MachineTypes`, decision 117): each kind names itself, the schema of its settings and how to open
// it with them; the backup store keeps the owner's choice as `{ type, settings }` (`TargetChoice`), the settings opaque
// to it. A folder (on This device or a hand) is the first kind, Radius the next (ERNDL-1161); any storage after it.
// Here while only this plugin reads it: it moves to `contract.server.ts` with the first other plugin that contributes
// a kind (decision 120).

import { type Context, defineRegistry, type MessageData, type Schema, type TableItem } from "@earendil-works/p3/v1";
import type { SessionSyncStore } from "@earendil-works/p3/v1/server";

/** An open target: where sync writes a store's slots, and this Pi as the slots name it. */
export type OpenTarget = {
	readonly remote: SessionSyncStore;
	readonly device: string;
	/** Ends what the open started (a connection); nothing for a folder. */
	close(context: Context): Promise<void>;
};

/**
 * What opening a target gave: the target; or why not, as the owner reads it. `unreachable`: it may work later (a hand
 * asleep, a drive unplugged, the network down): retried by itself. `invalid`: it cannot work until the owner changes it
 * (a path that is a file, a target inside the Pi's own data).
 */
export type Opened =
	| { readonly kind: "open"; readonly target: OpenTarget }
	| { readonly kind: "unreachable"; readonly message: MessageData }
	| { readonly kind: "invalid"; readonly message: MessageData };

/**
 * A kind of backup target: its name (what a choice stores), its label in the owner's picker, the schema its settings
 * are checked against when the owner sets them, and `open`, which opens a target with settings of that schema. A
 * secret a kind needs (a bucket's keys) is a reference in its settings, never the secret itself.
 */
export type BackupTargetType = {
	readonly type: string;
	readonly label: MessageData;
	readonly settings: Schema;
	open(settings: unknown, context: Context): Promise<Opened>;
};

/** The kinds of backup target, by name: plugins contribute them (the first by plugin name wins a name). */
export const BackupTargets = defineRegistry<BackupTargetType, ReadonlyMap<string, TableItem<BackupTargetType>>>(
	"backup.targets",
	{ version: 1 },
);
