// Following the environment variables of the logins the import made from them (`EnvFollow`): their variables are
// followed in the login shell (the shell environment plugin's `ShellEnv`), from the server's start on and again after
// an import made logins (`refresh`), and each new value goes to the providers plugin (`EnvLogins.keyChanged`), which
// replaces the key of the logins still following it. A refresh hands each followed variable's last value again, for a
// login made after it was read (its key read before). A variable no longer set leaves their keys as they are, said
// once in the log. A variable stays followed until the server stops even when no login follows it any more: its new
// values then change nothing. Variables the login shell can't follow any more (its watch failed) are handed on as not
// followed (`EnvLogins.notFollowed`), again at each refresh; they stay so until the server starts again. Values stay in
// this object's memory and are handed on, never logged.

import { BACKGROUND_CONTEXT, type Context, type FacetHost, type P4Principal } from "@earendil-works/p4/v1";
import { EnvLogins } from "@earendil-works/p4/v1/server/providers";
import { ShellEnv } from "@earendil-works/p4/v1/server/shell-env";
import { ENV_FOLLOWER, EnvFollow } from "./own.server.ts";

/** Serves `EnvFollow` on `host`. */
export function serveEnvFollow(host: FacetHost<P4Principal>): void {
	host.serve(
		EnvFollow,
		(_params, self) => {
			const logins = self.get(EnvLogins, {});
			const shell = self.get(ShellEnv, {});
			const followed = new Set<string>();
			/** Each followed variable's last value read, while it is set. */
			const last = new Map<string, string>();
			/** The variables said to be no longer set, each said once until it is set again. */
			const unsetSaid = new Set<string>();
			/** The variables the login shell does not follow any more. */
			const notFollowed = new Set<string>();
			/** Follows `variables` too: the shell is told only when one is new. */
			const followMore = async (variables: readonly string[], context: Context) => {
				const before = followed.size;
				for (const variable of variables) followed.add(variable);
				if (followed.size > before) await shell.follow({ follower: ENV_FOLLOWER, names: [...followed] }, context);
			};
			/**
			 * Follows every variable a login follows, handing each one's last value to its logins again, and those not
			 * followed.
			 */
			const refresh = async (context: Context) => {
				const variables = await logins.variables({}, context);
				await followMore(variables, context);
				for (const variable of variables) {
					const key = last.get(variable);
					if (key !== undefined) await logins.keyChanged({ variable, key }, context);
				}
				if (notFollowed.size > 0) await logins.notFollowed({ variables: [...notFollowed] }, context);
			};
			self.open(
				(context) => refresh(context),
				async () => {
					await shell.follow({ follower: ENV_FOLLOWER, names: [] }, BACKGROUND_CONTEXT).catch(() => {});
				},
			);
			return {
				refresh: async (_args, ctx) => {
					await refresh(ctx);
					return null;
				},
				changed: async ({ variable, value }, ctx) => {
					if (value === null || value === "") {
						last.delete(variable);
						if (!unsetSaid.has(variable)) {
							console.info(
								`${new Date().toISOString()} login-import: ${variable} is not set in the login shell; its logins keep their last key`,
							);
						}
						unsetSaid.add(variable);
						return null;
					}
					unsetSaid.delete(variable);
					last.set(variable, value);
					await logins.keyChanged({ variable, key: value }, ctx);
					return null;
				},
				notFollowed: async ({ variables }, ctx) => {
					for (const variable of variables) notFollowed.add(variable);
					await logins.notFollowed({ variables: [...notFollowed] }, ctx);
					return null;
				},
			};
		},
		// Its arguments hold values of the person's environment.
		{ untraced: true },
	);
}
