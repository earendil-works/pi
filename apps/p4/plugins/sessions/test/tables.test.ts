// The sessions plugin's tables (`tables.ts`, `defaults.ts`) across their versions: an old store's rows read by the new
// code, the renamed columns carrying their values and an old `run` cell read in its new shape (data.md, "The test every
// change needs"). Version 1 of `sessions.agents`, `sessions.settings` and `sessions.conversations` called the agent thing
// `agent`, the newest message's and activity's times `lastMessage` and `lastActivity`, and a busy run's start
// `work.since`; version 1 of `sessions.defaults` called the defaults thing `thing`.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
	AgentKind,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Facet,
	type Host,
	local,
	MAIN_CONVERSATION,
	MachineV1,
	ModelProviderV1,
	method,
	obj,
	openStore,
	type P4Principal,
	Server,
	SessionDefaultsKind,
	sqliteBackend,
	unknown,
} from "@earendil-works/p4/v1";
import { openNodeSqliteDatabase } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import type { SessionDefaults } from "../contract.ts";
import { Rows as DefaultsRows, RowsV1 as DefaultsRowsV1 } from "../defaults.ts";
import { Agents, AgentsV1, Conversations, ConversationsV1, NO_MACHINE, Settings, SettingsV1 } from "../tables.ts";

/** An object of `name`, the store's own (so the tables are its ones), that writes or reads through `run`. */
const objectOf = (name: string) =>
	local(name, { version: 1, params: {}, members: { run: method(obj({}), unknown()) } });

const AgentStoreAt = objectOf("sessions.store");
const DefaultsStoreAt = objectOf("sessions.defaults-store");

const AGENT = ids.thing("a1", AgentKind);
const SESSION = ids.session("s1");
const MACHINE = ids.thing("m1", MachineV1);
const PROVIDER = ids.thing("p1", ModelProviderV1);
const LOCATION = { machine: MACHINE, folder: ids.folder("/w") };
const MODEL = { provider: PROVIDER, model: ids.model("m"), thinking: "off" } as const;
const SUB = ids.conversation("2");

/** A busy run as version 1 stored it: its start as `since`. */
const BUSY_V1 = { kind: "busy", work: { since: ids.epochMs(40), rounds: 2, step: { kind: "thinking" } } } as const;

/** The same run in version 2's shape. */
const BUSY = { kind: "busy", work: { startedAt: ids.epochMs(40), rounds: 2, step: { kind: "thinking" } } } as const;

const DEFAULTS_THING = ids.thing("d1", SessionDefaultsKind);
const DEFAULTS: SessionDefaults = { model: MODEL, location: LOCATION, shared: true, opensWith: null };

describe("an old store's agent rows, choices, conversations and defaults", () => {
	it("read with the agent thing as `agentThing`, the times as `<event>At`, a busy run's start as `startedAt`", async () => {
		const dir = await mkdtemp(join(tmpdir(), "p4-sessions-tables-v1-"));
		const path = join(dir, "store.sqlite");
		try {
			await on(
				path,
				defineFacet((h) => {
					h.serve(AgentStoreAt, (_params, self) => {
						const agents = self.table(AgentsV1);
						const settings = self.table(SettingsV1);
						const conversations = self.table(ConversationsV1);
						return {
							run: (_args, ctx) =>
								self.tx(async (tx) => {
									tx.put(agents, {
										agent: AGENT,
										session: SESSION,
										createdAt: ids.epochMs(1),
										model: MODEL,
										location: LOCATION,
										machine: MACHINE,
										provider: PROVIDER,
										incarnation: "w1",
										seq: 3,
										run: BUSY_V1,
										busy: 1,
										pending: 1,
										lastMessage: ids.epochMs(30),
										answeredAt: ids.epochMs(20),
										wakeAt: ids.epochMs(0),
									});
									tx.put(settings, {
										agent: AGENT,
										conversation: MAIN_CONVERSATION,
										session: SESSION,
										model: { kind: "set", value: MODEL },
										location: { kind: "unset" },
										compaction: { kind: "unset" },
										machine: NO_MACHINE,
										provider: PROVIDER,
									});
									tx.put(conversations, {
										agent: AGENT,
										conversation: SUB,
										name: "scout",
										model: null,
										location: null,
										run: BUSY_V1,
										lastActivity: ids.epochMs(25),
									});
									return null;
								}, ctx),
						};
					});
					h.serve(DefaultsStoreAt, (_params, self) => {
						const rows = self.table(DefaultsRowsV1);
						return {
							run: (_args, ctx) =>
								self.tx(async (tx) => {
									tx.put(rows, {
										thing: DEFAULTS_THING,
										defaults: DEFAULTS,
										machine: MACHINE,
										provider: PROVIDER,
									});
									return null;
								}, ctx),
						};
					});
				}),
				async (host) => {
					await (await host.get(AgentStoreAt, {}, context)).run({}, context);
					await (await host.get(DefaultsStoreAt, {}, context)).run({}, context);
				},
			);
			// The new code's tables on that store: they migrate as the objects open them.
			await on(
				path,
				defineFacet((h) => {
					h.serve(AgentStoreAt, (_params, self) => {
						const agents = self.table(Agents);
						const settings = self.table(Settings);
						const conversations = self.table(Conversations);
						return {
							run: (_args, ctx) =>
								self.tx(
									async (tx) => ({
										agent: await tx.get(agents, { agentThing: AGENT }),
										setting: await tx.get(settings, { agentThing: AGENT, conversation: MAIN_CONVERSATION }),
										conversation: await tx.get(conversations, { agentThing: AGENT, conversation: SUB }),
									}),
									ctx,
								),
						};
					});
					h.serve(DefaultsStoreAt, (_params, self) => {
						const rows = self.table(DefaultsRows);
						return {
							run: (_args, ctx) => self.tx((tx) => tx.get(rows, { sessionDefaults: DEFAULTS_THING }), ctx),
						};
					});
				}),
				async (host) => {
					const { agent, setting, conversation } = (await (
						await host.get(AgentStoreAt, {}, context)
					).run({}, context)) as Record<string, Record<string, unknown> | undefined>;
					assert.deepEqual(
						[agent?.agentThing, agent?.session, agent?.lastMessageAt, agent?.answeredAt, agent?.run, agent?.seq],
						[AGENT, SESSION, 30, 20, BUSY, 3],
					);
					assert.deepEqual([Object.hasOwn(agent!, "agent"), Object.hasOwn(agent!, "lastMessage")], [false, false]);
					assert.deepEqual([setting?.agentThing, setting?.model], [AGENT, { kind: "set", value: MODEL }]);
					assert.deepEqual(
						[conversation?.agentThing, conversation?.lastActivityAt, conversation?.run, conversation?.name],
						[AGENT, 25, BUSY, "scout"],
					);
					const defaults = (await (await host.get(DefaultsStoreAt, {}, context)).run({}, context)) as
						| Record<string, unknown>
						| undefined;
					assert.deepEqual(
						[defaults?.sessionDefaults, defaults?.defaults, Object.hasOwn(defaults!, "thing")],
						[DEFAULTS_THING, DEFAULTS, false],
					);
				},
			);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});

/** A host on the store file at `path` with `facet` loaded, for `work`; closed after it, with no error reported. */
async function on(path: string, facet: Facet<P4Principal>, work: (host: Host<P4Principal>) => Promise<void>) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const errors: unknown[] = [];
	const host = createHost<P4Principal>({
		address: Server(),
		principal: { kind: "server" },
		store,
		onError: (error) => errors.push(error),
	});
	try {
		await host.load([{ name: "@earendil-works/p4-sessions", facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
	assert.deepEqual(errors, []);
}
