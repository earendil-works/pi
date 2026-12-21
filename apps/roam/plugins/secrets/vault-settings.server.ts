// The owner-facing inventory and vault changes, over Secrets' private stores and migration protocol.

import { isDeepStrictEqual } from "node:util";
import {
	type Context,
	checkValue,
	type FacetHost,
	type PiRoamPrincipal,
	PluginError,
	type Reference,
	type ThingId,
} from "@earendil-works/pi-roam/v1";
import {
	admitOwner,
	ServerRuntime,
	ThingInterfaces,
	ThingKinds,
	ThingRecords,
	Things,
} from "@earendil-works/pi-roam/v1/server";
import { FileVaultKind, VaultRecovery } from "./contract.ts";
import { EncryptedValueStore } from "./encrypted-value-store.ts";
import { messages } from "./messages.ts";
import { SECRETS_OWNER } from "./own.server.ts";
import { secretsPlugin } from "./plugin.ts";
import { withVaultKey } from "./secret-encryption.ts";
import { type VaultBackend, VaultBackends, vaultBackendLookup } from "./vault-backends.ts";
import { VaultMigration } from "./vault-migration.ts";
import type { VaultSelection } from "./vault-selection.ts";
import { type VaultOption, type VaultPosition, VaultSettings } from "./vault-settings.ts";

/** Serves the owner's Vault screen. The recovery text never enters a traced method or a watchable. */
export function serveVaultSettings(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		VaultSettings,
		(_params, principal, _admitted, self) => {
			// admitOwner only admits a person with the live owner flag.
			const { person } = principal as Extract<PiRoamPrincipal, { kind: "person" }>;
			const things = self.get(Things, {});
			const records = self.get(ThingRecords, {});
			const values = self.get(EncryptedValueStore, {});
			const migration = self.get(VaultMigration, {});
			const runtime = self.registry(ServerRuntime);
			const lookup = vaultBackendLookup(self);
			const kinds = self.registry(ThingKinds);
			const interfaces = self.registry(ThingInterfaces);
			const backends = self.registry(VaultBackends);
			const options = self.derive([kinds, interfaces, backends], ([registered, , loaded]) => {
				const result: VaultOption[] = [];
				for (const { plugin, value } of loaded.values()) {
					const { kind } = value;
					const definition = registered.get(kind);
					if (definition?.plugin !== plugin) continue;
					try {
						const backend = lookup.byKind(kind);
						result.push({
							kind,
							label: labelOf(backend),
							selectable: checkValue(definition.value.input, backend.migration?.input ?? {}) === undefined,
						});
					} catch {
						// The owner no longer serves a compatible vault kind.
					}
				}
				return result;
			});
			const kindOf = (vault: ThingId, ctx: Context) => things.kindOf({ thing: vault }, ctx);
			const selection = self.writable<VaultSelection | null>(null);
			self.on(values.selection, ({ value }) => selection.set(value));
			return {
				backends: options,
				status: self.follow(selection, async (current, _observer, ctx) => {
					const at = positionOf(current ?? values.selection.value);
					// The vault lookup reads older file keys whose Thing is no longer present.
					const value =
						at === null ? null : { at, primaryKind: (await kindOf(at.primary, ctx)) ?? FileVaultKind.name };
					return { value, detach: () => {} };
				}),
				inventory: (_args, ctx) => savedThings(values, records, ctx),
				change: ({ at, action }, ctx) =>
					// Serializes the complete operation, including the snapshot check, across tabs and facet reloads.
					navigator.locks.request(
						`${secretsPlugin.id("vault-settings")}:${runtime.value.dataDir}`,
						ctx.abortSignal === undefined ? {} : { signal: ctx.abortSignal },
						async () => {
							const state = await migration.status({}, ctx);
							const current = positionOf(state);
							if (state.primaryVault === null || current === null || !isDeepStrictEqual(at, current)) {
								throw new PluginError(secretsPlugin.id("vault-changed"), "The vault selection changed", {
									message: messages.message("vaultChanged"),
								});
							}
							try {
								if (action.kind === "cancel") {
									if (current.kind !== "preparing") throw migrationFailed();
									return await migration.cancel({}, ctx);
								}
								if ((action.kind === "start") !== (current.kind === "idle")) throw migrationFailed();

								let primary = current.primary;
								const source = current.kind === "transferring" ? current.source : primary;
								if (current.kind !== "transferring") {
									let target = action.kind === "start" ? action.destination : null;
									if (current.kind === "preparing") target = await kindOf(current.target, ctx);
									if (target === null) throw migrationFailed();
									const backend = lookup.byKind(target);
									// Keep the current vault active if its key cannot be read.
									await withVaultKey(lookup.forKey(primary, ctx), state.primaryVault, ctx, () => {});
									await migration.prepare(
										{ kind: target, person, name: labelOf(backend), input: backend.migration?.input ?? {} },
										ctx,
									);
									const switched = await migration.switchVault({}, ctx);
									if (switched.primaryVault === null) throw migrationFailed();
									primary = switched.primaryVault.vault;
								}

								const { kind: destination } = await lookup.forKey(primary, ctx);
								const rotated = destination === ((await kindOf(source, ctx)) ?? FileVaultKind.name);
								// Read inside the lock, while this request still owns the cutover.
								const recoveryKey =
									destination === FileVaultKind.name
										? await (await ctx.get(VaultRecovery, {})).recoveryKey({}, ctx)
										: null;
								await migration.finish({}, ctx);
								return { destination, rotated, recoveryKey };
							} catch {
								// Custodian diagnostics may contain account details.
								throw migrationFailed();
							}
						},
					),
			};
		},
		{ admit: admitOwner, untraced: true },
	);
}

function labelOf(backend: VaultBackend): string {
	if (backend.kind === FileVaultKind.name) return "File vault";
	return backend.migration?.label.trim().slice(0, 200) || backend.kind;
}

function positionOf(state: VaultSelection | null): VaultPosition | null {
	if (state?.primaryVault == null) return null;
	const { vault: primary } = state.primaryVault;
	const { activeMigration } = state;
	if (activeMigration === null) return { kind: "idle", primary };
	return "target" in activeMigration
		? { kind: "preparing", primary, target: activeMigration.target.vault }
		: { kind: "transferring", primary, source: activeMigration.source.vault };
}

/** Resolves one row per thing with a committed binding, without reading ciphertext or keys. */
async function savedThings(
	values: Reference<typeof EncryptedValueStore>,
	records: Reference<typeof ThingRecords>,
	context: Context,
): Promise<ThingId[]> {
	const things = new Set<ThingId>();
	let after: string | undefined;
	do {
		const page = await values.bindings.all.page({}, 64, context, after === undefined ? {} : { after });
		const bound = await Promise.all(
			page.items.map(async ({ thing, token }) =>
				!things.has(thing) && (await records.isBound({ owner: SECRETS_OWNER, thing, token }, context))
					? thing
					: null,
			),
		);
		for (const thing of bound) {
			if (thing !== null) things.add(thing);
		}
		after = page.next;
	} while (after !== undefined);
	return [...things];
}

function migrationFailed(): PluginError {
	return new PluginError(secretsPlugin.id("migration-failed"), "secrets: the vault change did not complete", {
		message: messages.message("migrationFailed"),
	});
}
