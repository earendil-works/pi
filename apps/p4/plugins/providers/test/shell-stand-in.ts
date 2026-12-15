// A stand-in for the shell environment plugin in the providers plugin's tests: it serves `ShellEnv` and
// `ShellVariableFollowers` as that plugin does, over variables the test sets instead of a login shell. Each registry
// entry is a subscriber of the names it says, live: one that comes or is replaced (its plugin reloaded) is told it is
// followed (no names not followed) and the value of each of its names (`undefined`: not set), and so is an entry at
// each name it adds; `set` tells a variable's value to the entries following it, as the plugin does after a read; `stop` tells each
// its names are not followed, as the plugin does when its watch failed twice; `pause` holds what it would tell until
// `resume` (a shell still reading). A reload of the stand-in starts over.

import {
	type Ctx,
	defineFacet,
	keyedEntries,
	type NativeWatchable,
	type P4Principal,
	type PluginFacet,
	type TableItem,
	untilAborted,
} from "@earendil-works/p4/v1";
import { ShellEnv, type ShellVariableFollower, ShellVariableFollowers } from "@earendil-works/p4/v1/server/shell-env";

/** The stand-in: its facet, what is set, what each follower follows, and `set`, a change of the shell's variables. */
export type ShellStandIn = {
	readonly plugin: PluginFacet<P4Principal>;
	readonly held: Map<string, string>;
	readonly followed: Map<string, readonly string[]>;
	/** Sets variable `name` to `value` (`undefined`: unsets it) and tells its followers; settles once they took it. */
	set(name: string, value: string | undefined): Promise<void>;
	/** Tells each follower its variables are not followed; settles once they took it. */
	stop(): Promise<void>;
	/** Holds every value it would tell from now on (as a shell that takes a while to read), until `resume`. */
	pause(): void;
	/** Tells the values held since `pause`, in order; settles once they were told. */
	resume(): Promise<void>;
};

/** One subscriber: its entry and the watch of its names. */
type Subscriber = {
	readonly entry: ShellVariableFollower;
	readonly handle: Awaited<ReturnType<NativeWatchable<readonly string[]>["watch"]>>;
};

/** A new stand-in, nothing set. */
export function shellStandIn(): ShellStandIn {
	const held = new Map<string, string>();
	const followed = new Map<string, readonly string[]>();
	let tell: ((name: string) => Promise<void>) | undefined;
	/** The tells held while paused (`undefined`: not paused). */
	let paused: (() => Promise<void>)[] | undefined;
	let stop: (() => Promise<void>) | undefined;
	const facet = defineFacet((host) => {
		host.serve(ShellVariableFollowers, {
			compose: (table, { report }) =>
				keyedEntries(table, (followers) => Object.fromEntries(followers.map((one) => [one.follower, one])), report),
		});
		host.serve(ShellEnv, (_params, self) => {
			// A new object follows nothing, as the plugin's does after a reload.
			followed.clear();
			const registry = self.registry(ShellVariableFollowers);
			const subscribers = new Map<string, Subscriber>();
			const live = Promise.withResolvers<Ctx<P4Principal>>();
			self.onLive(async (ctx) => {
				live.resolve(ctx);
				await untilAborted(ctx);
			});
			const tellOne = async (subscriber: Subscriber, name: string) => {
				const ctx = await live.promise;
				const told = () => subscriber.entry.changed(name, held.get(name), ctx).catch(() => {});
				if (paused === undefined) await told();
				else paused.push(told);
			};
			/** `follower` follows `names` now: each it adds that is set is told. */
			const follows = (follower: string, subscriber: Subscriber, names: readonly string[]) => {
				const before = followed.get(follower) ?? [];
				followed.set(follower, names);
				// Each read for the first time, set or not, as the plugin's first read tells it.
				for (const name of names) {
					if (!before.includes(name)) void tellOne(subscriber, name);
				}
			};
			const sync = async (table: ReadonlyMap<string, TableItem<ShellVariableFollower>>) => {
				const ctx = await live.promise;
				for (const [follower, subscriber] of subscribers) {
					if (table.get(follower)?.value === subscriber.entry) continue;
					subscribers.delete(follower);
					followed.delete(follower);
					void subscriber.handle.stop();
				}
				for (const [follower, { value: entry }] of table) {
					if (subscribers.has(follower)) continue;
					const handle = await entry.names.watch(ctx);
					const subscriber = { entry, handle };
					subscribers.set(follower, subscriber);
					followed.delete(follower);
					void entry.notFollowed([], ctx).catch(() => {});
					follows(follower, subscriber, handle.value);
					handle.start(async (call) => {
						if (call.kind === "value" && subscribers.get(follower) === subscriber) {
							follows(follower, subscriber, call.value);
						}
					});
				}
			};
			self.on(registry, async ({ value }) => sync(value));
			tell = async (name) => {
				for (const [follower, subscriber] of subscribers) {
					if (followed.get(follower)?.includes(name) === true) await tellOne(subscriber, name);
				}
			};
			stop = async () => {
				const ctx = await live.promise;
				for (const [follower, subscriber] of subscribers) {
					await subscriber.entry.notFollowed(followed.get(follower) ?? [], ctx);
				}
			};
			return {
				read: async ({ names }) =>
					Object.fromEntries(names.filter((name) => held.has(name)).map((name) => [name, held.get(name)!])),
			};
		});
	});
	return {
		plugin: { name: "pi.shell-env", facet },
		held,
		followed,
		set: async (name, value) => {
			if (value === undefined) held.delete(name);
			else held.set(name, value);
			await tell?.(name);
		},
		stop: async () => {
			await stop?.();
		},
		pause: () => {
			paused ??= [];
		},
		resume: async () => {
			const tells = paused ?? [];
			paused = undefined;
			for (const told of tells) await told();
		},
	};
}
