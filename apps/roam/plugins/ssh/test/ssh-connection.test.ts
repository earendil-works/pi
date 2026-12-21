// An SSH host's connection options (`ssh-connection.ts`): the target as prepared, and the daemon of the system pi-env
// detects, as Pi Roam finds it; a system with none fails the start, naming the system.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import "@earendil-works/pi-roam/v1";
import type { RemotePlatform, SshConnectOptions } from "@earendil-works/pi-roam/v1/worker";
import type { SshTarget } from "../own.ts";
import { connectTo } from "../ssh-connection.ts";

const TARGET: SshTarget = {
	host: "box",
	user: "anna",
	port: 2222,
	knownHostsFile: "/k",
	hostKeyAlias: "pi-roam-ssh-b",
	revision: 1,
};

const LINUX: RemotePlatform = { platform: "linux", arch: "x64", home: "/home/anna", warnings: [] };

/** The options `connectTo` hands pi-env, with `found` as the daemons Pi Roam finds. */
function optionsOf(found: string | undefined): SshConnectOptions {
	let given: SshConnectOptions | undefined;
	connectTo(TARGET, {
		sshConnection: (options) => {
			given = options;
			// The stand-in is never started.
			return { connection: undefined as never, remote: () => undefined };
		},
		piEnvDaemons: () => ({ local: undefined, for: () => found }),
	});
	return given!;
}

describe("an SSH host's connection", () => {
	it("is made for the prepared target, with the daemon Pi Roam finds for the detected system", () => {
		const options = optionsOf("/daemons/pi-env-linux-x64/pi-env");
		const { revision: _revision, ...address } = TARGET;
		assert.deepEqual({ ...options, binary: undefined }, { ...address, binary: undefined });
		assert.equal(typeof options.binary === "function" && options.binary(LINUX), "/daemons/pi-env-linux-x64/pi-env");
	});

	it("fails its start for a system Pi Roam has no daemon for, naming it", () => {
		const { binary } = optionsOf(undefined);
		assert.throws(() => typeof binary === "function" && binary(LINUX), /no pi-env daemon for linux-x64/);
	});
});
