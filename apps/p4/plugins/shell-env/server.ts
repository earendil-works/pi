// The shell environment plugin on the server: `ShellEnv` and its followers' registry.
// One watch follows the union of the entries' names, started with the first name and ended with the last. A name no
// entry follows is forgotten with its value, so following it again starts from a fresh read. An entry that
// replaces another (its plugin reloaded) is a new subscriber: told every value already read, and nothing more goes to
// the one it replaced. A read that failed while watching tells every entry that its names are not followed and
// forgets the values read, so an entry added or replaced meanwhile is told the same, never an older value; the next
// good read tells every value again, then that they are followed. A stopped watch tells every entry, also later ones,
// that its names are not followed, forgets the values, and starts again only when the object does. Served untraced:
// its answers are values of the person's environment.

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
			/** Whether the last read failed while watching: nothing is followed until a read succeeds. */
			let unread = false;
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
			/** No value read is good any more: forgotten, and every entry told none of its names is followed. */
			const notFollowed = () => {
				known.clear();
				for (const [follower, subscription] of subscriptions) {
					void tellNotFollowed(follower, subscription, [...subscription.names]);
				}
			};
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
					unread: () => {
						unread = true;
						notFollowed();
					},
					resumed: () => {
						unread = false;
						for (const [follower, subscription] of subscriptions)
							void tellNotFollowed(follower, subscription, []);
					},
					stopped: () => {
						stopped = true;
						watch = undefined;
						notFollowed();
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
				if ((stopped || unread) && [...subscription.names].some((name) => !before.has(name))) {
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
					// Whether its names are followed, as a new subscriber hears it: all of them, or none while the watch is
					// stopped or its last read failed.
					void tellNotFollowed(follower, subscription, stopped || unread ? [...entry.names.value] : []);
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
