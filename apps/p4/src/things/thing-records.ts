// The records plugins bind to things (`ThingRecords`, the secrets plugin's encrypted values' tokens): reserved on the
// things store's transaction line before their owner writes what they stand for, committed with their thing still
// eligible (a live ordinary thing, or one whose make is pending), recovered at their owner's start, and cleared by
// their owner when the thing is retired (`ThingCleanups`).

import {
	and,
	eq,
	type FacetHost,
	invalid,
	type P4Principal,
	type PluginName,
	query,
	type Static,
	type TableOf,
	type ThingId,
	type Tx,
} from "@earendil-works/p4/v1";
import {
	type RecordCommitResult,
	type RecordReserveResult,
	type ThingRecordRow,
	ThingRecords,
	ThingsStore,
} from "./contract.server.ts";
import { NOT_ARCHIVED, PendingSecretsV1, ThingRecords as RecordsTable, type Tables } from "./tables.ts";

type CommitResult = Static<typeof RecordCommitResult>;
type ReserveResult = Static<typeof RecordReserveResult>;
type ThingPhase = "live" | "making" | "none";
type RecordTables = Pick<Tables, "things" | "records">;

/** Serves `ThingRecords` on `host`, over the things store. */
export function serveThingRecords(host: FacetHost<P4Principal>): void {
	host.serve(ThingRecords, (_params, self) => {
		const store = self.get(ThingsStore, {});
		return {
			records: store.records,
			checkOwner: (args, ctx) => store.checkRecordOwner(args, ctx),
			reserve: (args, ctx) => store.reserveRecord(args, ctx),
			commit: (args, ctx) => store.commitRecord(args, ctx),
			pending: (args, ctx) => store.pendingRecord(args, ctx),
			cancelPending: (args, ctx) => store.cancelPendingRecord(args, ctx),
			isBound: (args, ctx) => store.recordIsBound(args, ctx),
			remove: (args, ctx) => store.removeRecord(args, ctx),
		};
	});
}

/** Reserves, commits and removes records on the things store's transaction line. */
export class RecordWrites {
	readonly #tables: RecordTables;
	readonly #makingThingKind: (thing: ThingId) => string | undefined;

	constructor(tables: RecordTables, makingThingKind: (thing: ThingId) => string | undefined) {
		this.#tables = tables;
		this.#makingThingKind = makingThingKind;
	}

	/** Refuses unless `thing` is a live ordinary thing or its make is still pending. */
	async checkOwner(tx: Tx, thing: ThingId): Promise<null> {
		if ((await this.#thingPhase(tx, thing)) === "none") throw invalid("args", "things: no thing to bind a record to");
		return null;
	}

	/** Reserves `write` before its owner writes what it stands for. */
	async reserve(tx: Tx, write: ThingRecordRow): Promise<ReserveResult> {
		const thingPhase = await this.#thingPhase(tx, write.thing);
		if (thingPhase === "none") return CHANGED;
		if ((await tx.get(this.#tables.records, { token: write.token })) !== undefined) return COLLISION;
		this.#checkMaking(tx, write.thing, thingPhase);
		tx.put(this.#tables.records, { ...write, committed: false });
		return { kind: "reserved" };
	}

	/** Atomically promotes one exact pending write to its final record while its owner remains eligible. */
	async commit(tx: Tx, write: ThingRecordRow): Promise<CommitResult> {
		const pending = await tx.get(this.#tables.records, { token: write.token });
		if (pending?.thing !== write.thing || pending.owner !== write.owner || pending.committed) return CHANGED;
		const thingPhase = await this.#thingPhase(tx, write.thing);
		if (thingPhase === "none") return CHANGED;
		this.#checkMaking(tx, write.thing, thingPhase);
		tx.update(this.#tables.records, { token: write.token }, { committed: true });
		return { kind: "committed" };
	}

	/** Reads `owner`'s first reservation not committed; its recovery releases it before reading the next. */
	async pending(tx: Tx, owner: PluginName): Promise<ThingRecordRow | null> {
		const pending = query(RecordsTable)
			.where((row) => and(eq(row.owner, owner), eq(row.committed, false)))
			.orderBy((row) => row.thing, "asc");
		for await (const { token, thing } of tx.rows(this.#tables.records, pending)) return { owner, token, thing };
		return null;
	}

	/** The plugins owning a record of `thing`, committed or not, each once. */
	async owners(tx: Tx, thing: ThingId): Promise<readonly PluginName[]> {
		const owners = new Set<PluginName>();
		// Index `by_thing_owner`, in its order: each owner's records together.
		const ofThing = query(RecordsTable)
			.where((row) => eq(row.thing, thing))
			.orderBy((row) => row.owner, "asc");
		for await (const { owner } of tx.rows(this.#tables.records, ofThing)) owners.add(owner);
		return [...owners];
	}

	/** Releases one exact reservation. */
	async cancelPending(tx: Tx, write: ThingRecordRow): Promise<null> {
		const pending = await tx.get(this.#tables.records, { token: write.token });
		if (pending?.thing === write.thing && pending.owner === write.owner && !pending.committed) {
			tx.delete(this.#tables.records, { token: write.token });
		}
		return null;
	}

	/** Whether this exact record is committed. */
	async isBound(tx: Tx, { owner, thing, token }: ThingRecordRow): Promise<boolean> {
		const row = await tx.get(this.#tables.records, { token });
		return row?.thing === thing && row.owner === owner && row.committed;
	}

	/** Removes one committed record; another thing's or owner's is left, and repetition is safe. */
	async remove(tx: Tx, { owner, token, thing }: ThingRecordRow): Promise<null> {
		const row = await tx.get(this.#tables.records, { token });
		if (row?.thing === thing && row.owner === owner && row.committed) tx.delete(this.#tables.records, { token });
		return null;
	}

	#checkMaking(tx: Tx, thing: ThingId, phase: ThingPhase): void {
		if (phase === "making") {
			tx.check(() => {
				if (!this.#thingIsMaking(thing)) throw new RecordWriteChanged();
			});
		}
	}

	/** An archived Thing is not live, and a workspace has neither an ordinary Thing row nor making phase. */
	async #thingPhase(tx: Tx, thing: ThingId): Promise<ThingPhase> {
		const row = await tx.get(this.#tables.things, { thing });
		if (row !== undefined) return row.archivedAt === NOT_ARCHIVED ? "live" : "none";
		return this.#thingIsMaking(thing) ? "making" : "none";
	}

	/** Whether an ordinary thing's make can still take records. */
	#thingIsMaking(thing: ThingId): boolean {
		return this.#makingThingKind(thing) !== undefined;
	}
}

const CHANGED = { kind: "changed" } as const;

/** The owner of every record before records had owners: the secrets plugin's name. */
const SECRETS_OWNER = "pi.secrets" as PluginName;
const COLLISION = { kind: "collision" } as const;

/** The write's commit check found that its pending thing is no longer eligible. */
class RecordWriteChanged extends Error {}

/** Converts an owner race into `changed` and rethrows every other failure. */
export function refusedRecordWrite(error: unknown): typeof CHANGED {
	if (error instanceof RecordWriteChanged) return CHANGED;
	throw error;
}

/**
 * Moves version 1's uncommitted secret writes (`PendingSecretsV1`) into the records as uncommitted (`committed: false`)
 * secrets plugin's records, where later versions keep them, in `tx`; none after the first run (nothing writes the old
 * table).
 */
export async function movePendingSecrets(
	records: Tables["records"],
	pendingV1: TableOf<typeof PendingSecretsV1>,
	tx: Tx,
): Promise<void> {
	const pending: { token: string; thing: ThingId }[] = [];
	for await (const { token, thing } of tx.rows(pendingV1, query(PendingSecretsV1))) pending.push({ token, thing });
	for (const { token, thing } of pending) {
		tx.put(records, { owner: SECRETS_OWNER, token, thing, committed: false });
		tx.delete(pendingV1, { token });
	}
}
