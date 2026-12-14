// A worker's SSH connections (`host-connections.ts`): one per host, kept while the target stays the same; a new
// revision (a change of the host's trust or key) replaces it, the old one closed; a program starts on the host's kept
// connection in the location's folder; and a close latches first, so a lookup still waiting when the worker's entry
// ends opens no connection afterwards.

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
const TARGET: SshTarget = { host: "box", knownHostsFile: "/k", hostKeyAlias: "p4-ssh-box", revision: 1 };

/** A stand-in connection: what it was made with, the connection, and how often it was closed. */
type Made = { readonly options: SshConnectOptions; readonly connection: Connection; closes: number };

/** A program started through the stand-in `openProcess`: the connection it was started on, and its folder. */
type Started = { readonly connection: Connection; readonly cwd: string };

/**
 * Connections made through stand-ins: each lookup answers what `next` gives; `made` records every connection,
 * `started` every program.
 */
function connectingWith(next: () => Promise<SshTarget>): {
	readonly connecting: HostConnecting;
	readonly made: Made[];
	readonly started: Started[];
} {
	const made: Made[] = [];
	const started: Started[] = [];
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
	};
	return { connecting, made, started };
}

describe("a host's connection on a worker", () => {
	it("is kept while the target stays the same, and replaced when its revision changes", async () => {
		let target = TARGET;
		const { connecting, made } = connectingWith(async () => target);
		const connections = new HostConnections(connecting);
		await connections.env(BOX, WORKSPACE, LOCATION, context);
		await connections.env(BOX, WORKSPACE, LOCATION, context);
		assert.equal(made.length, 1, "one connection for the same target");
		target = { ...TARGET, revision: 2 };
		await connections.env(BOX, WORKSPACE, LOCATION, context);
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
		await connections.env(BOX, WORKSPACE, LOCATION, context);
		await connections.process(BOX, WORKSPACE, LOCATION, { argv: ["true"], onStdout: () => {} }, context);
		assert.equal(made.length, 1, "the environment's connection");
		assert.deepEqual(started, [{ connection: made[0]!.connection, cwd: "/home/anna" }]);
		connections.close();
	});
});

describe("closing", () => {
	it("latches first: a lookup resumed after the close opens no connection", async () => {
		const { promise: lookedUp, resolve } = Promise.withResolvers<SshTarget>();
		const { connecting, made } = connectingWith(() => lookedUp);
		const connections = new HostConnections(connecting);
		const env = connections.env(BOX, WORKSPACE, LOCATION, context);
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
