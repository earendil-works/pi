// A stand-in for the shell environment plugin in the providers plugin's tests: it serves `ShellEnv` and
// `ShellVariableFollowers` as that plugin does, over variables the test sets instead of a login shell. Each start of
// the object (a reload of the plugin) follows nothing and has a new `instance`; a read answers what is set; a follower
// is told a variable's value when it starts following it and at each `set`, as the plugin tells it after a read; `stop`
// tells each follower its variables are not followed, as the plugin does when its watch failed twice.

import { randomUUID } from "node:crypto";
import {
	type Ctx,
	defineFacet,
	keyedEntries,
	type P4Principal,
	type PluginFacet,
	untilAborted,
} from "@earendil-works/p4/v1";
import { ShellEnv, ShellVariableFollowers } from "@earendil-works/p4/v1/server/shell-env";

/** The stand-in: its facet, what is set, what each follower follows, and `set`, a change of the shell's variables. */
export type ShellStandIn = {
	readonly plugin: PluginFacet<P4Principal>;
	readonly held: Map<string, string>;
	readonly followed: Map<string, readonly string[]>;
	/** Sets variable `name` to `value` (`undefined`: unsets it) and tells its followers; settles once they took it. */
	set(name: string, value: string | undefined): Promise<void>;
	/** Tells each follower its variables are not followed; settles once they took it. */
	stop(): Promise<void>;
};

/** A new stand-in, nothing set. */
export function shellStandIn(): ShellStandIn {
	const held = new Map<string, string>();
	const followed = new Map<string, readonly string[]>();
	let tell: ((name: string) => Promise<void>) | undefined;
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
			const live = Promise.withResolvers<Ctx<P4Principal>>();
			self.onLive(async (ctx) => {
				live.resolve(ctx);
				await untilAborted(ctx);
			});
			const tellOne = async (follower: string, name: string) => {
				const ctx = await live.promise;
				await registry.value.get(follower)?.value.changed(name, held.get(name), ctx);
			};
			tell = async (name) => {
				for (const [follower, names] of followed) if (names.includes(name)) await tellOne(follower, name);
			};
			stop = async () => {
				const ctx = await live.promise;
				for (const [follower, names] of followed) await registry.value.get(follower)?.value.notFollowed(names, ctx);
			};
			return {
				instance: self.derive([self.writable<string>(randomUUID())], ([id]) => id),
				read: async ({ names }) =>
					Object.fromEntries(names.filter((name) => held.has(name)).map((name) => [name, held.get(name)!])),
				follow: async ({ follower, names }) => {
					const before = followed.get(follower) ?? [];
					if (names.length === 0) followed.delete(follower);
					else followed.set(follower, names);
					for (const name of names) if (!before.includes(name)) void tellOne(follower, name).catch(() => {});
					return null;
				},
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
	};
}
