// The agent thing (target §9; ERNDL-1250 tests 1, 2, 9; ERNDL-1534's rows): its ticks (Read; Send and Stop including
// Read; Configure giving the choices' writes and Read) and their rungs (Read from Viewer, Send and Stop from
// Participant for people, Configure from Editor): an Editor from above has every tick, the session's own agents (its
// Editors) Configure, a private session's outsider nothing; a guest of the session reads as a Viewer, and a row on the
// agent thing for their group gives Send and Stop; reading it (model, location, choices, the conversations) starts no
// worker; the conversations list is whole and live (a reported subagent appears, an ended one leaves), newest first;
// the choices' writes go through Configure; a holder of version 1 binds through `accepts`.

import assert from "node:assert/strict";
import { realpath, symlink } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { EntryId } from "@earendil-works/pi-durable";
import { BACKGROUND_CONTEXT as context, ticksOf, until } from "@earendil-works/pi-roam/v1";
import { MachineV1, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ModelProviderV2 } from "@earendil-works/pi-roam/v1/providers";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections } from "@earendil-works/pi-roam/v1/server/environments";
import { ids, ROOT_CONVERSATION, refused, testModelProvider, within } from "@earendil-works/pi-roam/v1/testing";
import { TestBox } from "../../../test/test-machine.ts";
import { collected } from "../../../test/until.ts";
import {
	AgentKind,
	AgentKindV1,
	AgentKindV2,
	AgentKindV4,
	ConversationChoice,
	type ConversationInfo,
} from "../contract.ts";
import { OwnAgent, type Report } from "../own.ts";
import { AgentStore } from "../store.ts";
import { SESSIONS, type SessionsServer, sessionsServer, withMachines, withModels } from "./sessions.ts";

let s: SessionsServer;

beforeEach(async () => {
	s = await sessionsServer(context, [...(await withMachines(context)), ...(await withModels(context))]);
});

afterEach(() => s.close());

/** A conversation as a report names it. */
const conversation = (key: ConversationKey, lastActivity: number): ConversationInfo => ({
	conversation: key,
	name: key,
	model: null,
	location: null,
	run: { kind: "idle" },
	lastActivityAt: ids.epochMs(lastActivity),
});

describe("the kind", () => {
	it("has Read, Send and Stop including Read, Configure giving the choices' writes and Read, Archive and Spawn their own", () => {
		const ticks = Object.fromEntries(ticksOf(AgentKind.contract).map(({ name, gives }) => [name, [...gives].sort()]));
		assert.deepEqual(ticks, {
			read: [],
			send: ["read"],
			stop: ["read"],
			configure: ["moveLocation", "read", "setCompaction", "setMain", "setModel"],
			archive: ["archiveAgent", "read"],
			spawn: ["addAgent", "read", "setTools"],
		});
		// Read from Viewer, Send and Stop from Participant (people's), Configure from Editor (people and agents), Spawn
		// from Editor (the agents').
		assert.deepEqual(
			Object.fromEntries(
				Object.entries(AgentKind.info.atLeast).map(([tick, { people, agents }]) => [
					tick,
					[people.rung, agents.rung],
				]),
			),
			{
				read: ["viewer", "viewer"],
				send: ["participant", "participant"],
				stop: ["participant", "participant"],
				configure: ["editor", "editor"],
				archive: ["participant", "participant"],
				spawn: ["editor", "editor"],
			},
		);
	});

	// The session's agents (Editor there) get Configure, Spawn and the Read they give; a person Configure, never Spawn (it
	// is the agents' only); a private session's outsider nothing.
	it("gives an Editor from above every tick of theirs, the session's agents Configure; an outsider nothing", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const ann = await s.n.person("Ann");
		assert.deepEqual(await s.n.granted(ann, session, agent), [
			"archive",
			"archiveAgent",
			"configure",
			"moveLocation",
			"read",
			"send",
			"setCompaction",
			"setMain",
			"setModel",
			"stop",
		]);
		assert.deepEqual(await s.n.granted({ kind: "worker", session }, session, agent), [
			"addAgent",
			"archive",
			"archiveAgent",
			"configure",
			"moveLocation",
			"read",
			"setCompaction",
			"setMain",
			"setModel",
			"setTools",
			"spawn",
		]);
		const secret = await s.session("Secret", { shared: false });
		await assert.rejects(s.n.granted(ann, secret, await s.agentOf(secret)));
	});
	// Opus and Astra, round 1: version 2 changed only the input; a holder built against version 1 binds through
	// `accepts` and reads the session's location; version 3 (ERNDL-1593) the same for holders of 1 and 2.
	it("serves holders of versions 1 and 2 through `accepts`: each reads the agent as it is", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const ann = await s.n.person("Ann");
		for (const [version, Kind] of [
			[1, AgentKindV1],
			[2, AgentKindV2],
		] as const) {
			const location = await s.n.host.root(
				async (ctx) => {
					const held = await ctx.get(Kind.contract, { workspace: session, thing: agent });
					return held.location.value;
				},
				context,
				{ principal: ann },
			);
			const row = (await s.store.agents.one.page({ agentThing: agent }, 1, context)).items[0];
			assert.equal(location?.folder, row?.location?.folder, `the version ${version} holder reads the location`);
		}
	});
});

// Version 5 removed `archivedConversations` (the archived subagents are their own list now): a holder of version 4
// reads it from `archivedSubagents`, without whether one was forked.
describe("a holder of version 4", () => {
	it("reads the archived subagents as its archived conversations, the same list while they stay", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const ann = await s.n.person("Ann");
		await s.n.role(s.n.pi, s.n.pi, { kind: "person", person: ann.person }, "participant");
		const sub = ids.conversation("7");
		await s.store.addAgent({ agentThing: agent, agent: { conversation: sub, name: "reviewer" } }, context);
		await s.store.archive({ agentThing: agent, conversation: sub, archived: true }, context);
		s.current.set(session, "w1");
		const report = (value: Report) => s.store.report({ session, incarnation: "w1", report: value }, context);
		const { rows, mapped } = await s.n.host.root(
			async (ctx) => {
				const held = await ctx.get(AgentKindV4.contract, { workspace: session, thing: agent });
				const watch = await held.archivedConversations.watch(ctx);
				const before = await until(
					held.archivedConversations,
					(list) => list.rows.length > 0,
					within("the fold", ctx),
				);
				// The main conversation's report changes A's state, not its archived subagents: the mapped list stays.
				const conversations = await held.conversations.watch(ctx);
				await report(wholeWith([conversation(ROOT_CONVERSATION, 4)]));
				await until(held.conversations, (list) => list.rows[0]?.lastActivityAt === 4, within("the report", ctx));
				assert.ok(held.archivedConversations.value === before, "the same mapped list");
				await Promise.all([watch.stop(), conversations.stop()]);
				return { rows: before.rows, mapped: new WeakRef(before) };
			},
			context,
			{ principal: ann },
		);
		assert.deepEqual(
			rows.map((row) => [row.conversation, row.name, "forked" in row]),
			[[sub, "reviewer", false]],
		);
		assert.ok(await collected([mapped]), "the mapped list is collected after the hold ends");
	});

	// Spawn is version 5's: a holder of version 4 has its methods under Configure, granted to the session's agents
	// alone.
	it("gives the worker's Configure registering and tools, a person's neither; the fold follows archive and restore", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const ann = await s.n.person("Ann");
		s.current.set(session, "w1");
		const sub = ids.conversation("7");
		const place = { workspace: session, thing: agent };
		await s.n.host.root(
			async (ctx) => {
				const held = await ctx.get(AgentKindV4.contract, place);
				assert.ok(held.addAgent === undefined && held.setTools === undefined, "no person's");
				assert.ok(held.setModel !== undefined, "a person's Configure");
				const fold = await held.archivedConversations.watch(ctx);
				await s.n.host.root(
					async (worker) => {
						const own = await worker.get(AgentKindV4.contract, place);
						await own.addAgent!({ conversation: sub, name: "reviewer", forkedAt: 1 as EntryId }, worker);
						await own.setTools!({ conversation: sub, tools: ["read"] }, worker);
					},
					context,
					{ principal: { kind: "worker", session } },
				);
				await s.store.archive({ agentThing: agent, conversation: sub, archived: true }, context);
				const archived = await until(
					held.archivedConversations,
					(list) => list.rows.length === 1,
					within("archived", ctx),
				);
				assert.equal("forked" in archived.rows[0]!, false, "no fork flag at version 4");
				await s.store.report({ session, incarnation: "w1", report: wholeWith([conversation(sub, 55)]) }, context);
				await until(
					held.archivedConversations,
					(list) => list.rows[0]?.lastActivityAt === 55,
					within("its activity", ctx),
				);
				await s.store.archive({ agentThing: agent, conversation: sub, archived: false }, context);
				await until(held.archivedConversations, (list) => list.rows.length === 0, within("restored", ctx));
				await fold.stop();
			},
			context,
			{ principal: ann },
		);
		assert.deepEqual(
			(await s.store.settings.ofAgentThing.page({ agentThing: agent }, 10, context)).items.map((row) => [
				row.conversation,
				row.name,
				row.tools,
			]),
			[[sub, "reviewer", ["read"]]],
		);
	});
});

describe("a guest", () => {
	it("reads as a Viewer; a Participant row on the agent thing gives Send and Stop; their group's row decides", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const things = s.n.things;
		const by = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
		const group = await things.makeGroup(
			{ name: "Guests", managedBy: { kind: "workspace", workspace: session } },
			context,
		);
		const kim = await things.createPerson({ name: "Kim", madeBy: by }, context);
		await things.addToGroup({ group, person: kim, source: by }, context);
		await things.setRole(
			{ workspace: session, party: { kind: "group", group }, role: "viewer", source: by, by },
			context,
		);
		const guest = { kind: "person", person: kim, name: "Kim" } as const;
		assert.deepEqual(await s.n.granted(guest, session, agent), ["read"]);
		await s.n.role(session, agent, { kind: "group", group }, "participant");
		assert.deepEqual(
			await s.n.granted(guest, session, agent),
			["archive", "archiveAgent", "read", "send", "stop"],
			"the group's row on it",
		);
		await s.n.role(session, agent, { kind: "group", group }, undefined);
		assert.deepEqual(await s.n.granted(guest, session, agent), ["read"], "back to the group's Viewer");
	});
});

describe("reading it", () => {
	it("gives the model, the location and the choices (a whole list), live, and starts no worker", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const ann = await s.n.person("Ann");
		s.starts.length = 0;
		// Made by server code with This device in Pi: its own folder there.
		const { location } = (await s.store.agents.one.page({ agentThing: agent }, 1, context)).items[0]!;
		assert.ok(location !== null);
		await s.n.holding(ann, session, agent, async (ref, ctx) => {
			const none = await until(ref.settings, (list) => list !== undefined, within("the choices", ctx));
			assert.deepEqual(
				[ref.model.value, ref.location.value, none],
				[null, location, { rows: [], moreAfter: false }],
			);
			const model = {
				provider: ids.thing("p1", ModelProviderV2),
				model: ids.model("m1"),
				thinking: "high",
			} as const;
			await s.store.setModel({ agentThing: agent, model }, context);
			await until(ref.model, (value) => value?.model === "m1", within("the model", ctx));
			// A choice set reaches the readers; dropped (no choice of its own left), it leaves the list.
			const moved = { machine: location.machine, folder: ids.folder("/elsewhere") };
			await s.store.moveLocation({ agentThing: agent, conversation: ROOT_CONVERSATION, location: moved }, context);
			const chosen = await until(ref.settings, (list) => list.rows.length === 1, within("the choice", ctx));
			assert.deepEqual(chosen.rows, [{ conversation: ROOT_CONVERSATION, location: moved }]);
			await s.store.moveLocation({ agentThing: agent, conversation: ROOT_CONVERSATION, location: null }, context);
			await until(ref.settings, (list) => list.rows.length === 0, within("the move dropped", ctx));
		});
		assert.deepEqual(s.starts, []);
	});

	it("lists the conversations whole and live, newest first: a subagent appears and stays, an ended branch leaves", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const ann = await s.n.person("Ann");
		s.current.set(session, "w1");
		const report = (value: Report) => s.store.report({ session, incarnation: "w1", report: value }, context);
		await report({
			kind: "whole",
			seq: 1,
			run: { kind: "idle" },
			busy: 0,
			conversations: [conversation(ROOT_CONVERSATION, 1)],
			lastMessageAt: ids.epochMs(0),
			answeredAt: ids.epochMs(0),
			wakeAt: null,
			active: false,
		});
		await s.n.holding(ann, session, agent, async (ref, ctx) => {
			const keys = (value: { rows: readonly ConversationInfo[] }) =>
				value.rows.map((row) => row.conversation).join();
			await until(ref.conversations, (value) => keys(value) === ROOT_CONVERSATION, within("the main one", ctx));
			// A subagent is listed from its registration; the worker's reports update its row.
			await s.store.addAgent(
				{ agentThing: agent, agent: { conversation: ids.conversation("7"), name: "sub" } },
				context,
			);
			await report({ kind: "changes", seq: 2, conversations: [conversation(ids.conversation("7"), 5)] });
			await until(
				ref.conversations,
				(value) => keys(value) === `7,${ROOT_CONVERSATION}`,
				within("the subagent", ctx),
			);
			assert.equal(ref.conversations.value.moreAfter, false);
			// A registered subagent is the server's: a report ending it changes nothing.
			await report({ kind: "changes", seq: 3, ended: [ids.conversation("7")] });
			// A conversation no registry row names (a branch of the session's tree) leaves when it ends.
			await report({
				kind: "whole",
				seq: 4,
				run: { kind: "idle" },
				busy: 0,
				conversations: [
					conversation(ROOT_CONVERSATION, 1),
					conversation(ids.conversation("7"), 5),
					conversation(ids.conversation("9"), 6),
				],
				lastMessageAt: ids.epochMs(0),
				answeredAt: ids.epochMs(0),
				wakeAt: null,
				active: false,
			});
			await until(
				ref.conversations,
				(value) => keys(value) === `9,7,${ROOT_CONVERSATION}`,
				within("the branch", ctx),
			);
			await report({ kind: "changes", seq: 5, ended: [ids.conversation("9")] });
			await until(ref.conversations, (value) => keys(value) === `7,${ROOT_CONVERSATION}`, within("its end", ctx));
		});
	});
});

describe("the subagents list", () => {
	// A row changes only when its subagent's does: a holder rendering a row per subagent renders that row alone.
	it("orders a tie in activity by key, newest first; keeps an unchanged row's instance", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const ann = await s.n.person("Ann");
		s.current.set(session, "w1");
		const [seven, eight] = [ids.conversation("7"), ids.conversation("8")];
		for (const sub of [seven, eight])
			await s.store.addAgent({ agentThing: agent, agent: { conversation: sub, name: sub } }, context);
		const report = (value: Report) => s.store.report({ session, incarnation: "w1", report: value }, context);
		await report(wholeWith([conversation(ROOT_CONVERSATION, 1), conversation(seven, 2), conversation(eight, 2)]));
		await s.n.holding(ann, session, agent, async (ref, ctx) => {
			const watch = await ref.subagents.watch(ctx);
			const before = await until(ref.subagents, (list) => list.rows.length === 2, within("the subagents", ctx));
			assert.deepEqual(
				before.rows.map((row) => row.conversation),
				[eight, seven],
			);
			const conversations = await ref.conversations.watch(ctx);
			await report({ kind: "changes", seq: 2, conversations: [conversation(ROOT_CONVERSATION, 3)] });
			await until(ref.conversations, (list) => list.rows[0]?.lastActivityAt === 3, within("main's report", ctx));
			assert.ok(ref.subagents.value === before, "main's activity changes not the list");
			await report({ kind: "changes", seq: 3, conversations: [conversation(seven, 4)] });
			const after = await until(ref.subagents, (list) => list.rows[0]?.lastActivityAt === 4, within("seven's", ctx));
			assert.ok(after.rows[1] === before.rows[0], "eight's row the same instance");
			await Promise.all([watch.stop(), conversations.stop()]);
		});
	});
});

describe("subagents' tools and archive", () => {
	it("sets a subagent's tools for the session's agents only: a person with Configure has no Spawn", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const ann = await s.n.person("Ann");
		s.current.set(session, "w1");
		const sub = ids.conversation("7");
		await s.store.report(
			{ session, incarnation: "w1", report: wholeWith([conversation(ROOT_CONVERSATION, 1), conversation(sub, 2)]) },
			context,
		);
		await s.n.holding({ kind: "worker", session }, session, agent, async (ref, ctx) => {
			await ref.setTools!({ conversation: sub, tools: ["read"] }, ctx);
		});
		const rows = async () => (await s.store.settings.ofAgentThing.page({ agentThing: agent }, 10, context)).items;
		assert.deepEqual(await rows(), [{ conversation: sub, tools: ["read"] }], "the main agent's allowlist");
		await s.n.holding(ann, session, agent, async (ref) => {
			assert.ok(ref.setTools === undefined && ref.addAgent === undefined, "Spawn's methods are no person's");
		});
		await s.n.holding({ kind: "worker", session }, session, agent, async (ref, ctx) => {
			await ref.setTools!({ conversation: sub, tools: null }, ctx);
		});
		assert.deepEqual(await rows(), [{ conversation: sub, tools: null }], "null: everything again");
	});

	it("archives a subagent into the fold and restores it; a report keeps it there; the main one is refused", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const ann = await s.n.person("Ann");
		await s.n.role(s.n.pi, s.n.pi, { kind: "person", person: ann.person }, "participant");
		s.current.set(session, "w1");
		const sub = ids.conversation("7");
		const report = (value: Report) => s.store.report({ session, incarnation: "w1", report: value }, context);
		await s.store.addAgent({ agentThing: agent, agent: { conversation: sub, name: sub } }, context);
		await report(wholeWith([conversation(ROOT_CONVERSATION, 1), conversation(sub, 2)]));
		const keys = (value: { rows: readonly ConversationInfo[] }) => value.rows.map((row) => row.conversation).join();
		await s.n.holding(ann, session, agent, async (ref, ctx) => {
			await refused(
				ref.archiveAgent!({ conversation: ROOT_CONVERSATION, archived: true }, ctx),
				"invalid",
				"mainNotArchived",
			);
			await ref.archiveAgent!({ conversation: sub, archived: true }, ctx);
			await until(ref.archivedSubagents, (value) => keys(value) === sub, within("the fold", ctx));
			await until(ref.conversations, (value) => keys(value) === ROOT_CONVERSATION, within("left the list", ctx));
			await report({ kind: "changes", seq: 2, conversations: [conversation(sub, 9)] });
			await until(
				ref.archivedSubagents,
				(value) => value.rows[0]?.lastActivityAt === 9,
				within("a report keeps it archived", ctx),
			);
			assert.equal(keys(ref.conversations.value), ROOT_CONVERSATION, "a report keeps it out of the list");
			await ref.archiveAgent!({ conversation: sub, archived: false }, ctx);
			await until(
				ref.conversations,
				(value) => keys(value) === `${sub},${ROOT_CONVERSATION}`,
				within("restored", ctx),
			);
		});
	});
});

/** A whole report naming `conversations`, the root main. */
function wholeWith(conversations: ConversationInfo[]): Report {
	return {
		kind: "whole",
		seq: 1,
		run: { kind: "idle" },
		busy: 0,
		conversations,
		lastMessageAt: ids.epochMs(0),
		answeredAt: ids.epochMs(0),
		wakeAt: null,
		active: false,
	};
}

describe("a reload while held", () => {
	it("keeps a holder of the agent thing following it", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const ann = await s.n.person("Ann");
		await s.n.holding(ann, session, agent, async (ref, ctx) => {
			await s.n.world.reload(SESSIONS, context);
			const model = { provider: ids.thing("p1", ModelProviderV2), model: ids.model("m3"), thinking: "off" } as const;
			await s.store.setModel({ agentThing: agent, model }, context);
			await until(ref.model, (value) => value?.model === "m3", within("the model after the reload", ctx));
		});
	});
});

describe("choosing", () => {
	it("goes through Configure: the session's agent switches its own model; a person present has no such method", async () => {
		const ann = await s.n.person("Ann");
		const provider = ids.thing(
			await testModelProvider({ host: s.n.host }, { workspace: s.n.pi, by: ann }, context),
			ModelProviderV2,
		);
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const model = { provider, model: ids.model("faux-thinking"), thinking: "low" } as const;
		await s.n.holding({ kind: "worker", session }, session, agent, async (ref, ctx) => {
			await ref.setModel!({ model }, ctx);
		});
		assert.deepEqual((await s.store.agents.one.page({ agentThing: agent }, 1, context)).items[0]?.model, model);
		// A Participant: Send and Stop, no Configure.
		await s.n.role(s.n.pi, s.n.pi, { kind: "person", person: ann.person }, "participant");
		await s.n.holding(ann, session, agent, async (ref) => assert.equal(ref.setModel, undefined));
	});

	it("takes a model the session's providers offer, refuses one they don't, and a cleared one always", async () => {
		const ann = await s.n.person("Ann");
		const provider = ids.thing(
			await testModelProvider({ host: s.n.host }, { workspace: s.n.pi, by: ann }, context),
			ModelProviderV2,
		);
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const model = async () => (await s.store.agents.one.page({ agentThing: agent }, 1, context)).items[0]?.model;
		await s.n.holding({ kind: "worker", session }, session, agent, async (ref, ctx) => {
			await refused(
				ref.setModel!({ model: { provider, model: ids.model("no-such-model"), thinking: "off" } }, ctx),
				"forbidden",
				"modelNotOffered",
			);
			await refused(
				ref.setModel!(
					{
						model: {
							provider: ids.thing("no-provider", ModelProviderV2),
							model: ids.model("faux-1"),
							thinking: "off",
						},
					},
					ctx,
				),
				"forbidden",
				"modelNotOffered",
			);
			assert.equal(await model(), null);
			await ref.setModel!({ model: { provider, model: ids.model("faux-1"), thinking: "off" } }, ctx);
			await ref.setModel!({ model: null }, ctx);
		});
		assert.equal(await model(), null);
	});

	it("moves only where the machine rule lets the caller use and the session's agents work; null drops a move", async () => {
		const ann = await s.n.person("Ann");
		const box = await s.n.things.make(
			{ kind: TestBox.name, workspace: s.n.pi, name: "Box", input: {}, by: { kind: "person", person: ann.person } },
			context,
		);
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const person = { kind: "person", person: ann.person } as const;
		// Ann a Viewer from above (no Use on the box through the session: rule (c)), an Editor of the agent thing
		// (Configure); her maker's Admin row on the box made a Viewer one.
		await s.n.role(s.n.pi, s.n.pi, person, "viewer");
		await s.n.role(session, agent, person, "editor");
		await s.n.role(s.n.pi, box, person, "viewer");
		const where = { machine: ids.thing(box, MachineV1), folder: ids.folder("/w") };
		const moved = async () => (await s.store.agents.one.page({ agentThing: agent }, 1, context)).items[0]?.location;
		const move = (location: typeof where | null) =>
			s.n.holding(ann, session, agent, (ref, ctx) => ref.moveLocation!({ location }, ctx));
		// The box hidden in the session: not there for its agents (nor for Ann).
		const item = { kind: "thing", thing: box } as const;
		await s.n.things.setSwitch({ workspace: session, item, shown: false }, context);
		await refused(move(where), "forbidden", "notHere");
		await s.n.things.setSwitch({ workspace: session, item }, context);
		// Ann without Use there: a Viewer of it sees it (Read) and may not use it.
		await refused(move(where), "forbidden", "noUse");
		await s.n.role(s.n.pi, box, person, "editor");
		await move(where);
		assert.deepEqual(await moved(), where);
		await move(null);
		assert.equal(await moved(), null);
		// A thing that is no machine is not available.
		await refused(move({ machine: ids.thing(agent, MachineV1), folder: ids.folder("/w") }), "forbidden", "notHere");
	});
});

describe("one move, one placing", () => {
	it("moves the main conversation and the session's default with one placing: both store what the answer says", async (t) => {
		// Astra A, round 1: two placings of one move stored two folders when the link changed between them.
		const ann = await s.n.person("Ann");
		const one = await s.n.host.get(OneThing, { kind: ThisDevice.name }, context);
		const device = ids.thing(await until(one.thing, (id) => id !== "", within("This device", context)), MachineV1);
		one.release();
		const keep = (await s.n.host.registry(MachineConnections, context)).value;
		const machine = await keep.reach(device, ThisDevice.name, context);
		assert.ok(machine !== undefined);
		const real = await realpath(await s.folder("/real"));
		const link = join(real, "..", "link");
		await symlink(real, link, "dir");
		const original = machine.env.canonicalPath.bind(machine.env);
		const placings: string[] = [];
		t.mock.method(machine.env, "canonicalPath", async (path: string, ctx: typeof context) => {
			if (path === link) placings.push(path);
			return original(path, ctx);
		});
		const session = await s.session("Robot", {
			location: { kind: "folder", location: { machine: device, folder: await s.folder("/first") } },
		});
		const agentThing = await s.agentOf(session);
		await s.n.role(session, agentThing, { kind: "person", person: ann.person }, "editor");
		const moved = await s.n.holding(ann, session, agentThing, (agent, ctx) =>
			agent.moveLocation!({ conversation: agent.main.value!, location: { machine: device, folder: link } }, ctx),
		);
		const row = (await s.store.agents.one.page({ agentThing }, 1, context)).items[0];
		const setting = (await s.store.settings.ofAgentThing.page({ agentThing }, 1, context)).items[0];
		assert.deepEqual(placings, [link], "placed once");
		assert.deepEqual(moved, { machine: device, folder: real });
		assert.deepEqual(row?.location, moved, "the default moved in the one move");
		assert.deepEqual(setting?.location, moved, "the main conversation's");
	});
});

describe("cost and memory", () => {
	// Every report changes A's row: a reader of A's desired state (its model, location, main; the session's access and
	// the worker's settings) reading the whole row would probe it again at each.
	it("a report reads none of A's desired state again: its readers project the desired columns", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const ann = await s.n.person("Ann");
		s.current.set(session, "w1");
		const report = (value: Report) => s.store.report({ session, incarnation: "w1", report: value }, context);
		await report(wholeWith([conversation(ROOT_CONVERSATION, 1)]));
		const reported = Promise.withResolvers<void>();
		const entered = Promise.withResolvers<void>();
		const holder = s.n.holding(ann, session, agent, async (ref, ctx) => {
			// Followed while the reports land: A's reads run only while something follows them.
			const watches = [await ref.model.watch(ctx), await ref.location.watch(ctx), await ref.main.watch(ctx)];
			entered.resolve();
			await reported.promise;
			await Promise.all(watches.map((watch) => watch.stop()));
		});
		await entered.promise;
		const probes = () => s.n.world.count("chord.query.probes") + s.n.world.count("chord.query.runs");
		const before = probes();
		// Applied through the host (its context counts the commit's work, as a worker's report is).
		await s.n.host.root(async (ctx) => {
			const store = await ctx.get(AgentStore, {});
			const changes = { kind: "changes", seq: 2, run: { kind: "busy" }, busy: 1, lastMessageAt: ids.epochMs(5) };
			await store.report({ session, incarnation: "w1", report: changes as Report }, ctx);
			await store.report({ session, incarnation: "w1", report: { kind: "changes", seq: 3, busy: 0 } }, ctx);
		}, context);
		assert.equal(probes() - before, 0, "no probe and no run of a desired read");
		reported.resolve();
		await holder;
	});

	// A subagent's activity is the busiest report: what follows the desired state (A's, the worker's settings, a
	// conversation's choice) runs no read again and is told nothing, until a choice changes.
	it("a subagent's reports tell no desired reader anything; the next choice reaches them all", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const ann = await s.n.person("Ann");
		s.current.set(session, "w1");
		const sub = ids.conversation("7");
		await s.store.addAgent({ agentThing: agent, agent: { conversation: sub, name: "reviewer" } }, context);
		await s.store.report(
			{ session, incarnation: "w1", report: wholeWith([conversation(ROOT_CONVERSATION, 1), conversation(sub, 2)]) },
			context,
		);
		const model = { provider: ids.thing("p1", ModelProviderV2), model: ids.model("now"), thinking: "off" } as const;
		await s.n.host.root(
			async (worker) => {
				const own = await worker.get(OwnAgent, { session });
				await s.n.host.root(
					async (ctx) => {
						const held = await ctx.get(AgentKind.contract, { workspace: session, thing: agent });
						const choice = await ctx.get(ConversationChoice, { session, conversation: ROOT_CONVERSATION });
						const watches = await Promise.all(
							[
								held.model,
								held.location,
								held.main,
								own.settings,
								own.naming,
								choice.model,
								choice.name,
								choice.archived,
							].map((member) => member.watch(ctx)),
						);
						let told = 0;
						for (const watch of watches)
							watch.start(async () => {
								told++;
							});
						const counts = () => s.n.world.count("chord.query.probes") + s.n.world.count("chord.query.runs");
						const before = counts();
						// Applied through the host (its context counts the commit's work, as a worker's report is).
						await s.n.host.root(async (root) => {
							const store = await root.get(AgentStore, {});
							for (const seq of [2, 3])
								await store.report(
									{
										session,
										incarnation: "w1",
										report: { kind: "changes", seq, conversations: [conversation(sub, seq + 20)] },
									},
									root,
								);
						}, context);
						assert.equal(counts() - before, 0, "no probe and no run of a desired read");
						assert.equal(told, 0, "nothing told");
						await s.store.setModel({ agentThing: agent, model }, context);
						await until(choice.model, (value) => value?.model === "now", within("the choice", ctx));
						await until(held.model, (value) => value?.model === "now", within("A's model", ctx));
						await until(own.settings, (value) => value?.model?.model === "now", within("the settings", ctx));
						assert.ok(told > 0, "the watches tell a change");
						await Promise.all(watches.map((watch) => watch.stop()));
					},
					context,
					{ principal: ann },
				);
			},
			context,
			{ principal: { kind: "worker", session } },
		);
	});

	it("a report reaching 30 holders of the agent thing runs no query per holder; a released hold is collected", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const people = await Promise.all(Array.from({ length: 30 }, (_, i) => s.n.person(`P${i}`)));
		s.current.set(session, "w1");
		const report = (value: Report) => s.store.report({ session, incarnation: "w1", report: value }, context);
		await report({
			kind: "whole",
			seq: 1,
			run: { kind: "idle" },
			busy: 0,
			conversations: [],
			lastMessageAt: ids.epochMs(0),
			answeredAt: ids.epochMs(0),
			wakeAt: null,
			active: false,
		});
		const names = (list: { readonly rows: readonly ConversationInfo[] }) =>
			list.rows.map((row) => row.conversation).join();
		const entered = Promise.withResolvers<void>();
		let live = 0;
		const reported = Promise.withResolvers<void>();
		const holders = people.map((person) =>
			s.n.holding(person, session, agent, async (ref, ctx) => {
				await until(ref.conversations, (list) => list !== undefined, within("the conversations", ctx));
				await until(ref.settings, (list) => list !== undefined, within("the choices", ctx));
				if (++live === people.length) entered.resolve();
				await reported.promise;
				return names(
					await until(ref.conversations, (list) => names(list) === ROOT_CONVERSATION, within("the report", ctx)),
				);
			}),
		);
		await entered.promise;
		const runs = () => s.n.world.count("chord.query.runs");
		const before = runs();
		await report({ ...wholeWith([conversation(ROOT_CONVERSATION, 2)]), seq: 2 });
		reported.resolve();
		assert.deepEqual(
			await Promise.all(holders),
			Array.from({ length: 30 }, () => ROOT_CONVERSATION),
		);
		// The live lists the 30 holders share follow the report's write without running a query again (the choices'
		// list reads a table the report doesn't write).
		assert.equal(runs() - before, 0);
		let held: WeakRef<object> | undefined;
		await s.n.holding(people[0]!, session, agent, async (ref) => {
			held = new WeakRef(ref);
		});
		assert.ok(await collected([held!]), "the released hold is collected");
	});
});
