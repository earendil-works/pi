// Private vault migration: prepare, publish the primary vault, then rewrite existing ciphertext.

import {
	type Context,
	type Ctx,
	type FacetHost,
	method,
	obj,
	type P4Principal,
	PersonId,
	type Reference,
	type ThingId,
} from "@earendil-works/p4/v1";
import { makeThing, OneThing, SecretRecords, Secrets, ServerRuntime, Things } from "@earendil-works/p4/v1/server";
import { FileVaultKind } from "./contract.ts";
import { EncryptedValueStore } from "./encrypted-value-store.ts";
import { FileVaultCustodian, provisionFileVaultKey } from "./file-vault.ts";
import { secretsPlugin } from "./plugin.ts";
import { decrypt, encryptForVault, withVaultKey } from "./secret-encryption.ts";
import { secretError, type VaultKeyLoader } from "./vault-backends.ts";
import { keyFor, VaultSelection } from "./vault-selection.ts";

type Records = Reference<typeof SecretRecords>;
type Values = Reference<typeof EncryptedValueStore>;

/** Server-private control for vault migration; currently uses file-backed custodians. */
export const VaultMigration = secretsPlugin.local("vault-migration", {
	version: 1,
	params: {},
	members: {
		status: method(obj({}), VaultSelection),
		prepare: method(obj({ person: PersonId }), VaultSelection),
		cancel: method(obj({})),
		switchVault: method(obj({}), VaultSelection),
		finish: method(obj({})),
	},
});

/** Serializes the commit portion of creation against the active-vault switch. */
export function creationLock(dataDir: string): string {
	return `${secretsPlugin.id("creation")}:${dataDir}`;
}

/** Serves the stages; every published transition is durable and can be retried. */
export function serveVaultMigration(host: FacetHost<P4Principal>): void {
	host.serve(
		VaultMigration,
		(_params, self) => {
			const values = self.get(EncryptedValueStore, {});
			const records = self.get(SecretRecords, {});
			const things = self.get(Things, {});
			const runtime = self.registry(ServerRuntime);
			const custodian = new FileVaultCustodian(() => runtime.value.dataDir);
			// Preparation must not race a later switch or a reloaded control's provisioning.
			const control = <T>(ctx: Context, run: () => Promise<T>) =>
				navigator.locks.request(
					`${secretsPlugin.id("vault-migration")}:${runtime.value.dataDir}`,
					ctx.abortSignal === undefined ? {} : { signal: ctx.abortSignal },
					run,
				);
			const requireTarget = async (vault: ThingId, ctx: Ctx<P4Principal>) => {
				const workspace = await things.pi({}, ctx);
				await ctx.get(FileVaultKind.contract, { workspace, thing: vault });
			};
			return {
				status: (_args, ctx) => values.vaultSelection({}, ctx),
				prepare: async ({ person }, ctx) => {
					await ctx.get(Secrets, {});
					return control(ctx, async () => {
						let state = await values.vaultSelection({}, ctx);
						if (state.activeMigration === null) {
							if (
								state.primaryVault === null ||
								(await ctx.get(OneThing, { kind: FileVaultKind.name })).thing.value === ""
							) {
								throw secretError("vault-failed");
							}
							const { thing } = await makeThing(
								things,
								FileVaultKind,
								{
									workspace: await things.pi({}, ctx),
									name: "Secondary key vault",
									input: {},
									// Keep OneThing's plugin-made seed unique even when the same kind has other instances.
									by: { kind: "person", person },
								},
								ctx,
							);
							state = await values.advance({ kind: "prepare", vault: thing }, ctx);
						}
						const migration = state.activeMigration;
						if (migration === null || !("target" in migration)) return state;
						const vault = migration.target.vault;
						await requireTarget(vault, ctx);
						if (migration.target.fingerprint !== null) return state;
						const fingerprint = await provisionFileVaultKey(runtime.value.dataDir, vault);
						return values.advance({ kind: "verify", target: { vault, fingerprint } }, ctx);
					});
				},
				cancel: (_args, ctx) =>
					control(ctx, async () => {
						await values.advance({ kind: "cancel" }, ctx);
						return null;
					}),
				switchVault: async (_args, ctx) => {
					await ctx.get(Secrets, {});
					return control(ctx, async () => {
						const state = await values.vaultSelection({}, ctx);
						const migration = state.activeMigration;
						if (migration === null) throw secretError("vault-failed");
						if ("source" in migration) return state;
						const { vault, fingerprint } = migration.target;
						if (fingerprint === null) throw secretError("vault-failed");
						await withVaultKey(custodian, { vault, fingerprint }, ctx, () => {});
						return navigator.locks.request(
							creationLock(runtime.value.dataDir),
							ctx.abortSignal === undefined ? {} : { signal: ctx.abortSignal },
							async () => {
								// Wait behind any admitted Things promotion whose reply was lost.
								await records.pending({}, ctx);
								await requireTarget(vault, ctx);
								return values.advance({ kind: "switch" }, ctx);
							},
						);
					});
				},
				finish: async (_args, ctx) => {
					await ctx.get(Secrets, {});
					return control(ctx, async () => {
						const state = await values.vaultSelection({}, ctx);
						if (state.activeMigration === null) return null;
						if (!("source" in state.activeMigration) || state.primaryVault === null)
							throw secretError("vault-failed");
						await moveCiphertext(records, values, custodian, state, ctx);
						await values.advance({ kind: "complete" }, ctx);
						return null;
					});
				},
			};
		},
		{ untraced: true },
	);
}

// A page holds bounded ciphertext for values of up to 64 KiB each.
const MOVE_PAGE = 16;

async function moveCiphertext(
	things: Records,
	values: Values,
	custodian: VaultKeyLoader,
	state: VaultSelection,
	context: Context,
): Promise<void> {
	const active = state.primaryVault!;
	let after: string | undefined;
	do {
		const page = await values.rows.all.page({}, MOVE_PAGE, context, after === undefined ? {} : { after });
		for (const row of page.items) {
			const binding = { token: row.token, thing: row.thing };
			if (!(await things.isBound(binding, context))) {
				// Destination puts may still be in flight. Source puts cannot publish after cutover.
				if (row.vault !== active.vault) await values.discard({ ...binding, vault: row.vault }, context);
				continue;
			}
			const value = await withVaultKey(custodian, keyFor(state, row.vault), context, (key) => decrypt(row, key));
			try {
				// Authenticate even rows that already name the destination.
				if (row.vault === active.vault) continue;
				const next = await encryptForVault(custodian, binding, active, value, context);
				await values.move({ row: next }, context);
			} finally {
				value.fill(0);
			}
		}
		after = page.next;
	} while (after !== undefined);
}
