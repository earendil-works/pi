// The pre-reset build's `migrate` functions, frozen (ERNDL-1192): a stored value written below its definition's newest
// pre-reset version is in an older shape that the pre-reset build migrated on every read and never wrote back, and the
// reset build reads it as version 1, today's shape, with no migration left. `pi-roam migrate` brings each such value
// to the pre-reset newest shape with these, before renumbering. Copied from main at 3f5ab4750d as they were (the
// casts read what the older version's schema checked when the value was written); never changed, since the stores
// they read never change either.
//
// Not here, decided: the backup plugin's `pi.backup.sessions` states and `pi.backup.counts` (the converter clears the
// backup's sync state); Durable's own definitions (Durable migrates them); `pi.subagents.reporter` tasks below
// version 3 (a live one is refused, a terminal one never runs again); requests of `pi.things.thing` version 1 (their
// input and answer are version 2's as they are).

import type { JsonValue } from "@earendil-works/chord/json";

/** A value stored at version `from` in the newest pre-reset version's shape. */
export type Migrate = (old: JsonValue, from: number) => JsonValue;

// Cast helpers: each reads a value an older version's schema checked when it was written (see the file's head).
type Obj = { readonly [key: string]: JsonValue };
const asObj = (value: JsonValue) => value as Obj;

/** `json(...)` cells by `<table>.<column>`, to the column's newest pre-reset version. */
export const LEGACY_CELLS: { readonly [column: string]: Migrate } = {
	// Version 2 stores the location without pattern or bounds: a version 1 cell is one already.
	"pi.sessions.agents.location": (old) => old,
	"pi.sessions.conversations.location": (old) => old,
	"pi.sessions.settings.location": (old) => old,
	"pi.terminals.terminals.location": (old) => old,
	// Version 3: the location a choice; an older cell's folder becomes a folder choice, its `null` stays.
	"pi.sessions.defaults.defaults": (old) => {
		const { location, ...rest } = asObj(old);
		return { ...rest, location: location === null ? null : { kind: "folder", location: location! } };
	},
	// Version 3: each tick with `here` (version 2's), and `placeAtLeast`.
	"pi.things.kind-forms.ticks": (old, from) => {
		const v2 = from === 1 ? withHere(old) : old;
		return v2 === null ? null : { ...asObj(v2), placeAtLeast: null };
	},
	// Version 2: an `AccountCatalog`; pi.dev's `lastModified` and `etag` go.
	"pi.radius.models-lists.entry": (old) => {
		const v1 = asObj(old);
		return { models: v1.models!, checkedAt: v1.checkedAt ?? 0, source: v1.source! };
	},
	// Version 2's errors are another shape: none kept.
	"pi.html-widgets.errors.errors": () => [],
};

/** A version 1 kind-forms `ticks` cell read as version 2: each tick read where its rung lives (`here` false). */
function withHere(old: JsonValue): JsonValue {
	if (old === null) return null;
	const v1 = asObj(old);
	return { ...v1, ticks: (v1.ticks as readonly Obj[]).map((tick) => ({ ...tick, here: false })) };
}

/** Chord documents (thing values among them, stored as `{ value }`) by name, to the newest pre-reset version. */
export const LEGACY_DOCUMENTS: { readonly [document: string]: Migrate } = {
	"pi.mcp.servers": (old, from) => migrateServer(asObj(old), from),
	"pi.radius.remote": (old, from) => {
		const { on, registration } = asObj(old);
		if (from === 1) {
			return {
				on: on!,
				registration: registration === null ? null : { ...asObj(registration!), addresses: null },
				name: null,
			};
		}
		return { on: on!, registration: registration!, name: null };
	},
	"pi.radius.global-sign-in": (old) => ({ state: asObj(old).state!, consumed: null }),
	"pi.radius.linked-provider": (old) => {
		const place = asObj(asObj(old).place!);
		return place.kind === "made" ? { on: asObj(old).on!, place: { kind: "going", thing: place.thing! } } : old;
	},
	"pi.secrets.vault-custody": (old) => ({ primaryVault: asObj(old).active ?? null, activeMigration: null }),
	"pi.ssh.hosts": (old) => migrateHost(asObj(old)),
	"pi.subagents.switches": (old) => ({ enabled: asObj(old).enabled!, disabled: [] }),
	// Thing values: the document is `{ value }`, the value's `migrate` gets the value itself.
	"pi.control.switches": (old) => ({ value: asObj(old).value! }),
	"pi.harness.switches": (old) => ({
		value: (asObj(old).value as readonly string[]).map((name) => (name === "ask_role" ? "ask_elevation" : name)),
	}),
};

/** The life of an MCP server document no make of version 6 wrote. */
const LEGACY_LIFE = "legacy";

/** An MCP server stored by version `from` (1 to 5) as version 6 stores it: its alias its name's, its life legacy. */
function migrateServer(old: Obj, from: number): JsonValue {
	switch (from) {
		case 1:
			return {
				transport: old.transport!,
				alias: "",
				source: "",
				token: old.secret ?? "",
				retired: old.retired ?? [],
				life: LEGACY_LIFE,
			};
		case 2:
			return { ...old, alias: "", source: "", life: LEGACY_LIFE };
		case 5:
			return { ...old, life: LEGACY_LIFE };
		default:
			// Version 3's documents are version 4's shape, their folder checked by a stricter schema when written.
			return { ...old, alias: "", life: LEGACY_LIFE };
	}
}

/** Version 1's SSH host as version 2 stores it: Pi's key or the machine's own, moved out of the address. */
function migrateHost(old: Obj): JsonValue {
	const { host, user, port, key } = asObj(old.address!);
	const address: { [key: string]: JsonValue } = { host: host! };
	if (port !== undefined) address.port = port;
	if (user !== undefined) address.user = user;
	const k = asObj(key!);
	const signIn: { [key: string]: JsonValue } =
		k.kind === "managed" ? { kind: "managed", token: old.token!, publicKey: old.publicKey! } : { kind: "system" };
	if (k.kind !== "managed" && k.identityFile !== undefined) signIn.identityFile = k.identityFile;
	return { address, hostKeys: old.hostKeys!, signIn, revision: old.revision!, retired: old.retired! };
}

/** Pi Roam's Durable documents by kind, to the newest pre-reset version. */
export const LEGACY_DURABLE_DOCUMENTS: { readonly [kind: string]: Migrate } = {
	// Versions 1 and 2 hold one mark, the main agent's; version 1's has no stop count.
	"pi.subagents.delivered": (old, from) => {
		const { delivered, stops } = asObj(old);
		return { senders: { main: { answer: delivered!, stops: from === 2 ? stops! : 0 } } };
	},
};

/** Kinds' summaries by kind, to the newest pre-reset version. */
export const LEGACY_SUMMARIES: { readonly [kind: string]: Migrate } = {
	// Version 1 stored no main: the root conversation's, as every session's was then.
	"pi.sessions.session": (old) => ({ ...asObj(old), main: "1" }),
};

/** Preferences by name, to the newest pre-reset version. */
export const LEGACY_PREFERENCES: { readonly [preference: string]: Migrate } = {
	// Version 2 drops a key's `inKeptViews`.
	"pi.commands.keys": (old) => {
		const next: { [command: string]: JsonValue } = {};
		for (const [command, change] of Object.entries(asObj(old))) {
			const { add } = asObj(change);
			const kept = (add as readonly JsonValue[] | undefined)?.map((key) => {
				if (typeof key === "string") return key;
				const { key: text, args } = asObj(key);
				return { key: text!, ...(args === undefined ? {} : { args }) };
			});
			next[command] = { ...asObj(change), ...(kept === undefined ? {} : { add: kept }) };
		}
		return next;
	},
};
