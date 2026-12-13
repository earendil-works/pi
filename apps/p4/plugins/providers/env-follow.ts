// Following the environment variables model providers' keys come from (`serveEnvFollow`): the providers plugin is the
// shell environment plugin's follower (`ShellVariableFollowers`, `ShellEnv.follow`) of exactly the variables its rows
// follow (`ModelProviderStore.variables`, live): a login made from a variable is followed from its commit on, whoever
// made it; the last login of a variable removed or signed in again stops it. It follows again whenever that set changes
// and whenever the shell environment object starts anew (`ShellEnv.instance`: a reload of that plugin follows nothing),
// and then hands each followed variable's last value again, for a login made after it was read. A new value goes to the
// logins following it (`keyChanged`); one that failed for some login (the vault failed) is tried again a few times,
// then again at the next change of the followed set; a newer value replaces it. A variable no longer set leaves their
// keys as they are, said once in the log. Variables whose watch failed are kept in the store (`setNotFollowed`, for the
// logins' `source`), cleared when a new shell environment object follows them. Values stay in this object's memory and
// the store, never logged.

import { type Context, contribute, type FacetHost, type P4Principal, reportError, sleep } from "@earendil-works/p4/v1";
import { ShellEnv, ShellVariableFollowers } from "@earendil-works/p4/v1/server/shell-env";
import { ModelProviderStore } from "./own.server.ts";
import { providersPlugin } from "./plugin.ts";

/** The providers plugin as a follower of the login shell's variables. */
export const ENV_FOLLOWER = providersPlugin.id("env-logins");

/** How long a value that failed for some login waits before each next try. */
const RETRY_MS = [1_000, 5_000, 30_000] as const;

/** Follows the variables the model providers' rows follow, on `host`. */
export function serveEnvFollow(host: FacetHost<P4Principal>): void {
	contribute(host, providersPlugin.id("env-follow"), (self) => {
		const store = self.get(ModelProviderStore, {});
		const shell = self.get(ShellEnv, {});
		/** Each followed variable's last value read, while it is set. */
		const last = new Map<string, string>();
		/** The variables said to be no longer set, each said once until it is set again. */
		const unsetSaid = new Set<string>();
		/** Hands `key`, `variable`'s value, to its logins; tries again while some failed and it is still the last. */
		const hand = async (variable: string, key: string, context: Context) => {
			for (let attempt = 0; ; attempt++) {
				const { failed } = await store.keyChanged({ variable, key }, context);
				const wait = RETRY_MS[attempt];
				if (!failed || wait === undefined) return;
				await sleep(wait, context);
				if (last.get(variable) !== key) return;
			}
		};
		self.contribute(ShellVariableFollowers, [
			{
				follower: ENV_FOLLOWER,
				changed: async (variable, value, ctx) => {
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
		// Both change together only at a start: the set followed, and which shell environment object follows it.
		const wanted = self.derive([store.variables, shell.instance], ([variables, instance]) => ({
			variables,
			instance,
		}));
		/** The shell environment object followed with last: a new one follows anew, so nothing is "not followed". */
		let following: string | undefined;
		self.on(wanted, async ({ value: { variables, instance } }, ctx) => {
			if (instance !== following) {
				following = instance;
				await store.setNotFollowed({ variables: [] }, ctx);
			}
			try {
				await shell.follow({ follower: ENV_FOLLOWER, names: variables }, ctx);
			} catch (error) {
				// The next change of either source follows again.
				reportError("providers: the logins' variables could not be followed", error, ctx);
				return;
			}
			for (const variable of variables) {
				const key = last.get(variable);
				// Not awaited: a retry's wait holds no later change of the set.
				if (key !== undefined) void hand(variable, key, ctx).catch(() => {});
			}
		});
	});
}
