// A worker's SSH connections (`host-connections.ts`): one per host, kept while the target stays the same; a new
// revision (a change of the host's trust or key) replaces it, the old one closed; a program starts on the host's kept
// connection in the location's folder; a request goes out through the fetch of the host's kept connection, closed with
// it; and a close latches first, so a lookup still waiting when the worker's entry ends opens no connection afterwards.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import type { Connection, openProcess, RemoteExecutionEnv, SshConnectOptions } from "@earendil-works/p4/v1/worker";
import type { MachineProcess } from "@earendil-works/p4/v1/worker/environments";
import { SshHost } from "../contract.ts";
import { type HostConnecting, HostConnections } from "../host-connections.ts";
import type { SshTarget } from "../own.ts";

const BOX = ids.thing("box", SshHost);
const WORKSPACE = ids.workspace("w1");
const LOCATION = { machine: BOX, folder: ids.folder("/home/anna") };
const TARGET: SshTarget = { host: "box", knownHostsFile: "/k", hostKeyAlias: "pi-roam-ssh-box", revision: 1 };

/** A stand-in connection: what it was made with, the connection, and how often it was closed. */
type Made = { readonly options: SshConnectOptions; readonly connection: Connection; closes: number };

/** A program started through the stand-in `openProcess`: the connection it was started on, and its folder. */
type Started = { readonly connection: Connection; readonly cwd: string };

/** A fetch made through the stand-in `connectionFetch`: its connection, the URLs it sent, how often it was closed. */
type Opened = { readonly connection: Connection; readonly sent: string[]; closes: number };

/**
 * Connections made through stand-ins: each lookup answers what `next` gives; `made` records every connection,
 * `started` every program, `opened` every fetch.
 */
function connectingWith(next: () => Promise<SshTarget>): {
	readonly connecting: HostConnecting;
	readonly made: Made[];
	readonly started: Started[];
	readonly opened: Opened[];
} {
	const made: Made[] = [];
	const started: Started[] = [];
	const opened: Opened[] = [];
	const connecting: HostConnecting = {
		lookup: () => next(),
		sshConnection: (options) => {
			// A stand-in: the connections are only made and closed here, never started.
			const connection = { close: () => void entry.closes++ } as unknown as Connection;
			const entry: Made = { options, connection, closes: 0 };
			made.push(entry);
			return { connection, remote: () => undefined };
		},
		piEnvDaemons: () => ({ local: undefined, for: () => undefined }),
		// A stand-in: the environment is only handed back, never used.
		RemoteExecutionEnv: class {
			readonly options: unknown;
			constructor(options: unknown) {
				this.options = options;
			}
		} as unknown as typeof RemoteExecutionEnv,
		openProcess: (async (connection: Connection, { cwd }: { cwd: string }) => {
			started.push({ connection, cwd });
			// A stand-in: the program is only handed back, never used.
			return {} as MachineProcess;
		}) as unknown as typeof openProcess,
		listTerminalProfiles: () => Promise.reject(new Error("test: no shells here")),
		connectionFetch: (connection) => {
			const entry: Opened = { connection, sent: [], closes: 0 };
			opened.push(entry);
			return {
				fetch: async (input: string | URL | Request) => {
					entry.sent.push(String(input));
					return new Response("ok");
				},
				close: () => void entry.closes++,
			};
		},
	};
	return { connecting, made, started, opened };
}

describe("a host's connection on a worker", () => {
	it("is kept while the target stays the same, and replaced when its revision changes", async () => {
		let target = TARGET;
		const { connecting, made } = connectingWith(async () => target);
		const connections = new HostConnections(connecting);
		await connections.env(BOX, WORKSPACE, LOCATION, undefined, context);
		await connections.env(BOX, WORKSPACE, LOCATION, undefined, context);
		assert.equal(made.length, 1, "one connection for the same target");
		target = { ...TARGET, revision: 2 };
		await connections.env(BOX, WORKSPACE, LOCATION, undefined, context);
		assert.deepEqual(
			made.map(({ closes }) => closes),
			[1, 0],
			"a new revision replaces the connection, the old one closed",
		);
		connections.close();
	});
});

describe("a program on a host", () => {
	it("starts on the host's kept connection, in the location's folder", async () => {
		const { connecting, made, started } = connectingWith(async () => TARGET);
		const connections = new HostConnections(connecting);
		await connections.env(BOX, WORKSPACE, LOCATION, undefined, context);
		await connections.process(BOX, WORKSPACE, LOCATION, { argv: ["true"], onStdout: () => {} }, context);
		assert.equal(made.length, 1, "the environment's connection");
		assert.deepEqual(started, [{ connection: made[0]!.connection, cwd: "/home/anna" }]);
		connections.close();
	});
});

describe("a request from a host", () => {
	it("goes out through the fetch of the host's kept connection, opened once, closed with it", async () => {
		const { connecting, made, opened } = connectingWith(async () => TARGET);
		const connections = new HostConnections(connecting);
		await connections.fetch(BOX, WORKSPACE, "http://localhost:1/a", undefined, context);
		await connections.fetch(BOX, WORKSPACE, "http://localhost:1/b", undefined, context);
		assert.equal(made.length, 1, "one connection");
		assert.equal(opened.length, 1, "one fetch for it");
		assert.ok(opened[0]!.connection === made[0]!.connection, "on the host's connection");
		assert.deepEqual(opened[0]!.sent, ["http://localhost:1/a", "http://localhost:1/b"]);
		connections.close();
		assert.equal(opened[0]!.closes, 1, "closed with the connection");
	});
});

describe("closing", () => {
	it("latches first: a lookup resumed after the close opens no connection", async () => {
		const { promise: lookedUp, resolve } = Promise.withResolvers<SshTarget>();
		const { connecting, made } = connectingWith(() => lookedUp);
		const connections = new HostConnections(connecting);
		const env = connections.env(BOX, WORKSPACE, LOCATION, undefined, context);
		connections.close();
		resolve(TARGET);
		const outcome = await env.then(
			() => "opened",
			(error: unknown) => String(error),
		);
		assert.equal(made.length, 0, "no connection was made after the close");
		assert.match(outcome, /closed/);
	});
});
