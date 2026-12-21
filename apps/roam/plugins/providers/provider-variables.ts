// The login shell's variables the model providers' keys and headers read (`serveProviderVariables`): one follower of
// the shell environment plugin whose names are the union of what reads one: owners' key values and owners' header
// values (each a keyed read of the store, followed), and the keys and provider headers of the models.json entries in
// force (the keeper's declarations, read in the newest state).
//
// Each name has a state: `pending` from when it is named until it is read, `present` (its value, memory only),
// `missing` (unset or empty), `stopped` (the shell environment plugin said its changes can't be read now: that wins
// over any value until it tells a value again after a fresh read). A request's `read` waits while a name it needs is
// pending; the wait ends on a value, a stop, the name's withdrawal (then missing) or the caller's context ending.
// Values stay in this object's memory, never logged.

import { contribute, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { type ConfigState, configFile, type KeptDeclaration } from "@earendil-works/pi-roam/v1/server";
import { ShellVariableFollowers } from "@earendil-works/pi-roam/v1/server/shell-env";
import { parseConfigValue, variablesOf } from "./config-value.ts";
import { ModelsFile } from "./models-file.ts";
import type { ModelsFileValue } from "./models-file-schema.ts";
import { ModelProviderStore, ModelsKeeper, ProviderVariables } from "./own.server.ts";
import { providersPlugin } from "./plugin.ts";

/** The providers plugin as a follower of the login shell's variables. */
export const VARIABLES_FOLLOWER = providersPlugin.id("variables");

/** A followed variable's state (see the file's head). */
type VariableState =
	| { readonly kind: "pending" }
	| { readonly kind: "present"; readonly value: string }
	| { readonly kind: "missing" }
	| { readonly kind: "stopped" };

/** What `read` answers: the values of the names present, the names missing and the names stopped. */
type ReadAnswer = { values: Record<string, string>; missing: string[]; stopped: string[] };

/** Serves `ProviderVariables` on `host`, followed for the server's life. */
export function serveProviderVariables(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		ProviderVariables,
		(_params, self) => {
			const store = self.get(ModelProviderStore, {});
			// Each read whole: a Pi's logins and configurations are few.
			const keyValues = self.list("key-values", [[store.rows.keyValues, {}]]).value;
			const withValues = self.list("header-values", [[store.configs.withValues, {}]]).value;
			const keeper = self.get(ModelsKeeper, {});
			const file = self.follow(configFile(self, ModelsFile).attach);
			const states = new Map<string, VariableState>();
			/** Called at every change of `states`: each waiting `read` looks again. */
			const waiters = new Set<() => void>();
			const changedStates = () => {
				for (const wake of waiters) wake();
			};
			const names = self.derive(
				[keyValues, withValues, keeper.declarations, file],
				([keys, configs, declarations, state]) => {
					const all = new Set<string>();
					for (const text of fileValues(declarations, state)) {
						for (const name of variablesOf(parseConfigValue(text))) all.add(name);
					}
					for (const { keyVariables } of keys.rows) for (const name of keyVariables) all.add(name);
					for (const { headers } of configs.rows) {
						for (const header of headers) {
							if (header.kind !== "config-value") continue;
							for (const name of variablesOf(parseConfigValue(header.value))) all.add(name);
						}
					}
					return [...all].sort();
				},
			);
			// A name newly followed is pending until read; one no longer followed forgets its state.
			self.on(names, async ({ value }) => {
				const now = new Set(value);
				for (const name of [...states.keys()]) if (!now.has(name)) states.delete(name);
				for (const name of now) if (!states.has(name)) states.set(name, { kind: "pending" });
				changedStates();
			});
			self.contribute(ShellVariableFollowers, [
				{
					follower: VARIABLES_FOLLOWER,
					names,
					// A value or a stop may come before this object's own watch of `names` saw the name: it is kept, and
					// that watch keeps a state a name has.
					changed: async (variable, value) => {
						states.set(
							variable,
							value === undefined || value === "" ? { kind: "missing" } : { kind: "present", value },
						);
						changedStates();
					},
					notFollowed: async (variables) => {
						// The listed ones are stopped; one stopped before and not listed now waits for a fresh read.
						const listed = new Set(variables);
						for (const [name, state] of states) {
							if (state.kind === "stopped" && !listed.has(name)) states.set(name, { kind: "pending" });
						}
						for (const name of listed) states.set(name, { kind: "stopped" });
						changedStates();
					},
				},
			]);
			/**
			 * `names`' answer now, or `undefined` while one of them is pending or not named yet; one named during the wait
			 * (`seen`) and no longer named was withdrawn: missing.
			 */
			const answer = (wanted: readonly string[], seen: Set<string>): ReadAnswer | undefined => {
				const found: ReadAnswer = { values: {}, missing: [], stopped: [] };
				// Every name is looked at, also after one still pending: each named now counts as seen, so its later
				// withdrawal ends the wait as missing.
				let waiting = false;
				for (const name of wanted) {
					const state = states.get(name);
					if (state !== undefined) seen.add(name);
					else if (seen.has(name)) {
						found.missing.push(name);
						continue;
					}
					if (state === undefined || state.kind === "pending") waiting = true;
					else if (state.kind === "present") found.values[name] = state.value;
					else if (state.kind === "missing") found.missing.push(name);
					else found.stopped.push(name);
				}
				return waiting ? undefined : found;
			};
			return {
				read: async ({ names: wanted }, ctx) => {
					const seen = new Set<string>();
					const now = answer(wanted, seen);
					if (now !== undefined) return now;
					// A name not named yet (its key value committed a moment ago) waits too: it is named once the store's
					// query moves. The caller's budget bounds the wait; a name withdrawn meanwhile ends it.
					const signal = ctx.abortSignal;
					return new Promise<ReadAnswer>((resolve, reject) => {
						const done = () => {
							waiters.delete(wake);
							signal?.removeEventListener("abort", aborted);
						};
						const wake = () => {
							const found = answer(wanted, seen);
							if (found === undefined) return;
							done();
							resolve(found);
						};
						const aborted = () => {
							done();
							reject(signal?.reason);
						};
						waiters.add(wake);
						signal?.addEventListener("abort", aborted, { once: true });
						if (signal?.aborted === true) aborted();
					});
				},
			};
		},
		{ untraced: true },
	);
	// Followed for the server's life, not only while a request reads it.
	contribute(host, providersPlugin.id("variables-held"), (self) => void self.get(ProviderVariables, {}));
}

/**
 * The texts the models.json entries in force (`declarations`, each read at its layer in `state`) resolve per request:
 * each one's key and provider headers (a model's headers are plain by rule).
 */
function* fileValues(
	declarations: readonly KeptDeclaration[],
	state: ConfigState<ModelsFileValue, ModelsFileValue>,
): Generator<string> {
	for (const { layer, key } of declarations) {
		if (layer !== "admin" && layer !== "pi") continue;
		const read = state.layers[layer];
		if (read.kind !== "read" || !Object.hasOwn(read.value.providers, key)) continue;
		// Checked against pi's entry (`checkConfig`) before it was declared: a key and headers are strings.
		const entry = read.value.providers[key] as {
			readonly apiKey?: string;
			readonly headers?: Record<string, string>;
		};
		if (entry.apiKey !== undefined) yield entry.apiKey;
		for (const value of Object.values(entry.headers ?? {})) yield value;
	}
}
