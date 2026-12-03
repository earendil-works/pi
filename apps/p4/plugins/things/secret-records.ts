// Things-owned secret records: read-only nearest-vault selection and checked final association with a Thing and vault.

import {
	and,
	eq,
	type FacetHost,
	inArray,
	invalid,
	type P4Principal,
	query,
	type Static,
	type TableItem,
	type Tx,
	VaultV1,
} from "@earendil-works/p4/v1";
import {
	type SecretAddArgs,
	type SecretAddResult,
	SecretRecords,
	type SecretVaultArgs,
	type SecretVaultSelection,
	ThingsStore,
} from "./contract.server.ts";
import { itemKey } from "./contract.ts";
import { sameIdentity } from "./interface.ts";
import type { KindInfo } from "./kind.ts";
import { Links, type Tables } from "./tables.ts";

type SecretVault = Static<typeof SecretVaultArgs>;
type VaultSelection = Static<typeof SecretVaultSelection>;
type SecretAdd = Static<typeof SecretAddArgs>;
type AddResult = Static<typeof SecretAddResult>;
type KindTable = ReadonlyMap<string, TableItem<KindInfo>>;
type ThingSecretPhase = "live" | "making" | "none";
type VaultPath = readonly { readonly workspace: string; readonly showsThings: boolean }[];
type ThingSecretTables = Pick<Tables, "workspaces" | "things" | "links" | "switches" | "secrets">;

/** Serves the Things-owned record facade on `host`. */
export function serveSecretRecords(host: FacetHost<P4Principal>): void {
	host.serve(SecretRecords, (_params, self) => {
		const store = self.get(ThingsStore, {});
		return {
			secrets: store.secrets,
			selectVault: (args, ctx) => store.selectSecretVault(args, ctx),
			add: (args, ctx) => store.addSecret(args, ctx),
			isBound: (args, ctx) => store.secretIsBound(args, ctx),
			remove: (args, ctx) => store.removeSecret(args, ctx),
		};
	});
}

/** Selects vaults and writes Things-owned secret rows over one store object's tables. */
export class SecretRecordWrites {
	readonly #tables: ThingSecretTables;
	readonly #kinds: () => KindTable;
	readonly #vaultKinds: () => Iterable<string>;
	readonly #makingThingKind: (thing: string) => string | undefined;

	constructor(
		tables: ThingSecretTables,
		kinds: () => KindTable,
		vaultKinds: () => Iterable<string>,
		makingThingKind: (thing: string) => string | undefined,
	) {
		this.#tables = tables;
		this.#kinds = kinds;
		this.#vaultKinds = vaultKinds;
		this.#makingThingKind = makingThingKind;
	}

	/** Finds the nearest eligible vault without adding a secret. */
	async selectVault(tx: Tx, { thing, workspace }: SecretVault): Promise<VaultSelection> {
		if ((await this.#thingPhase(tx, thing)) === "none") throw invalid("args", "things: no secret Thing");
		const path = await this.#path(tx, workspace);
		if (path === undefined) throw invalid("args", "things: no live workspace for secret");
		return this.#nearest(tx, path, [...this.#eligibleKinds()]);
	}

	/** Adds only while the Thing is eligible and the candidate remains the nearest eligible vault. */
	async add(tx: Tx, { thing, workspace, tokenHash, reference, vault, vaultKind }: SecretAdd): Promise<AddResult> {
		const thingPhase = await this.#thingPhase(tx, thing);
		if (thingPhase === "none") return CHANGED;
		const path = await this.#path(tx, workspace);
		if (path === undefined) return CHANGED;
		const eligible = this.#eligibleKinds();
		const nearest = await this.#nearest(tx, path, [...eligible]);
		if (nearest.kind === "none" || nearest.vault !== vault || nearest.vaultKind !== vaultKind) return CHANGED;
		if ((await tx.get(this.#tables.secrets, { tokenHash })) !== undefined) return { kind: "collision" };
		// Registry and pending-make changes do not share the database transaction, so recheck them at its commit.
		tx.check(() => {
			if (thingPhase === "making" && !this.#thingIsMaking(thing)) throw new SecretAddChanged();
			if (!sameKinds(eligible, this.#eligibleKinds())) throw new SecretAddChanged();
		});
		tx.put(this.#tables.secrets, { tokenHash, thing, vault, vaultKind, reference });
		return { kind: "added" };
	}

	/** Whether this Thing and encrypted-value row exactly match the bound secret. */
	async isBound(
		tx: Tx,
		{
			thing,
			tokenHash,
			reference,
			vault,
			vaultKind,
		}: Pick<SecretAdd, "thing" | "tokenHash" | "reference" | "vault" | "vaultKind">,
	): Promise<boolean> {
		const row = await tx.get(this.#tables.secrets, { tokenHash });
		return row?.thing === thing && row.reference === reference && row.vault === vault && row.vaultKind === vaultKind;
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

	/** An ordinary make accepts secrets only while its kind is still registered. */
	#thingIsMaking(thing: string): boolean {
		const kind = this.#makingThingKind(thing);
		return kind !== undefined && this.#kinds().has(kind);
	}

	/** A remaining descendant line is not live once an ancestor has been cut or archived. */
	async #path(tx: Tx, workspace: string): Promise<VaultPath | undefined> {
		const line = await tx.get(this.#tables.workspaces, { workspace });
		if (line?.archivedAt !== 0) return undefined;
		const path: { workspace: string; showsThings: boolean }[] = [];
		for (const id of line.path) {
			const row = id === workspace ? line : await tx.get(this.#tables.workspaces, { workspace: id });
			if (row?.archivedAt !== 0) return undefined;
			path.push({ workspace: id, showsThings: row.showsThings });
		}
		return path;
	}

	/** Intersects eligible key-custodian names with installed kinds implementing this Vault interface version. */
	#eligibleKinds(): Set<string> {
		const kinds = this.#kinds();
		const eligible = new Set<string>();
		for (const name of this.#vaultKinds()) {
			const face = kinds.get(name)?.value.interface;
			// Kind declarations can come from different bundles; compare their identities, not object references.
			if (face !== undefined && sameIdentity(face.identity, VaultV1.identity)) eligible.add(name);
		}
		return eligible;
	}

	/** Walks the live path nearest first, breaking ties by vault id. */
	async #nearest(tx: Tx, path: VaultPath, eligible: readonly string[]): Promise<VaultSelection> {
		if (eligible.length === 0) return { kind: "none" };
		for (let i = path.length - 1; i >= 0; i--) {
			const workspace = path[i]!.workspace;
			const here = query(Links)
				.where((link) => and(eq(link.workspace, workspace), eq(link.archivedAt, 0), inArray(link.of, eligible)))
				.orderBy((link) => link.thing, "asc");
			for await (const vault of tx.rows(this.#tables.links, here)) {
				if (await this.#shownBelow(tx, path, i, vault.thing)) {
					return { kind: "selected", vault: vault.thing, vaultKind: vault.of };
				}
			}
		}
		return { kind: "none" };
	}

	/** Whether a vault linked at `linkedAt` survives every descendant workspace's Thing switch or default. */
	async #shownBelow(tx: Tx, path: VaultPath, linkedAt: number, vault: string): Promise<boolean> {
		const key = itemKey({ kind: "thing", thing: vault });
		for (let i = linkedAt + 1; i < path.length; i++) {
			const { workspace, showsThings } = path[i]!;
			const row = await tx.get(this.#tables.switches, { workspace, itemKey: key });
			if (!(row?.archivedAt === 0 ? row.shown : showsThings)) return false;
		}
		return true;
	}
}

const CHANGED: AddResult = { kind: "changed" };

/** The add's commit check found that its pending Thing or selected vault is no longer eligible. */
class SecretAddChanged extends Error {}

/** Converts an eligibility race into `changed` and rethrows every other failure. */
export function refusedSecretAdd(error: unknown): AddResult {
	if (error instanceof SecretAddChanged) return CHANGED;
	throw error;
}

function sameKinds(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
	if (a.size !== b.size) return false;
	for (const kind of a) if (!b.has(kind)) return false;
	return true;
}
