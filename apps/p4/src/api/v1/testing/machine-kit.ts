// The contract test kit of a machine kind's connector (`MachineConnector`, the environments plugin's
// `/v1/server/environments`): what every implementation of `MachineV1` keeps, as cases a plugin's test runs against its
// own connector (the environments plugin's against This device). A connect answers a host ready to use: its home a
// full path to a folder there, commands running and files written and read back through its environment, its hidden
// paths full paths; closing a connection ends only that one, and the next connect works again.

import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context, pathParts } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import type { MachineConnector, MachineHost } from "@earendil-works/p4/v1/server/environments";

/** A connector under test and a machine of its kind it reaches. */
export type MachineUnderTest = {
	readonly connector: MachineConnector;
	readonly machine: MachineId;
};

/** Defines the cases of `MachineConnector`'s contract for what `setup` makes, fresh for each case, under `name`. */
export function machineConnectorCases(name: string, setup: (t: TestContext) => Promise<MachineUnderTest>): void {
	describe(`${name}: MachineConnector's contract`, () => {
		it("connects to a host whose home is a full path to a folder on the machine", async (t) => {
			const host = await connected(t, await setup(t));
			assert.ok(isFullPathOn(host, host.home), host.home);
			const home = await host.env.fileInfo(host.home, context);
			assert.ok(home.ok && home.value.kind === "directory", `home ${host.home}`);
		});

		it("runs a command in its home, its output and exit code as the machine gave them", async (t) => {
			const host = await connected(t, await setup(t));
			const output: string[] = [];
			const ran = await host.env.exec(
				host.platform === "windows" ? ["cmd", "/c", "echo pi"] : ["sh", "-c", "echo pi; exit 3"],
				{ cwd: host.home, onOutput: (text) => void output.push(text) },
				context,
			);
			assert.ok(ran.ok, "the command ran");
			assert.equal(ran.value.exitCode, host.platform === "windows" ? 0 : 3);
			assert.equal(output.join("").trim(), "pi");
		});

		it("writes a file and reads it back through its environment", async (t) => {
			const host = await connected(t, await setup(t));
			const dir = await host.env.createTempDir("p4-machine-kit-", context);
			assert.ok(dir.ok, "a temporary folder");
			const file = await host.env.joinPath([dir.value, "note.txt"], context);
			assert.ok(file.ok);
			assert.ok((await host.env.writeFile(file.value, "π on a machine\n", context)).ok);
			const read = await host.env.readTextFile(file.value, context);
			assert.ok(read.ok && read.value === "π on a machine\n");
			assert.ok((await host.env.remove(dir.value, { recursive: true, force: true }, context)).ok);
		});

		it("names its hidden paths as full paths", async (t) => {
			const host = await connected(t, await setup(t));
			for (const path of host.hidden) assert.ok(isFullPathOn(host, path), path);
		});

		it("ends only the connection it closes: the next connect answers a working host", async (t) => {
			const under = await setup(t);
			const first = await under.connector.connect(under.machine, context);
			first.close();
			const host = await connected(t, under);
			assert.ok((await host.env.fileInfo(host.home, context)).ok);
		});
	});
}

/** Connects `under`'s machine, its connection closed after the case. */
async function connected(t: TestContext, { connector, machine }: MachineUnderTest): Promise<MachineHost> {
	const connection = await connector.connect(machine, context);
	t.after(() => connection.close());
	return connection.host;
}

/** Whether `path` is a full path by the rules of `host`'s platform (`full-paths.ts`). */
function isFullPathOn(host: MachineHost, path: string): boolean {
	return pathParts(path)?.rules.system === host.platform;
}
