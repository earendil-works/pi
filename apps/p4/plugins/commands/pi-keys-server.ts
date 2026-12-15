// The Pi's `keybindings.json` on the server (target §21, "Commands and keys"): the Pi's defaults for everyone on it,
// in its config folder beside `pi.json`. Read each time the object holding it goes live: at the first page after the
// server's start, again once no page held it, at a reload of this plugin (Chord's config watcher isn't there yet: an
// edit counts from then, not as it is saved); never written. Until a read ends, it says it is being read. A file
// that reads keeps its changes (an entry that doesn't skipped) and is kept as the last good one; a broken one keeps the
// last good one's changes in effect, so a mistyped edit never takes away the keys everyone has, until it is fixed; no
// file, no changes. One object holds it (`PiKeysSource`, in memory while held); the pages follow its changes through
// `PiKeys` (every person signed in) and its owners how it stands through `PiKeysFile` (the path and the errors are theirs
// only).

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
	type Admission,
	allow,
	constant,
	deny,
	type FacetHost,
	json,
	type P4Principal,
	str,
} from "@earendil-works/p4/v1";
import { admitOwner, ServerRuntime } from "@earendil-works/p4/v1/server";
import { readKeybindings } from "./keybindings-file.ts";
import { FileStatus, KEYBINDINGS_FILE, PiKeys, PiKeysFile, type StoredChanges, StoredChangesSchema } from "./own.ts";
import { commandsPlugin } from "./plugin.ts";

/** The file as read: its changes in effect and how it stands. */
const PiKeysSource = commandsPlugin.local("pi-keys-source", {
	version: 1,
	params: {},
	members: { path: str(), changes: StoredChangesSchema, status: FileStatus },
});

/** The last good file's changes, kept across starts: one row, the file's name its key. */
const LastGood = commandsPlugin.table("last-good", {
	version: 1,
	columns: { file: str(), changes: json(StoredChangesSchema, { version: 1 }) },
	key: ["file"],
});

/** Serves the file's objects on `host`. */
export function servePiKeys(host: FacetHost<P4Principal>): void {
	host.serve(PiKeysSource, (_params, self) => {
		const runtime = self.registry(ServerRuntime);
		const rows = self.table(LastGood);
		const path = join(runtime.value.configDir, KEYBINDINGS_FILE);
		const state = self.writable<Loaded>(READING);
		self.onLive(async (ctx) => {
			const read = await readText(path);
			const loaded = await self.tx(async (tx): Promise<Loaded> => {
				const last = await tx.get(rows, { file: KEYBINDINGS_FILE });
				switch (read.kind) {
					case "missing":
						if (last !== undefined) tx.delete(rows, { file: KEYBINDINGS_FILE });
						return { changes: NONE, status: MISSING };
					case "read":
						tx.put(rows, { file: KEYBINDINGS_FILE, changes: read.changes });
						return { changes: read.changes, status: { kind: "read", skipped: read.skipped } };
					case "broken":
						return {
							changes: last?.changes ?? NONE,
							status: { kind: "broken", error: read.error, lastGood: last !== undefined },
						};
				}
			}, ctx);
			state.set(loaded);
		});
		return {
			path: constant(path),
			changes: self.derive([state], ([loaded]) => loaded.changes),
			status: self.derive([state], ([loaded]) => loaded.status),
		};
	});
	host.serve(
		PiKeys,
		(_params, _principal, _admitted, self) => ({ keys: self.get(PiKeysSource, {}).changes }),
		// Every person signed in reads the Pi's keys: they are the defaults everyone starts from.
		{
			admit: (_params, principal) =>
				constant(principal.kind === "person" ? allow({ person: principal.person }) : NOT_PERSON),
		},
	);
	host.serve(
		PiKeysFile,
		(_params, _principal, _admitted, self) => {
			const source = self.get(PiKeysSource, {});
			return { path: source.path, status: source.status };
		},
		{ admit: admitOwner },
	);
}

/** The file as the object holds it: its changes in effect and how it stands. */
type Loaded = { readonly changes: StoredChanges; readonly status: FileStatus };

/** No changes. */
const NONE: StoredChanges = {};

/** No file. */
const MISSING: FileStatus = { kind: "missing" };

/** Before the read: no changes yet, the file being read. */
const READING: Loaded = { changes: NONE, status: { kind: "reading" } };

/** A file read: missing, or its text read (`readKeybindings`), broken where it isn't JSON of entries. */
async function readText(path: string): Promise<{ readonly kind: "missing" } | ReturnType<typeof readKeybindings>> {
	try {
		return readKeybindings(await readFile(path, "utf8"));
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return { kind: "missing" };
		return { kind: "broken", error: error instanceof Error ? error.message : String(error) };
	}
}

const NOT_PERSON: Admission<never> = deny("commands: only a person has keys");
