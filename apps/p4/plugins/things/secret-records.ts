// Things-owned secret records: pending-write recovery and final association with Pi's fixed vault.

import {
	type FacetHost,
	invalid,
	type P4Principal,
	query,
	type Static,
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
import { NOT_ARCHIVED, PendingSecrets, type Tables } from "./tables.ts";

type SecretBinding = Static<typeof ThingSecretRow>;
type CommitResult = Static<typeof SecretCommitResult>;
type ReserveResult = Static<typeof SecretReserveResult>;
type ThingSecretPhase = "live" | "making" | "none";
type ThingSecretTables = Pick<Tables, "things" | "secrets" | "pendingSecrets">;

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

/** Moves secret metadata from pending to committed over one store object's tables. */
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
		if (
			(await tx.get(this.#tables.secrets, { token: write.token })) !== undefined ||
			(await tx.get(this.#tables.pendingSecrets, { token: write.token })) !== undefined
		) {
			return COLLISION;
		}
		this.#checkMaking(tx, write.thing, thingPhase);
		tx.put(this.#tables.pendingSecrets, write);
		return { kind: "reserved" };
	}

	/** Atomically promotes one exact pending write to its final record while its owner remains eligible. */
	async commit(tx: Tx, write: SecretBinding): Promise<CommitResult> {
		const pending = await tx.get(this.#tables.pendingSecrets, { token: write.token });
		if (pending === undefined || !sameBinding(pending, write)) return CHANGED;
		const thingPhase = await this.#thingPhase(tx, write.thing);
		if (thingPhase === "none") return CHANGED;
		if ((await tx.get(this.#tables.secrets, { token: write.token })) !== undefined) return COLLISION;
		this.#checkMaking(tx, write.thing, thingPhase);
		tx.delete(this.#tables.pendingSecrets, { token: write.token });
		tx.put(this.#tables.secrets, write);
		return { kind: "committed" };
	}

	/** Reads the first pending write; startup recovery releases it before reading the next. */
	async pending(tx: Tx): Promise<SecretBinding | null> {
		for await (const pending of tx.rows(this.#tables.pendingSecrets, query(PendingSecrets))) return pending;
		return null;
	}

	/** Releases one exact reservation. */
	async cancelPending(tx: Tx, write: SecretBinding): Promise<null> {
		const pending = await tx.get(this.#tables.pendingSecrets, { token: write.token });
		if (pending !== undefined && sameBinding(pending, write)) {
			tx.delete(this.#tables.pendingSecrets, { token: write.token });
		}
		return null;
	}

	/** Whether this Thing and encrypted-value row exactly match the bound secret. */
	async isBound(tx: Tx, { thing, token, vault }: SecretBinding): Promise<boolean> {
		const row = await tx.get(this.#tables.secrets, { token });
		return row?.thing === thing && row.vault === vault;
	}

	/** Removes one Thing's secret; another Thing cannot remove it, and repetition is safe. */
	async remove(tx: Tx, token: string, thing: ThingId): Promise<null> {
		const row = await tx.get(this.#tables.secrets, { token });
		if (row?.thing === thing) tx.delete(this.#tables.secrets, { token });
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

function sameBinding(a: SecretBinding, b: SecretBinding): boolean {
	return a.thing === b.thing && a.vault === b.vault;
}
