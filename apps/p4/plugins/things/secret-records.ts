// Things-owned secret records: owner eligibility and checked final association with Pi's fixed vault.

import { type FacetHost, FileVaultKind, invalid, type P4Principal, type Static, type Tx } from "@earendil-works/p4/v1";
import { type SecretAddArgs, type SecretAddResult, SecretRecords, ThingsStore } from "./contract.server.ts";
import type { Tables } from "./tables.ts";

type SecretAdd = Static<typeof SecretAddArgs>;
type AddResult = Static<typeof SecretAddResult>;
type ThingSecretPhase = "live" | "making" | "none";
type ThingSecretTables = Pick<Tables, "things" | "secrets">;

/** Serves the Things-owned record facade on `host`. */
export function serveSecretRecords(host: FacetHost<P4Principal>): void {
	host.serve(SecretRecords, (_params, self) => {
		const store = self.get(ThingsStore, {});
		return {
			secrets: store.secrets,
			checkOwner: (args, ctx) => store.checkSecretOwner(args, ctx),
			add: (args, ctx) => store.addSecret(args, ctx),
			isBound: (args, ctx) => store.secretIsBound(args, ctx),
			remove: (args, ctx) => store.removeSecret(args, ctx),
		};
	});
}

/** Validates owners and writes Things-owned secret rows over one store object's tables. */
export class SecretRecordWrites {
	readonly #tables: ThingSecretTables;
	readonly #makingThingKind: (thing: string) => string | undefined;

	constructor(tables: ThingSecretTables, makingThingKind: (thing: string) => string | undefined) {
		this.#tables = tables;
		this.#makingThingKind = makingThingKind;
	}

	/** Refuses unless `thing` is a live ordinary Thing or its ordinary make is still pending. */
	async checkOwner(tx: Tx, thing: string): Promise<null> {
		if ((await this.#thingPhase(tx, thing)) === "none") throw invalid("args", "things: no secret Thing");
		return null;
	}

	/** Adds only while the owning Thing remains eligible. */
	async add(tx: Tx, { thing, tokenHash, reference, vault }: SecretAdd): Promise<AddResult> {
		const thingPhase = await this.#thingPhase(tx, thing);
		if (thingPhase === "none") return CHANGED;
		if ((await tx.get(this.#tables.secrets, { tokenHash })) !== undefined) return { kind: "collision" };
		// A pending make does not share the database transaction, so recheck it at the commit.
		tx.check(() => {
			if (thingPhase === "making" && !this.#thingIsMaking(thing)) throw new SecretAddChanged();
		});
		tx.put(this.#tables.secrets, {
			tokenHash,
			thing,
			vault,
			vaultKind: FileVaultKind.name,
			reference,
		});
		return { kind: "added" };
	}

	/** Whether this Thing and encrypted-value row exactly match the bound secret. */
	async isBound(
		tx: Tx,
		{ thing, tokenHash, reference, vault }: Pick<SecretAdd, "thing" | "tokenHash" | "reference" | "vault">,
	): Promise<boolean> {
		const row = await tx.get(this.#tables.secrets, { tokenHash });
		return row?.thing === thing && row.reference === reference && row.vault === vault;
	}

	/** Removes one Thing's secret; another Thing cannot remove it, and repetition is safe. */
	async remove(tx: Tx, tokenHash: string, thing: string): Promise<null> {
		const row = await tx.get(this.#tables.secrets, { tokenHash });
		if (row?.thing === thing) tx.delete(this.#tables.secrets, { tokenHash });
		return null;
	}

	/** An archived Thing is not live, and a workspace has neither an ordinary Thing row nor making phase. */
	async #thingPhase(tx: Tx, thing: string): Promise<ThingSecretPhase> {
		const row = await tx.get(this.#tables.things, { thing });
		if (row !== undefined) return row.archivedAt === 0 ? "live" : "none";
		return this.#thingIsMaking(thing) ? "making" : "none";
	}

	/** Whether an ordinary Thing's make can still acquire secrets. */
	#thingIsMaking(thing: string): boolean {
		return this.#makingThingKind(thing) !== undefined;
	}
}

const CHANGED: AddResult = { kind: "changed" };

/** The add's commit check found that its pending Thing is no longer eligible. */
class SecretAddChanged extends Error {}

/** Converts an owner race into `changed` and rethrows every other failure. */
export function refusedSecretAdd(error: unknown): AddResult {
	if (error instanceof SecretAddChanged) return CHANGED;
	throw error;
}
