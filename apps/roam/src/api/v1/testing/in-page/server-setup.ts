// What a component test file's servers start with beside its plugins, where its head names a module saying so:
// `// roam-test: server test/gateway.ts`. The module's `server()` runs in the test process before each start.

import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { TestServerOptions } from "../test-server.ts";

/** What a module named so answers for one server (its export `server`, called anew for each). */
export type ComponentServer = {
	/**
	 * What the server starts with (`testServer`'s options): a supervisor, recorded bases, a shared plugin root. A
	 * `dataDir` of its own holds what counts from its start (`pi.json`): a new folder at each call, one per server, which
	 * `close` removes; a `reset` leaves its `pi.json` as it was at the start.
	 */
	readonly options?: Omit<TestServerOptions, "facets" | "admin">;
	/**
	 * The device policy it starts under, each file's content by its name (`pi.json`): what counts only at a start. One a
	 * case writes while it runs is `policyFolder`'s.
	 */
	readonly policy?: Readonly<Record<string, object>>;
	/** The environment while it runs: what a plugin reads as it starts, such as a service's address. */
	readonly env?: Readonly<Record<string, string>>;
	/** Puts back what a case did to it, so that the server serves the next case too; without it each case has its own. */
	reset?(): Promise<void> | void;
	/** Runs once the server closed. */
	close?(): Promise<void> | void;
};

/** A server's setup under way: its options and policy, and its environment set until `close`. */
export type Setup = Omit<ComponentServer, "env" | "close"> & { close(): Promise<void> };

/** The setup of the module at `path` (from the working directory) for one server; none without one. */
export async function setupOf(path: string | undefined): Promise<Setup> {
	if (path === undefined) return { reset: () => {}, close: async () => {} };
	const module = (await import(pathToFileURL(resolve(path)).href)) as {
		readonly server?: () => Promise<ComponentServer> | ComponentServer;
	};
	if (module.server === undefined)
		throw new Error(`${path} exports no \`server\`: what the file's servers start with`);
	const { env = {}, close, ...rest } = await module.server();
	const before = Object.keys(env).map((name) => [name, process.env[name]] as const);
	Object.assign(process.env, env);
	return {
		...rest,
		close: async () => {
			for (const [name, value] of before)
				if (value === undefined) delete process.env[name];
				else process.env[name] = value;
			await close?.();
		},
	};
}
