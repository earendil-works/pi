// The login shell's variables the model providers' keys and headers read (`serveProviderVariables`): one follower of
// the shell environment plugin whose names are the union of what the store says reads one: the logins following a
// variable (the login import's), owners' key values and owners' header values (each a keyed read, followed).
//
// Each name has a state: `pending` from when it is named until it is read, `present` (its value, memory only),
// `missing` (unset or empty), `stopped` (the shell environment plugin said its changes can't be read now: that wins
// over any value until it tells a value again after a fresh read). A request's `read` waits while a name it needs is
// pending; the wait ends on a value, a stop, the name's withdrawal (then missing) or the caller's context ending.
//
// The logins following a variable also get its new value as a new key (`keyChanged`), as the login import made them:
// whenever the rows following a variable gain one, the last value read goes to it again (a login made from a card that
// read an older value takes the latest). A value that failed for some login (the vault failed) is tried again a few
// times while it is still the variable's latest of this following; a variable no longer followed by them forgets its
// value and stops its tries, so following it again waits for a fresh read. A variable no longer set leaves those
// logins' keys as they are, said once in the log. Values stay in this object's memory and the store, never logged.

import { type Context, contribute, type FacetHost, type P4Principal, reportError, sleep } from "@earendil-works/p4/v1";
import { ShellVariableFollowers } from "@earendil-works/p4/v1/server/shell-env";
import { parseConfigValue, variablesOf } from "./config-value.ts";
import { ModelProviderStore, ProviderVariables } from "./own.server.ts";
import { providersPlugin } from "./plugin.ts";

/** The providers plugin as a follower of the login shell's variables. */
export const VARIABLES_FOLLOWER = providersPlugin.id("variables");

/** How long a value that failed for some login waits before each next try. */
export const RETRY_MS = [1_000, 5_000, 30_000] as const;

/** A followed variable's state (see the file's head). */
type VariableState =
	| { readonly kind: "pending" }
	| { readonly kind: "present"; readonly value: string }
	| { readonly kind: "missing" }
	| { readonly kind: "stopped" };

/** What `read` answers: the values of the names present, the names missing and the names stopped. */
type ReadAnswer = { values: Record<string, string>; missing: string[]; stopped: string[] };

/**
 * Hands a key with `attempt` until no login failed it (`failed` false), trying again after each of `waits` (through
 * `wait`) while `wanted` holds (it is still the latest value to hand); whether the last attempt left none failed.
 */
export async function handKey(
	attempt: () => Promise<{ readonly failed: boolean }>,
	wanted: () => boolean,
	waits: readonly number[],
	wait: (ms: number) => Promise<void>,
): Promise<boolean> {
	for (const ms of [0, ...waits]) {
		if (ms > 0) {
			await wait(ms);
			if (!wanted()) return false;
		}
		if (!(await attempt()).failed) return true;
	}
	return false;
}

/** Serves `ProviderVariables` on `host`, followed for the server's life. */
export function serveProviderVariables(host: FacetHost<P4Principal>): void {
	host.serve(
		ProviderVariables,
		(_params, self) => {
			const store = self.get(ModelProviderStore, {});
			// Each read whole: a Pi's logins and configurations are few.
			const following = self.list("following", [[store.rows.following, {}]]).value;
			const keyValues = self.list("key-values", [[store.rows.keyValues, {}]]).value;
			const withValues = self.list("header-values", [[store.configs.withValues, {}]]).value;
			const states = new Map<string, VariableState>();
			/** Called at every change of `states`: each waiting `read` looks again. */
			const waiters = new Set<() => void>();
			const changedStates = () => {
				for (const wake of waiters) wake();
			};
			/** Each name the logins following a variable follow, with their providers, as the rows last said. */
			let providers = new Map<string, ReadonlySet<string>>();
			/** Each variable the logins follow: its last value read, while it is set and followed by them. */
			const last = new Map<string, string>();
			/** The variables said to be no longer set, each said once until it is set again. */
			const unsetSaid = new Set<string>();
			/** Hands `key`, `variable`'s value now, to its logins, retrying while it stays the latest. */
			const hand = (variable: string, key: string, context: Context) =>
				handKey(
					() => store.keyChanged({ variable, key }, context),
					() => last.get(variable) === key,
					RETRY_MS,
					(ms) => sleep(ms, context),
				).catch((error: unknown) => {
					reportError(`providers: the logins following ${variable} did not take its value`, error, context);
				});
			const names = self.derive([following, keyValues, withValues], ([logins, keys, configs]) => {
				const all = new Set<string>();
				for (const { source } of logins.rows) if (source.kind === "env") all.add(source.variable);
				for (const { keyVariables } of keys.rows) for (const name of keyVariables) all.add(name);
				for (const { headers } of configs.rows) {
					for (const header of headers) {
						if (header.kind !== "config-value") continue;
						for (const name of variablesOf(parseConfigValue(header.value))) all.add(name);
					}
				}
				return [...all].sort();
			});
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
					changed: async (variable, value, ctx) => {
						states.set(
							variable,
							value === undefined || value === "" ? { kind: "missing" } : { kind: "present", value },
						);
						changedStates();
						await handToLogins(variable, value, ctx);
					},
					notFollowed: async (variables, ctx) => {
						// The listed ones are stopped; one stopped before and not listed now waits for a fresh read.
						const listed = new Set(variables);
						for (const [name, state] of states) {
							if (state.kind === "stopped" && !listed.has(name)) states.set(name, { kind: "pending" });
						}
						for (const name of listed) states.set(name, { kind: "stopped" });
						changedStates();
						await store.setNotFollowed({ variables: [...variables] }, ctx);
					},
				},
			]);
			/** `variable`'s new value for the logins following it (none: it is not one of theirs). */
			const handToLogins = async (variable: string, value: string | undefined, ctx: Context) => {
				if (!providers.has(variable)) return;
				if (value === undefined || value === "") {
					last.delete(variable);
					if (!unsetSaid.has(variable)) {
						console.info(`providers: ${variable} is not set in the login shell; its logins keep their last key`);
					}
					unsetSaid.add(variable);
					return;
				}
				unsetSaid.delete(variable);
				last.set(variable, value);
				await hand(variable, value, ctx);
			};
			// Every change of the rows following a variable: a variable gone forgets its value (a later one is read
			// afresh); one that gained a login hands that login the last value read.
			self.on(following, async ({ value: { rows } }, ctx) => {
				const now = new Map<string, Set<string>>();
				for (const { provider, source } of rows) {
					if (source.kind !== "env") continue;
					const of = now.get(source.variable) ?? new Set<string>();
					of.add(provider);
					now.set(source.variable, of);
				}
				const before = providers;
				providers = now;
				for (const variable of before.keys()) {
					if (now.has(variable)) continue;
					last.delete(variable);
					unsetSaid.delete(variable);
				}
				for (const [variable, of] of now) {
					const key = last.get(variable);
					const gained = [...of].some((provider) => before.get(variable)?.has(provider) !== true);
					// Not awaited: a retry's wait holds no later change of the rows.
					if (key !== undefined && gained) void hand(variable, key, ctx);
				}
			});
			/**
			 * `names`' answer now, or `undefined` while one of them is pending or not named yet; one named during the wait
			 * (`seen`) and no longer named was withdrawn: missing.
			 */
			const answer = (wanted: readonly string[], seen: Set<string>): ReadAnswer | undefined => {
				const found: ReadAnswer = { values: {}, missing: [], stopped: [] };
				for (const name of wanted) {
					const state = states.get(name);
					if (state !== undefined) seen.add(name);
					else if (seen.has(name)) {
						found.missing.push(name);
						continue;
					}
					if (state === undefined || state.kind === "pending") return undefined;
					if (state.kind === "present") found.values[name] = state.value;
					else if (state.kind === "missing") found.missing.push(name);
					else found.stopped.push(name);
				}
				return found;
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
