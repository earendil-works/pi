// A worker's SSH connections (`host-connections.ts`): one per host, kept while the target stays the same; a new
// revision (a change of the host's trust or key) replaces it, the old one closed; and a close latches first, so a
// lookup still waiting when the worker's entry ends opens no connection afterwards.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import type { Connection, RemoteExecutionEnv, SshConnectOptions } from "@earendil-works/p4/v1/worker";
import { SshHost, type SshTarget } from "../contract.ts";
import { type HostConnecting, HostConnections } from "../host-connections.ts";

const BOX = ids.thing("box", SshHost);
const WORKSPACE = ids.workspace("w1");
const LOCATION = { machine: BOX, folder: ids.folder("/home/anna") };
const TARGET: SshTarget = { host: "box", knownHostsFile: "/k", hostKeyAlias: "p4-ssh-box", revision: 1 };

/** A stand-in connection: how often it was closed. */
type Made = { readonly options: SshConnectOptions; closes: number };

/** Connections made through stand-ins: each lookup answers what `next` gives; `made` records every connection. */
function connectingWith(next: () => Promise<SshTarget>): {
	readonly connecting: HostConnecting;
	readonly made: Made[];
} {
	const made: Made[] = [];
	const connecting: HostConnecting = {
		lookup: () => next(),
		sshConnection: (options) => {
			const entry: Made = { options, closes: 0 };
			made.push(entry);
			// A stand-in: the connections are only made and closed here, never started.
			const connection = { close: () => void entry.closes++ } as unknown as Connection;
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
	};
	return { connecting, made };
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
