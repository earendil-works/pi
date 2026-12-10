// The machine kinds' connectors (`hosts.ts`, target §7, §19), reached through the keeper (`reachMachine`): This
// device's host is the server's own file system with Pi's data and state folders hidden and the server option `home`
// as its home, reached as the server in Pi by its kind; a thing that is no machine and an id of no thing answer none;
// the first connector by plugin name keeps a kind.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	plugin,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { NotesKind } from "@earendil-works/p4/v1/notes";
import { makeThing, OneThing, ServerRuntime, Things } from "@earendil-works/p4/v1/server";
import { ids, testPlugin } from "@earendil-works/p4/v1/testing";
import thingsServer from "../../../src/things/server.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { within } from "../../../test/until.ts";
import notesServer from "../../notes/server.ts";
import { MachineConnections, MachineHosts, reachMachine } from "../contract.server.ts";
import { ThisDevice } from "../contract.ts";

/** The environments plugin's root. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/**
 * A second connector for This device's kind, from a plugin whose name (Chord's, as the host orders plugins) sorts after
 * the environments plugin's (`plugins/environments`: `testPlugin` finds it in the built-ins' repository).
 */
const LATER = {
	name: "zz-hosts",
	facet: defineFacet((host) =>
		contribute(host, plugin("pi.zz-hosts").id("hosts"), (self) =>
			self.contribute(MachineHosts, {
				kind: ThisDevice.name,
				connect: () => Promise.reject(new Error("never asked: the first by plugin name keeps the kind")),
			}),
		),
	),
};

/** Runs `test` on the environments plugin's server facet with the things and notes plugins. */
async function withHosts(test: (t: Awaited<ReturnType<typeof testPlugin>>, pi: WorkspaceId) => Promise<void>) {
	const stubs = [{ name: "pi.things", facet: thingsServer }, { name: "pi.notes", facet: notesServer }, LATER];
	const t = await testPlugin(ROOT, { kind: "server", stubs }, context);
	try {
		await test(t, await (await t.host.get(Things, {}, context)).pi({}, context));
	} finally {
		await t.close(context);
	}
}

describe("a machine's host", () => {
	it("is the server's own file system for This device, Pi's data and state folders hidden, its home the server option's", async () => {
		await withHosts(async (t, pi) => {
			const one = await t.host.get(OneThing, { kind: ThisDevice.name }, context);
			const machine = await until(one.thing, (thing) => thing !== "", within("This device", context));
			one.release();
			const things = await t.host.get(Things, {}, context);
			const keep = (await t.host.registry(MachineConnections, context)).value;
			const host = await reachMachine(things, keep, pi, machine, context);
			const { dataDir, stateDir, home } = (await t.host.registry(ServerRuntime, context)).value;
			assert.notEqual(stateDir, dataDir);
			assert.deepEqual(host?.hidden, [dataDir, stateDir], "the data and state directories are hidden");
			assert.equal(host?.home, home, "This device's home: the server option's");
			const info = await host!.env.fileInfo(dataDir, context);
			assert.ok(info.ok && info.value.kind === "directory");
		});
	});

	it("is none for a thing that is no machine, and an id of no thing", async () => {
		await withHosts(async (t, pi) => {
			const things = await t.host.get(Things, {}, context);
			const keep = (await t.host.registry(MachineConnections, context)).value;
			const { thing: notebook } = await makeThing(
				things,
				NotesKind,
				{ workspace: pi, name: "Notes", input: {}, by: BY },
				context,
			);
			assert.equal(await reachMachine(things, keep, pi, notebook, context), undefined);
			assert.equal(await reachMachine(things, keep, pi, ids.thing("no-such-thing"), context), undefined);
		});
	});
});
