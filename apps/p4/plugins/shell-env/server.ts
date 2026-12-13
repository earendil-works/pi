// The shell environment plugin on the server: `ShellEnv` and its followers' registry (`contract.server.ts`). A read
// runs the login shell for the names asked (`login-shell-env.ts`). The followers are the registry's entries: each entry
// says the names it follows, live (`names`), and the object follows the union of them all by one watch
// (`env-watch.ts`), started with the first name and ended with the last (and with the object: a reload, the server's
// end). An entry that comes or is replaced (its plugin reloaded) is a new subscriber: it is told every value already
// read of its names and whether they are followed, and nothing more goes to the entry it replaced. Each value the watch
// reads goes to the entries following that variable; a name no entry follows any more is forgotten (its value too), so
// following it again starts from a fresh read. A watch that stopped (it failed again after starting over) tells every
// entry its names are not followed, and an entry that comes later too; until the object ends no watch starts again.
// Served untraced: its answers are values of the person's environment.

import {
	type Ctx,
	defineFacet,
	type FacetHost,
	keyedEntries,
	type NativeWatchable,
	type P4Principal,
	reportError,
	type TableItem,
	untilAborted,
} from "@earendil-works/p4/v1";
import { ShellEnv, type ShellVariableFollower, ShellVariableFollowers } from "./contract.server.ts";
import { EnvWatch, systemWatchDeps, type WatchDeps } from "./env-watch.ts";
import { type ShellSetup, shellValues, systemShellSetup } from "./login-shell-env.ts";

export default defineFacet((host) => {
	serveShellEnv(host, systemShellSetup, systemWatchDeps);
});

/** One registry entry following: the entry itself, the names it follows now, and the watch of those names. */
type Subscription = {
	readonly entry: ShellVariableFollower;
	names: ReadonlySet<string>;
	handle: Awaited<ReturnType<NativeWatchable<readonly string[]>["watch"]>> | undefined;
};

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
			/** The entries following, by follower name. */
			const subscriptions = new Map<string, Subscription>();
			/** Each followed variable's value as last read (`undefined`: not set); a variable not read yet is absent. */
			const known = new Map<string, string | undefined>();
			let watch: EnvWatch | undefined;
			let ended = false;
			/** Whether a watch stopped: nothing is followed until the object ends. */
			let stopped = false;
			/** The object's own context while it is live: what entries are told under, and what watches their names. */
			const live = Promise.withResolvers<Ctx<P4Principal>>();
			self.onLive(async (ctx) => {
				live.resolve(ctx);
				await untilAborted(ctx).finally(() => {
					ended = true;
					watch?.close();
					watch = undefined;
					for (const subscription of subscriptions.values()) void subscription.handle?.stop();
				});
			});
			/**
			 * Tells `subscription`'s entry something (`what`, named `about` in the error report: never a value), while it
			 * is still the registry's entry for its name.
			 */
			const tell = async (
				name: string,
				subscription: Subscription,
				what: (entry: ShellVariableFollower, ctx: Ctx<P4Principal>) => Promise<void>,
				about: string,
			) => {
				const ctx = await live.promise;
				if (ended || subscriptions.get(name) !== subscription) return;
				try {
					await what(subscription.entry, ctx);
				} catch {
					// Nothing of the thrown value: it may hold what the follower did with the value.
					reportError(`shell-env: ${name} did not take ${about}`, "its follower failed", ctx);
				}
			};
			const tellValue = (follower: string, subscription: Subscription, name: string, value: string | undefined) =>
				tell(follower, subscription, (entry, ctx) => entry.changed(name, value, ctx), `${name}'s change`);
			const tellNotFollowed = (follower: string, subscription: Subscription, names: readonly string[]) =>
				tell(follower, subscription, (entry, ctx) => entry.notFollowed(names, ctx), "whether it is followed");
			/** Follows the union of every entry's names; a watch with the first, none after the last. */
			const refollow = () => {
				if (ended) return;
				const names = new Set([...subscriptions.values()].flatMap(({ names }) => [...names]));
				// A name nobody follows is forgotten, also once stopped: following it again starts from a fresh read.
				for (const name of [...known.keys()]) if (!names.has(name)) known.delete(name);
				if (stopped) return;
				if (names.size === 0) {
					watch?.close();
					watch = undefined;
					return;
				}
				watch ??= new EnvWatch(deps(), {
					changed: (name, value) => {
						known.set(name, value);
						for (const [follower, subscription] of subscriptions) {
							if (subscription.names.has(name)) void tellValue(follower, subscription, name, value);
						}
					},
					stopped: () => {
						stopped = true;
						watch = undefined;
						for (const [follower, subscription] of subscriptions) {
							void tellNotFollowed(follower, subscription, [...subscription.names]);
						}
					},
				});
				watch.follow(names);
			};
			/** `subscription` follows `names` now: what it newly follows and was read already is told to it at once. */
			const follows = (follower: string, subscription: Subscription, names: readonly string[]) => {
				const before = subscription.names;
				subscription.names = new Set(names);
				for (const name of subscription.names) {
					if (!before.has(name) && known.has(name)) void tellValue(follower, subscription, name, known.get(name));
				}
				if (stopped && [...subscription.names].some((name) => !before.has(name))) {
					void tellNotFollowed(follower, subscription, [...subscription.names]);
				}
				refollow();
			};
			/** Takes the registry's entries: a new or replaced one subscribes anew, one gone is dropped. */
			const sync = async (table: ReadonlyMap<string, TableItem<ShellVariableFollower>>) => {
				const ctx = await live.promise;
				for (const [follower, subscription] of subscriptions) {
					if (table.get(follower)?.value === subscription.entry) continue;
					subscriptions.delete(follower);
					void subscription.handle?.stop();
				}
				for (const [follower, { value: entry }] of table) {
					if (subscriptions.has(follower) || ended) continue;
					const subscription: Subscription = { entry, names: new Set(), handle: undefined };
					subscriptions.set(follower, subscription);
					// Whether its names are followed, as a new subscriber hears it: none stopped, or all of them.
					void tellNotFollowed(follower, subscription, stopped ? [...entry.names.value] : []);
					const handle = await entry.names.watch(ctx);
					if (subscriptions.get(follower) !== subscription) {
						void handle.stop();
						continue;
					}
					subscription.handle = handle;
					follows(follower, subscription, handle.value);
					handle.start(async (call) => {
						if (call.kind === "value" && subscriptions.get(follower) === subscription) {
							follows(follower, subscription, call.value);
						}
					});
				}
				refollow();
			};
			self.on(registry, async ({ value }) => sync(value));
			return {
				read: async ({ names }) => Object.fromEntries(await shellValues(new Set(names), setup())),
			};
		},
		{ untraced: true },
	);
}
