// Following the environment variables model providers' keys come from (`serveEnvFollow`): the providers plugin is a
// follower of the shell environment plugin (`ShellVariableFollowers`) whose names are exactly the variables of its rows
// that follow one, read whole and live from the store (`rows.following`): a login made from a variable is followed from
// its commit on, whoever made it and whatever became of the request; the last login of a variable removed or signed in
// again stops it. The shell environment plugin follows those names itself, and starts over with this follower when it
// is replaced (a reload of this plugin: every value already read comes again) or when it starts anew itself.
//
// A new value goes to every login following its variable (`keyChanged`, which replaces only a key that differs); so
// does the last value read, again, whenever the rows following a variable gain one (a login made from a card that read
// an older value takes the latest). A value that failed for some login (the vault failed) is tried again a few times
// (`handKey`) while it is still the variable's latest of this following; a variable no longer followed forgets its
// value and stops its tries, so following it again waits for a fresh read. A variable no longer set leaves their keys
// as they are, said once in the log. Which variables are not followed now is the store's (`setNotFollowed`, for the
// logins' `source`), as the shell environment plugin says. Values stay in this object's memory and the store, never
// logged.

import { type Context, contribute, type FacetHost, type P4Principal, reportError, sleep } from "@earendil-works/p4/v1";
import { ShellVariableFollowers } from "@earendil-works/p4/v1/server/shell-env";
import { ModelProviderStore } from "./own.server.ts";
import { providersPlugin } from "./plugin.ts";

/** The providers plugin as a follower of the login shell's variables. */
export const ENV_FOLLOWER = providersPlugin.id("env-follow");

/** How long a value that failed for some login waits before each next try. */
export const RETRY_MS = [1_000, 5_000, 30_000] as const;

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

/** Follows the variables the model providers' rows follow, on `host`. */
export function serveEnvFollow(host: FacetHost<P4Principal>): void {
	contribute(host, providersPlugin.id("env-follow"), (self) => {
		const store = self.get(ModelProviderStore, {});
		// Read whole: a Pi's logins are few.
		const following = self.list("following", [[store.rows.following, {}]]).value;
		/** Each followed variable's providers, by variable, as the rows last said. */
		let providers = new Map<string, ReadonlySet<string>>();
		/** Each followed variable's last value read, while it is set and followed. */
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
		self.contribute(ShellVariableFollowers, [
			{
				follower: ENV_FOLLOWER,
				names: self.derive([following], ([{ rows }]) => [
					...new Set(rows.flatMap(({ source }) => (source.kind === "env" ? [source.variable] : []))),
				]),
				changed: async (variable, value, ctx) => {
					// A value for a variable no row follows now (its last login just went) is no value to keep.
					const followed = following.value.rows.some(
						({ source }) => source.kind === "env" && source.variable === variable,
					);
					if (!followed) return;
					if (value === undefined || value === "") {
						last.delete(variable);
						if (!unsetSaid.has(variable)) {
							console.info(
								`providers: ${variable} is not set in the login shell; its logins keep their last key`,
							);
						}
						unsetSaid.add(variable);
						return;
					}
					unsetSaid.delete(variable);
					last.set(variable, value);
					await hand(variable, value, ctx);
				},
				notFollowed: async (variables, ctx) => {
					await store.setNotFollowed({ variables: [...variables] }, ctx);
				},
			},
		]);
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
	});
}
