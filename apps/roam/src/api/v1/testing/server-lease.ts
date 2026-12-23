// A case's use of a test server that may serve the next case too: the server a page test's `openPage` hands out
// (`kept-servers.ts`) and a component test's own code gets (`in-page/case-server.ts`). It does what the server does until
// it ends; from then on each use is refused with the case's name, whatever still runs of the case (its port and paths
// stay readable). What the case made on the server is not its matter: the baseline proves that gone (`baseline.ts`).

import type { Context } from "@earendil-works/chord/context";
import type { Host, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import type { TestServer } from "./test-server.ts";

export class ServerLease {
	/** The server as the case has it. */
	readonly server: TestServer;
	readonly #name: string;
	readonly #clients: Host<PiRoamPrincipal>[] = [];
	readonly #references = new Set<{ release(): void }>();
	/** How many asks of the case the server still works on. */
	#asks = 0;
	#ended = false;
	/** Why the server can serve no other case; `undefined`: nothing the case did with the lease says so. */
	spent: string | undefined;

	/** The case `name`'s lease of `base`. */
	constructor(base: TestServer, name: string) {
		this.#name = name;
		const spending =
			<A extends unknown[], R>(why: string, call: (...args: A) => R) =>
			(...args: A): R => {
				this.spent ??= why;
				return call(...args);
			};
		this.server = this.#guarded("server", {
			...base,
			host: this.#host(base.host),
			client: async (...args: Parameters<TestServer["client"]>) => {
				const client = await this.#asked(() => base.client(...args));
				// Come too late, it is nobody's: the server closes, its clients with it.
				this.check("server.client");
				this.#clients.push(client);
				return client;
			},
			// It signs in whoever holds it until the server stops.
			token: spending("it gave out a token", base.token),
			apply: spending("it applied", base.apply),
			restart: spending("it restarted", base.restart),
			stop: spending("it was stopped", base.stop),
			close: spending("it was closed", base.close),
		});
	}

	/** Closes the clients the case opened. */
	async closeClients(context: Context): Promise<void> {
		for (const client of this.#clients.splice(0)) await client.close(context);
	}

	/** Ends it: what the case still holds of the server is let go of, any use from here on refused. */
	end(): void {
		if (this.#ended) return;
		this.#ended = true;
		if (this.#asks > 0) this.spent ??= "its case's code was still at work on it";
		for (const reference of this.#references) reference.release();
		this.#references.clear();
	}

	/** Refuses `what` once the case ended. */
	check(what: string): void {
		if (this.#ended) throw new Error(`${what}: the case "${this.#name}" has ended`);
	}

	/** `base`, its references released with this lease. */
	#host(base: Host<PiRoamPrincipal>): Host<PiRoamPrincipal> {
		const kept = <R extends { release(): void }>(reference: R): R => {
			if (this.#ended) reference.release();
			this.check("server.host.get");
			this.#references.add(reference);
			return reference;
		};
		const own: Pick<Host<PiRoamPrincipal>, "get" | "hold" | "root"> = {
			get: async (...args: Parameters<typeof base.get>) => kept(await this.#asked(() => base.get(...args))) as never,
			hold: (...args: Parameters<typeof base.hold>) => kept(base.hold(...args)) as never,
			root: (...args) => this.#asked(() => base.root(...args)),
		};
		return this.#guarded("server.host", base, own);
	}

	/** `ask`'s answer; under way until then, for `end`. */
	async #asked<T>(ask: () => Promise<T>): Promise<T> {
		this.#asks += 1;
		try {
			return await ask();
		} finally {
			this.#asks -= 1;
		}
	}

	/** `target` with the methods `own` in place of its own, each object and method refused once the lease ended. */
	#guarded<T extends object>(name: string, target: T, own: Partial<T> = {}): T {
		const methods = new Map<PropertyKey, unknown>();
		return new Proxy(target, {
			get: (_target, key) => {
				const what = `${name}.${String(key)}`;
				const value: unknown = Reflect.get(Object.hasOwn(own, key) ? own : target, key);
				// A port or a path is a word about the server, no hold on it.
				if (typeof value === "object" && value !== null) this.check(what);
				if (typeof value !== "function") return value;
				let method = methods.get(key);
				if (method === undefined) {
					method = (...args: unknown[]): unknown => {
						this.check(what);
						return value.apply(target, args);
					};
					methods.set(key, method);
				}
				return method;
			},
		});
	}
}
