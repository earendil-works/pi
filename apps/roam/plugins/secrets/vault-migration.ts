// Private vault migration: prepare, publish the primary vault, then rewrite existing ciphertext.

import {
	type Context,
	type FacetHost,
	KindName,
	method,
	obj,
	PersonId,
	type PiRoamPrincipal,
	type Reference,
	str,
	type ThingId,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { OneThing, ServerRuntime, ThingRecords, Things } from "@earendil-works/pi-roam/v1/server";
import { Secrets } from "./contract.server.ts";
import { FileVaultKind } from "./contract.ts";
import { EncryptedValueStore } from "./encrypted-value-store.ts";
import { SECRETS_OWNER } from "./own.server.ts";
import { secretsPlugin } from "./plugin.ts";
import { decrypt, encryptForVault, provisionVault, withVaultKey } from "./secret-encryption.ts";
import { secretError, type VaultBackendLookup, vaultBackendLookup } from "./vault-backends.ts";
import { keyFor, VaultSelection } from "./vault-selection.ts";

type Records = Reference<typeof ThingRecords>;
type Values = Reference<typeof EncryptedValueStore>;

/** Server-private control for migration to a newly made vault Thing. */
export const VaultMigration = secretsPlugin.local("vault-migration", {
	version: 1,
	params: {},
	members: {
		status: method(obj({}), VaultSelection),
		prepare: method(
			obj({ kind: KindName, person: PersonId, name: str({ min: 1, max: 200 }), input: unknown() }),
			VaultSelection,
		),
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
export function serveVaultMigration(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		VaultMigration,
		(_params, self) => {
			const values = self.get(EncryptedValueStore, {});
			const records = self.get(ThingRecords, {});
			const things = self.get(Things, {});
			const runtime = self.registry(ServerRuntime);
			const backends = vaultBackendLookup(self);
			// Preparation must not race a later switch or a reloaded control's provisioning.
			const control = <T>(ctx: Context, run: () => Promise<T>) =>
				navigator.locks.request(
					`${secretsPlugin.id("vault-migration")}:${runtime.value.dataDir}`,
					ctx.abortSignal === undefined ? {} : { signal: ctx.abortSignal },
					run,
				);
			const requireTarget = async (vault: ThingId, ctx: Context) => {
				const backend = await backends.forVault(vault, ctx);
				if (backend === undefined) throw secretError("vault-failed");
				return backend;
			};
			return {
				status: (_args, ctx) => values.vaultSelection({}, ctx),
				prepare: async ({ kind, person, name, input }, ctx) => {
					await ctx.get(Secrets, {});
					return control(ctx, async () => {
						let state = await values.vaultSelection({}, ctx);
						if (state.activeMigration === null) {
							if (
								state.primaryVault === null ||
								(await ctx.get(OneThing, { kind: FileVaultKind.name })).thing.value === ""
							)
								throw secretError("vault-failed");
							backends.byKind(kind);
							// Never select an old Thing: its key may still be required by backups, even if its registration is gone.
							const { thing: vault } = await things.make(
								{
									kind,
									workspace: await things.pi({}, ctx),
									name,
									input,
									by: { kind: "person", person },
									fixed: true,
								},
								ctx,
							);
							state = await values.advance({ kind: "prepare", vault }, ctx);
						}
						const migration = state.activeMigration;
						if (migration === null || state.primaryVault === null) throw secretError("vault-failed");
						const { vault, fingerprint } = "source" in migration ? state.primaryVault : migration.target;
						const backend = await requireTarget(vault, ctx);
						if (backend.kind !== kind) throw secretError("vault-failed");
						if (fingerprint !== null) {
							await withVaultKey(backend, { vault, fingerprint }, ctx, () => {});
							return state;
						}
						const target = await provisionVault(backend, vault, ctx);
						return values.advance({ kind: "verify", target }, ctx);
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
						const { fingerprint } = migration.target;
						if (fingerprint === null) throw secretError("vault-failed");
						await withVaultKey(
							await requireTarget(migration.target.vault, ctx),
							{ ...migration.target, fingerprint },
							ctx,
							() => {},
						);
						return navigator.locks.request(
							creationLock(runtime.value.dataDir),
							ctx.abortSignal === undefined ? {} : { signal: ctx.abortSignal },
							async () => {
								// Wait behind any admitted Things promotion whose reply was lost.
								await records.pending({ owner: SECRETS_OWNER }, ctx);
								await requireTarget(migration.target.vault, ctx);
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
						await moveCiphertext(records, values, backends, state, ctx);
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
	backends: VaultBackendLookup,
	state: VaultSelection,
	context: Context,
): Promise<void> {
	const active = state.primaryVault!;
	let after: string | undefined;
	do {
		const page = await values.rows.all.page({}, MOVE_PAGE, context, after === undefined ? {} : { after });
		for (const row of page.items) {
			const binding = { token: row.token, thing: row.thing };
			if (!(await things.isBound({ owner: SECRETS_OWNER, ...binding }, context))) {
				// Destination puts may still be in flight. Source puts cannot publish after cutover.
				if (row.vault !== active.vault) await values.discard({ ...binding, vault: row.vault }, context);
				continue;
			}
			const registration = keyFor(state, row.vault);
			const value = await withVaultKey(backends.forKey(registration.vault, context), registration, context, (key) =>
				decrypt(row, key),
			);
			try {
				// Authenticate even rows that already name the destination.
				if (row.vault === active.vault) continue;
				const next = await encryptForVault(backends, binding, active, value, context);
				await values.move({ row: next }, context);
			} finally {
				value.fill(0);
			}
		}
		after = page.next;
	} while (after !== undefined);
}
