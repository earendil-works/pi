// The registration's cases' world (`remote.test.ts`, `remote-link.test.ts`, `remote-http.test.ts`,
// `remote-socket.test.ts`, `remote-identities.test.ts`): a fake relay (`fake-relay.ts`) as the Pi's gateway, with the
// shell it expects, and Pi Roam's real server connected to it through the real plugin, with the probe plugin (who
// signed in) and a test plugin of its own (`ECHO_PLUGIN`); with what the cases do there: hold the Radius thing as
// someone, turn remote access on or off, wait for its status, bring it online. Its close asserts the server reported no
// error.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type ThingId,
	until,
	type WithTicks,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner as machineOwner,
	type TestServer,
	type TestServerOptions,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { signInRadius } from "../../../test/radius-stand-in.ts";
import type { RadiusAccessValue } from "../contract.server.ts";
import { RadiusAccount, type RemoteStatus } from "../contract.ts";
import { type FakeRelay, SHELL, startRelay } from "./fake-relay.ts";

const PROBE = fileURLToPath(new URL("../../../test/plugins/probe", import.meta.url));

/** The sign-in provider's route. */
export const SIGN_IN_ROUTE = "/_pi-roam/sign-in/radius/";

/** Its old address, which Radius's shell still opens. */
export const OLD_SIGN_IN_ROUTE = "/_p4/sign-in/radius/";

/**
 * A test plugin: `POST /_test/echo` answers what the request carried, `GET /_test/big?bytes=n` n bytes, `GET
 * /_test/headers` a head of 300 headers, `GET /_pi-roam/invite/test-admit` an admit header of its own (under the join
 * prefix, which a joiner reaches); the socket `/_test/echo` echoes, `bye` closes. All public: they show what the
 * link passes on.
 */
const ECHO_PLUGIN = `import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { Http } from "@earendil-works/pi-roam/v1/server";
export default defineFacet((host) => {
	contribute(host, "relay-echo", (self) => {
		self.contribute(Http, {
			routes: {
				"POST /_test/echo": {
					public: true,
					handler: async (request) => {
						const parts = [];
						for await (const chunk of request.body(8 * 1024 * 1024)) parts.push(chunk);
						const body = Buffer.concat(parts);
						return { kind: "json", value: { bytes: body.length, text: body.length < 1000 ? body.toString() : "",
							origin: request.origin, provenance: request.provenance, cookie: request.headers.get("cookie"),
							forwarded: request.headers.get("x-forwarded-for") } };
					},
				},
				"GET /_test/big": {
					public: true,
					handler: async (request) => {
						const size = Number(request.query.get("bytes"));
						return { kind: "bytes", mime: "application/octet-stream", size,
							read: async (offset, length) => new Uint8Array(Math.max(0, Math.min(length, size - offset))).fill(120) };
					},
				},
				"GET /_pi-roam/invite/test-admit": {
					public: true,
					handler: async () => ({ kind: "json", value: {}, headers: { "x-radius-admit": "forged" } }),
				},
				"GET /_test/headers": {
					public: true,
					handler: async () => ({ kind: "json", value: {},
						headers: Object.fromEntries(Array.from({ length: 300 }, (_, i) => ["x-test-" + i, "v"])) }),
				},
			},
			sockets: {
				"/_test/echo": {
					public: true,
					handler: (socket) => {
						socket.on("message", (data, binary) => {
							if (!binary && String(data) === "bye") socket.close(4000, "bye");
							else socket.send(binary ? data : String(data), { binary });
						});
					},
				},
			},
		});
	});
});
`;

/** The Radius thing as a Manage holder holds it. */
type Managed = WithTicks<typeof RadiusAccount.contract, ["manage"]>;

/** The relay, the server (the one a restart gave, once one did), and what the cases do there. */
export type RemoteWorld = {
	readonly relay: FakeRelay;
	/** The initial sign-in, so a case can count bearer lookups. */
	readonly access: RadiusAccessValue;
	t: TestServer;
	/** Runs `fn` with the world's Radius thing held as `principal` (its owner by default). */
	managing<T>(
		fn: (account: Managed, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
		principal?: PiRoamPrincipal,
	): Promise<T>;
	/** Turns remote access on or off as the owner. */
	setRemote(on: boolean): Promise<null>;
	/** Waits until the Radius thing's remote status passes `done`; the status then. */
	statusUntil(done: (status: RemoteStatus) => boolean, what: string): Promise<RemoteStatus>;
	/** Turns remote access on and waits until the Pi is online. */
	online(): Promise<void>;
	/** Closes the server and the relay; fails if the server reported an error. */
	close(): Promise<void>;
};

/** Starts the relay and a server connected to it, the registration off. */
export async function remoteWorld(options: Pick<TestServerOptions, "leaveOut" | "admin"> = {}): Promise<RemoteWorld> {
	const relay = await startRelay();
	process.env.PI_ROAM_RADIUS_GATEWAY = relay.gateway;
	process.env.PI_ROAM_RADIUS_SHELL = SHELL;
	const root = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-radius-remote-")));
	const echo = join(root, "relay-echo");
	await mkdir(echo);
	await writeFile(join(echo, "package.json"), JSON.stringify({ name: "relay-echo", private: true, type: "module" }));
	await writeFile(
		join(echo, "plugin.json"),
		JSON.stringify({
			name: "relay-echo",
			version: "1.0.0",
			title: "Relay echo",
			description: "Echoes through the relay.",
		}),
	);
	await writeFile(join(echo, "server.ts"), ECHO_PLUGIN);
	const t = await testServer({ ...options, plugins: [PROBE, echo] }, context);
	const world: RemoteWorld = {
		relay,
		access: await signInRadius(t.host, context),
		t,
		managing: (fn, principal) => managing(world.t, fn, principal),
		setRemote: (on) => world.managing((account, ctx) => account.setRemote({ on }, ctx)),
		statusUntil: (done, what) =>
			world.managing((account, ctx) => until(account.remoteStatus, done, within(what, ctx))),
		online: async () => {
			await world.setRemote(true);
			await relay.connected();
			await world.statusUntil((now) => now.status === "online", "online");
		},
		close: async () => {
			// The case's own: what closing the server reports is not.
			const errors = [...world.t.errors];
			try {
				await world.t.close(context);
			} finally {
				await relay.close();
				await rm(root, { recursive: true, force: true });
				delete process.env.PI_ROAM_RADIUS_GATEWAY;
				delete process.env.PI_ROAM_RADIUS_SHELL;
			}
			assert.deepEqual(errors, []);
		},
	};
	return world;
}

/** Runs `fn` with the Radius thing of `server` held as `principal` (its owner by default). */
export async function managing<T>(
	server: TestServer,
	fn: (account: Managed, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
	principal?: PiRoamPrincipal,
): Promise<T> {
	const as = principal ?? (await machineOwner(server, context));
	return server.host.root(
		async (ctx) => {
			const pi = await (await ctx.get(Things, {})).pi({}, ctx);
			const thing: ThingId = await until(
				(await ctx.get(OneThing, { kind: RadiusAccount.name })).thing,
				(id) => id !== "",
				within("the Radius thing", ctx),
			);
			const managed = withTicks(await ctx.get(RadiusAccount.contract, { workspace: pi, thing }), "manage");
			if (managed === undefined) throw new Error("test: no Manage on the Radius thing");
			return fn(managed, ctx);
		},
		context,
		{ principal: as },
	);
}

/** The server id a connect attempt names. */
export function serverOf(url: URL): string {
	return url.pathname.split("/")[3]!;
}
