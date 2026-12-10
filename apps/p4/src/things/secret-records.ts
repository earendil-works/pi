// Things-owned secret records: pending-write recovery and final association with the owning Thing.

import {
	eq,
	type FacetHost,
	invalid,
	type P4Principal,
	query,
	type Static,
	type TableOf,
	type ThingId,
	type Tx,
} from "@earendil-works/p4/v1";
import {
	type SecretCommitResult,
	SecretRecords,
	type SecretReserveResult,
	type ThingSecretRow,
	ThingsStore,
} from "./contract.server.ts";
import { NOT_ARCHIVED, PendingSecretsV1, Secrets, type Tables } from "./tables.ts";

type SecretBinding = Static<typeof ThingSecretRow>;
type CommitResult = Static<typeof SecretCommitResult>;
type ReserveResult = Static<typeof SecretReserveResult>;
type ThingSecretPhase = "live" | "making" | "none";
type ThingSecretTables = Pick<Tables, "things" | "secrets">;

/** Serves the Things-owned record facade on `host`. */
export function serveSecretRecords(host: FacetHost<P4Principal>): void {
	host.serve(SecretRecords, (_params, self) => {
		const store = self.get(ThingsStore, {});
		return {
			secrets: store.secrets,
			checkOwner: (args, ctx) => store.checkSecretOwner(args, ctx),
			reserve: (args, ctx) => store.reserveSecret(args, ctx),
			commit: (args, ctx) => store.commitSecret(args, ctx),
			pending: (args, ctx) => store.pendingSecret(args, ctx),
			cancelPending: (args, ctx) => store.cancelPendingSecret(args, ctx),
			isBound: (args, ctx) => store.secretIsBound(args, ctx),
			remove: (args, ctx) => store.removeSecret(args, ctx),
		};
	});
}

/** Reserves and commits secret associations on the Things store's transaction line. */
export class SecretRecordWrites {
	readonly #tables: ThingSecretTables;
	readonly #makingThingKind: (thing: ThingId) => string | undefined;

	constructor(tables: ThingSecretTables, makingThingKind: (thing: ThingId) => string | undefined) {
		this.#tables = tables;
		this.#makingThingKind = makingThingKind;
	}

	/** Refuses unless `thing` is a live ordinary Thing or its ordinary make is still pending. */
	async checkOwner(tx: Tx, thing: ThingId): Promise<null> {
		if ((await this.#thingPhase(tx, thing)) === "none") throw invalid("args", "things: no secret Thing");
		return null;
	}

	/** Persists pending metadata before Secrets writes ciphertext. */
	async reserve(tx: Tx, write: SecretBinding): Promise<ReserveResult> {
		const thingPhase = await this.#thingPhase(tx, write.thing);
		if (thingPhase === "none") return CHANGED;
		if ((await tx.get(this.#tables.secrets, { token: write.token })) !== undefined) return COLLISION;
		this.#checkMaking(tx, write.thing, thingPhase);
		tx.put(this.#tables.secrets, { ...write, committed: false });
		return { kind: "reserved" };
	}

	/** Atomically promotes one exact pending write to its final record while its owner remains eligible. */
	async commit(tx: Tx, write: SecretBinding): Promise<CommitResult> {
		const pending = await tx.get(this.#tables.secrets, { token: write.token });
		if (pending?.thing !== write.thing || pending.committed) return CHANGED;
		const thingPhase = await this.#thingPhase(tx, write.thing);
		if (thingPhase === "none") return CHANGED;
		this.#checkMaking(tx, write.thing, thingPhase);
		tx.update(this.#tables.secrets, { token: write.token }, { committed: true });
		return { kind: "committed" };
	}

	/** Reads the first pending write; startup recovery releases it before reading the next. */
	async pending(tx: Tx): Promise<SecretBinding | null> {
		const pending = query(Secrets)
			.where((row) => eq(row.committed, false))
			.orderBy((row) => row.thing, "asc");
		for await (const { token, thing } of tx.rows(this.#tables.secrets, pending)) return { token, thing };
		return null;
	}

	/** Releases one exact reservation. */
	async cancelPending(tx: Tx, write: SecretBinding): Promise<null> {
		const pending = await tx.get(this.#tables.secrets, { token: write.token });
		if (pending?.thing === write.thing && !pending.committed) {
			tx.delete(this.#tables.secrets, { token: write.token });
		}
		return null;
	}

	/** Whether this token is bound to the owning Thing. */
	async isBound(tx: Tx, { thing, token }: SecretBinding): Promise<boolean> {
		const row = await tx.get(this.#tables.secrets, { token });
		return row?.thing === thing && row.committed;
	}

	/** Removes one Thing's secret; another Thing cannot remove it, and repetition is safe. */
	async remove(tx: Tx, token: string, thing: ThingId): Promise<null> {
		const row = await tx.get(this.#tables.secrets, { token });
		if (row?.thing === thing && row.committed) tx.delete(this.#tables.secrets, { token });
		return null;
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

/**
 * Moves version 1's uncommitted secret writes (`PendingSecretsV1`) into `secrets` as uncommitted (`committed: false`),
 * where version 2 keeps them, in `tx`; none after the first run (nothing writes the old table).
 */
export async function movePendingSecrets(
	secrets: Tables["secrets"],
	pendingV1: TableOf<typeof PendingSecretsV1>,
	tx: Tx,
): Promise<void> {
	const pending: { token: string; thing: ThingId }[] = [];
	for await (const { token, thing } of tx.rows(pendingV1, query(PendingSecretsV1))) pending.push({ token, thing });
	for (const { token, thing } of pending) {
		tx.put(secrets, { token, thing, committed: false });
		tx.delete(pendingV1, { token });
	}
}
