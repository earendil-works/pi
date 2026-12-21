// The agent thing's tables (data.md "The test every change needs"): `pi.sessions.agents` version 2 opens a store version
// 1 wrote, and its rows read with no stand-in name (`standIn: ""`), so a session made before it is never renamed from
// its first message.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Facet,
	type Host,
	method,
	NO_TIME,
	obj,
	openStore,
	type PiRoamPrincipal,
	Server,
	sqliteBackend,
	str,
} from "@earendil-works/pi-roam/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { AgentKind } from "../contract.ts";
import { sessionsPlugin } from "../plugin.ts";
import { Agents, AgentsV1, NO_MACHINE, NO_PROVIDER } from "../tables.ts";

/** Version 1 of the agents table, written through an object of the store's own name: the table is the same one. */
const OldStore = sessionsPlugin.local("store", { version: 1, params: {}, members: { put: method(obj({})) } });

/** The current agents table, read through an object of the store's own name. */
const NewStore = sessionsPlugin.local("store", {
	version: 2,
	params: {},
	members: { standIn: method(obj({}), str()) },
});

const A1 = ids.thing("a1", AgentKind);
const S1 = ids.session("s1");

const oldFacet = defineFacet((host) => {
	host.serve(OldStore, (_params, self) => {
		const agents = self.table(AgentsV1);
		return {
			put: (_args, ctx) =>
				self.tx(async (tx) => {
					tx.put(agents, {
						agentThing: A1,
						session: S1,
						createdAt: ids.epochMs(1),
						model: null,
						location: null,
						machine: NO_MACHINE,
						provider: NO_PROVIDER,
						incarnation: "",
						seq: 0,
						run: { kind: "idle" },
						busy: 0,
						pending: 0,
						lastMessageAt: NO_TIME,
						answeredAt: NO_TIME,
						wakeAt: NO_TIME,
					});
					return null;
				}, ctx),
		};
	});
});

const newFacet = defineFacet((host) => {
	host.serve(NewStore, (_params, self) => {
		const agents = self.table(Agents);
		return {
			standIn: async (_args, ctx) => {
				const row = await agents.get({ agentThing: A1 }, ctx);
				assert.equal(row?.session, S1, "version 1's row");
				return row.standIn;
			},
		};
	});
});

it("reads the agents version 1 wrote, with no stand-in name", async () => {
	const folder = await mkdtemp(join(tmpdir(), "sessions-tables-"));
	try {
		const path = join(folder, "store.db");
		await on(path, oldFacet, async (host) => {
			await (await host.get(OldStore, {}, context)).put({}, context);
		});
		await on(path, newFacet, async (host) => {
			const standIn = await (await host.get(NewStore, {}, context)).standIn({}, context);
			assert.equal(standIn, "", "a session made before has no stand-in name");
		});
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});

/** A host on the store file at `path` with `facet` loaded as the sessions plugin, for `work`; closed after it. */
async function on(path: string, facet: Facet<PiRoamPrincipal>, work: (host: Host<PiRoamPrincipal>) => Promise<void>) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		await host.load([{ name: sessionsPlugin.name, facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}
