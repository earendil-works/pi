// Things-owned secret records: writer fencing, pending-write recovery and final association with Pi's fixed vault.

import {
	type FacetHost,
	invalid,
	ne,
	type P4Principal,
	query,
	type Static,
	type ThingId,
	type Tx,
} from "@earendil-works/p4/v1";
import {
	type PendingSecretRow,
	type SecretCommitResult,
	SecretRecords,
	type SecretReserveResult,
	type SecretWriteArgs,
	ThingsStore,
} from "./contract.server.ts";
import { NOT_ARCHIVED, PendingSecrets, type Tables } from "./tables.ts";

type PendingSecret = Static<typeof PendingSecretRow>;
type SecretWrite = Static<typeof SecretWriteArgs>;
type CommitResult = Static<typeof SecretCommitResult>;
type ReserveResult = Static<typeof SecretReserveResult>;
type ThingSecretPhase = "live" | "making" | "none";
type ThingSecretTables = Pick<Tables, "things" | "secrets" | "pendingSecrets" | "secretWriter">;

/** Serves the Things-owned record facade on `host`. */
export function serveSecretRecords(host: FacetHost<P4Principal>): void {
	host.serve(SecretRecords, (_params, self) => {
		const store = self.get(ThingsStore, {});
		return {
			secrets: store.secrets,
			beginWrites: (args, ctx) => store.beginSecretWrites(args, ctx),
			checkOwner: (args, ctx) => store.checkSecretOwner(args, ctx),
			reserve: (args, ctx) => store.reserveSecret(args, ctx),
			commit: (args, ctx) => store.commitSecret(args, ctx),
			claimPending: (args, ctx) => store.claimPendingSecret(args, ctx),
			settlePending: (args, ctx) => store.settlePendingSecret(args, ctx),
			cancelPending: (args, ctx) => store.cancelPendingSecret(args, ctx),
			isBound: (args, ctx) => store.secretIsBound(args, ctx),
			remove: (args, ctx) => store.removeSecret(args, ctx),
		};
	});
}

const WRITER_ROW = "current";

/** Fences writers and moves secret metadata from pending to committed over one store object's tables. */
export class SecretRecordWrites {
	readonly #tables: ThingSecretTables;
	readonly #makingThingKind: (thing: ThingId) => string | undefined;

	constructor(tables: ThingSecretTables, makingThingKind: (thing: ThingId) => string | undefined) {
		this.#tables = tables;
		this.#makingThingKind = makingThingKind;
	}

	/** Makes `writer` current so older Secrets objects can neither reserve nor commit another write. */
	async beginWrites(tx: Tx, writer: string): Promise<null> {
		if ((await tx.get(this.#tables.secretWriter, { row: WRITER_ROW })) === undefined) {
			tx.put(this.#tables.secretWriter, { row: WRITER_ROW, writer });
		} else {
			tx.update(this.#tables.secretWriter, { row: WRITER_ROW }, { writer });
		}
		return null;
	}

	/** Refuses unless `thing` is a live ordinary Thing or its ordinary make is still pending. */
	async checkOwner(tx: Tx, thing: ThingId): Promise<null> {
		if ((await this.#thingPhase(tx, thing)) === "none") throw invalid("args", "things: no secret Thing");
		return null;
	}

	/** Persists one current writer's pending metadata before it writes ciphertext. */
	async reserve(tx: Tx, write: SecretWrite): Promise<ReserveResult> {
		if (!(await this.#isCurrent(tx, write.writer))) return CHANGED;
		const thingPhase = await this.#thingPhase(tx, write.thing);
		if (thingPhase === "none") return CHANGED;
		if (
			(await tx.get(this.#tables.secrets, { tokenHash: write.tokenHash })) !== undefined ||
			(await tx.get(this.#tables.pendingSecrets, { tokenHash: write.tokenHash })) !== undefined
		) {
			return COLLISION;
		}
		this.#checkMaking(tx, write.thing, thingPhase);
		tx.put(this.#tables.pendingSecrets, write);
		return { kind: "reserved" };
	}

	/** Atomically promotes one exact pending write to its final record while its owner remains eligible. */
	async commit(tx: Tx, write: SecretWrite): Promise<CommitResult> {
		if (!(await this.#isCurrent(tx, write.writer))) return CHANGED;
		const pending = await tx.get(this.#tables.pendingSecrets, { tokenHash: write.tokenHash });
		if (pending === undefined || !sameWrite(pending, write)) return CHANGED;
		const thingPhase = await this.#thingPhase(tx, write.thing);
		if (thingPhase === "none") return CHANGED;
		if ((await tx.get(this.#tables.secrets, { tokenHash: write.tokenHash })) !== undefined) return COLLISION;
		this.#checkMaking(tx, write.thing, thingPhase);
		tx.delete(this.#tables.pendingSecrets, { tokenHash: write.tokenHash });
		tx.put(this.#tables.secrets, {
			tokenHash: write.tokenHash,
			thing: write.thing,
			vault: write.vault,
			reference: write.reference,
		});
		return { kind: "committed" };
	}

	/** Claims one older writer's pending metadata before startup recovery touches its ciphertext. */
	async claimPending(tx: Tx, writer: string): Promise<PendingSecret | null> {
		if (!(await this.#isCurrent(tx, writer))) return null;
		const older = query(PendingSecrets)
			.where((row) => ne(row.writer, writer))
			.orderBy((row) => row.tokenHash, "asc");
		for await (const pending of tx.rows(this.#tables.pendingSecrets, older)) {
			tx.update(this.#tables.pendingSecrets, { tokenHash: pending.tokenHash }, { writer });
			return { ...pending, writer };
		}
		return null;
	}

	/** Releases one claimed pending write after its encrypted value is absent. */
	async settlePending(tx: Tx, write: SecretWrite): Promise<null> {
		if (!(await this.#isCurrent(tx, write.writer))) return null;
		const pending = await tx.get(this.#tables.pendingSecrets, { tokenHash: write.tokenHash });
		if (pending !== undefined && sameWrite(pending, write)) {
			tx.delete(this.#tables.pendingSecrets, { tokenHash: write.tokenHash });
		}
		return null;
	}

	/** Cancels one exact reservation still owned by its writer. */
	async cancelPending(tx: Tx, write: SecretWrite): Promise<null> {
		const pending = await tx.get(this.#tables.pendingSecrets, { tokenHash: write.tokenHash });
		if (pending !== undefined && sameWrite(pending, write)) {
			tx.delete(this.#tables.pendingSecrets, { tokenHash: write.tokenHash });
		}
		return null;
	}

	/** Whether this Thing and encrypted-value row exactly match the bound secret. */
	async isBound(
		tx: Tx,
		{ thing, tokenHash, reference, vault }: Pick<SecretWrite, "thing" | "tokenHash" | "reference" | "vault">,
	): Promise<boolean> {
		const row = await tx.get(this.#tables.secrets, { tokenHash });
		return row?.thing === thing && row.reference === reference && row.vault === vault;
	}

	/** Removes one Thing's secret; another Thing cannot remove it, and repetition is safe. */
	async remove(tx: Tx, tokenHash: string, thing: ThingId): Promise<null> {
		const row = await tx.get(this.#tables.secrets, { tokenHash });
		if (row?.thing === thing) tx.delete(this.#tables.secrets, { tokenHash });
		return null;
	}

	async #isCurrent(tx: Tx, writer: string): Promise<boolean> {
		return (await tx.get(this.#tables.secretWriter, { row: WRITER_ROW }))?.writer === writer;
	}

	#checkMaking(tx: Tx, thing: ThingId, phase: ThingSecretPhase): void {
		if (phase === "making") {
			tx.check(() => {
				if (!this.#thingIsMaking(thing)) throw new SecretWriteChanged();
			});
		}
	}

	/** An archived Thing is not live, and a workspace has neither an ordinary Thing row nor making phase. */
	async #thingPhase(tx: Tx, thing: ThingId): Promise<ThingSecretPhase> {
		const row = await tx.get(this.#tables.things, { thing });
		if (row !== undefined) return row.archivedAt === NOT_ARCHIVED ? "live" : "none";
		return this.#thingIsMaking(thing) ? "making" : "none";
	}

	/** Whether an ordinary Thing's make can still acquire secrets. */
	#thingIsMaking(thing: ThingId): boolean {
		return this.#makingThingKind(thing) !== undefined;
	}
}

const CHANGED = { kind: "changed" } as const;
const COLLISION = { kind: "collision" } as const;

/** The write's commit check found that its pending Thing is no longer eligible. */
class SecretWriteChanged extends Error {}

/** Converts an owner race into `changed` and rethrows every other failure. */
export function refusedSecretWrite(error: unknown): typeof CHANGED {
	if (error instanceof SecretWriteChanged) return CHANGED;
	throw error;
}

function sameWrite(a: PendingSecret, b: SecretWrite): boolean {
	return (
		a.writer === b.writer &&
		a.tokenHash === b.tokenHash &&
		a.thing === b.thing &&
		a.vault === b.vault &&
		a.reference === b.reference &&
		a.revision === b.revision
	);
}
