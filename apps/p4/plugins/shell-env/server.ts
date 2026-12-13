// The shell environment plugin on the server: `ShellEnv` and its followers' registry (`contract.server.ts`). A read
// runs the login shell for the names asked (`login-shell-env.ts`). The variables every follower follows are followed
// together by one watch (`env-watch.ts`), started with the first and ended with the last (and with the object: a
// reload, the server's end); each value it reads is told to the followers of that variable, and to a follower that
// starts following a variable already read. A watch that stopped (it failed again after starting over) tells every
// follower its variables are not followed; until the object ends no watch starts again, and a follower following more
// is told the same. Each start of the object has a new `instance`, so followers follow again after a reload. Served
// untraced: its answers are values of the person's environment.

import { randomUUID } from "node:crypto";
import {
	type Ctx,
	defineFacet,
	type FacetHost,
	keyedEntries,
	type P4Principal,
	reportError,
	untilAborted,
} from "@earendil-works/p4/v1";
import { ShellEnv, type ShellVariableFollower, ShellVariableFollowers } from "./contract.server.ts";
import { EnvWatch, systemWatchDeps, type WatchDeps } from "./env-watch.ts";
import { type ShellSetup, shellValues, systemShellSetup } from "./login-shell-env.ts";

export default defineFacet((host) => {
	serveShellEnv(host, systemShellSetup, systemWatchDeps);
});

/**
 * Serves `ShellEnv` and `ShellVariableFollowers` on `host`: reads with the shell `setup` answers at each read, follows
 * through a watch on what `deps` answers when the first variable is followed.
 */
export function serveShellEnv(host: FacetHost<P4Principal>, setup: () => ShellSetup, deps: () => WatchDeps): void {
	host.serve(ShellVariableFollowers, {
		compose: (table, { report }) =>
			keyedEntries(table, (followers) => Object.fromEntries(followers.map((one) => [one.follower, one])), report),
	});
	host.serve(
		ShellEnv,
		(_params, self) => {
			const registry = self.registry(ShellVariableFollowers);
			/** The variables each follower follows, by follower. */
			const followers = new Map<string, ReadonlySet<string>>();
			/** Each followed variable's value as last read (`undefined`: not set); a variable not read yet is absent. */
			const known = new Map<string, string | undefined>();
			let watch: EnvWatch | undefined;
			let ended = false;
			/** Whether a watch stopped: nothing is followed until the object ends. */
			let stopped = false;
			/** The object's own context while it is live: what followers are told under. */
			const live = Promise.withResolvers<Ctx<P4Principal>>();
			self.onLive(async (ctx) => {
				live.resolve(ctx);
				await untilAborted(ctx).finally(() => {
					ended = true;
					watch?.close();
					watch = undefined;
				});
			});
			/** Tells follower `follower` something (`what`, named `about` in the error report: never a value). */
			const tell = async (
				follower: string,
				what: (entry: ShellVariableFollower, ctx: Ctx<P4Principal>) => Promise<void>,
				about: string,
			) => {
				const ctx = await live.promise;
				const entry = registry.value.get(follower)?.value;
				if (ended || entry === undefined) return;
				try {
					await what(entry, ctx);
				} catch {
					// Nothing of the thrown value: it may hold what the follower did with the value.
					reportError(`shell-env: ${follower} did not take ${about}`, "its follower failed", ctx);
				}
			};
			/** Tells follower `follower` variable `name`'s value. */
			const tellValue = (follower: string, name: string, value: string | undefined) =>
				tell(follower, (entry, ctx) => entry.changed(name, value, ctx), `${name}'s change`);
			/** Tells follower `follower` that `names` are not followed. */
			const tellNotFollowed = (follower: string, names: readonly string[]) =>
				tell(follower, (entry, ctx) => entry.notFollowed(names, ctx), "that its variables are not followed");
			/** Follows every follower's variables; a watch with the first, none after the last. */
			const refollow = () => {
				if (ended || stopped) return;
				const names = new Set([...followers.values()].flatMap((followed) => [...followed]));
				for (const name of [...known.keys()]) if (!names.has(name)) known.delete(name);
				if (names.size === 0) {
					watch?.close();
					watch = undefined;
					return;
				}
				watch ??= new EnvWatch(deps(), {
					changed: (name, value) => {
						known.set(name, value);
						for (const [follower, followed] of followers)
							if (followed.has(name)) void tellValue(follower, name, value);
					},
					stopped: () => {
						stopped = true;
						watch = undefined;
						for (const [follower, followed] of followers) void tellNotFollowed(follower, [...followed]);
					},
				});
				watch.follow(names);
			};
			return {
				// Made anew with each start of this object: its followers follow again when it changes.
				instance: self.derive([self.writable<string>(randomUUID())], ([id]) => id),
				read: async ({ names }) => Object.fromEntries(await shellValues(new Set(names), setup())),
				follow: async ({ follower, names }) => {
					const before = followers.get(follower);
					const now = new Set(names);
					if (now.size === 0) followers.delete(follower);
					else followers.set(follower, now);
					for (const name of now) {
						if (before?.has(name) !== true && known.has(name)) void tellValue(follower, name, known.get(name));
					}
					if (stopped && now.size > 0) void tellNotFollowed(follower, [...now]);
					refollow();
					return null;
				},
			};
		},
		{ untraced: true },
	);
}
