// `ConversationChoice` (`conversation-choice.ts`): one conversation's model choice as its composer shows it (its own,
// else the session's for the main conversation, else its worker's reported model), its subagent's name and whether it
// is archived, live (a name from the registration, a model from each report); for a person let in on the session's
// agent thing (live: refused at once when not), never a worker, an outsider refused.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type Reference,
	until,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ModelProviderV2 } from "@earendil-works/pi-roam/v1/providers";
import { ids, ROOT_CONVERSATION, within } from "@earendil-works/pi-roam/v1/testing";
import { ConversationChoice, type ConversationInfo } from "../contract.ts";
import { type SessionsServer, sessionsServer } from "./sessions.ts";

let s: SessionsServer;

beforeEach(async () => {
	s = await sessionsServer(context);
});

afterEach(() => s.close());

const model = (id: string) => ({
	provider: ids.thing("p", ModelProviderV2),
	model: ids.model(id),
	thinking: "off" as const,
});

/** Runs `fn` with `principal` holding conversation `conversation`'s choice in `session`. */
function choiceOf<T>(
	principal: PiRoamPrincipal,
	session: Parameters<SessionsServer["agentOf"]>[0],
	conversation: ConversationKey,
	fn: (held: Reference<typeof ConversationChoice>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	return s.n.host.root(async (ctx) => fn(await ctx.get(ConversationChoice, { session, conversation }), ctx), context, {
		principal,
	});
}

describe("a conversation's choice", () => {
	it("is its own, else the session's for the main conversation, else a subagent's reported model; live", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const ann = await s.n.person("Ann");
		const sub = ids.conversation("7");
		await s.store.addAgent({ agentThing: agent, agent: { conversation: sub, name: "reviewer" } }, context);
		s.current.set(session, "w1");
		const reported: ConversationInfo = {
			conversation: sub,
			name: "reviewer",
			model: model("seen"),
			location: null,
			run: { kind: "idle" },
			lastActivityAt: ids.epochMs(2),
		};
		await s.store.report(
			{
				session,
				incarnation: "w1",
				report: {
					kind: "whole",
					seq: 1,
					run: { kind: "idle" },
					busy: 0,
					conversations: [reported],
					lastMessageAt: ids.epochMs(0),
					answeredAt: ids.epochMs(0),
					wakeAt: null,
					active: false,
				},
			},
			context,
		);
		await choiceOf(ann, session, ROOT_CONVERSATION, async (held, ctx) => {
			await s.store.setModel({ agentThing: agent, model: model("default") }, context);
			await until(held.model, (value) => value?.model === "default", within("the session's", ctx));
			assert.equal(held.name.value, null, "the main conversation is no subagent");
			await s.store.setModel({ agentThing: agent, conversation: ROOT_CONVERSATION, model: model("own") }, context);
			await until(held.model, (value) => value?.model === "own", within("its own", ctx));
		});
		await choiceOf(ann, session, sub, async (held, ctx) => {
			await until(held.model, (value) => value?.model === "seen", within("the reported one", ctx));
			assert.equal(held.name.value, "reviewer");
			assert.equal(held.archived.value, false);
			await s.store.archive({ agentThing: agent, conversation: sub, archived: true }, context);
			await until(held.archived, (value) => value, within("archived", ctx));
		});
	});

	// Held before the spawn: a subagent's composer opens as the tool registers it.
	it("takes a subagent's name at its registration and its reported model as reports change it", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const ann = await s.n.person("Ann");
		const sub = ids.conversation("7");
		s.current.set(session, "w1");
		const seen = (id: string): ConversationInfo => ({
			conversation: sub,
			name: "reviewer",
			model: model(id),
			location: null,
			run: { kind: "idle" },
			lastActivityAt: ids.epochMs(2),
		});
		await choiceOf(ann, session, sub, async (held, ctx) => {
			assert.equal(held.name.value, null, "not registered yet");
			await s.store.addAgent({ agentThing: agent, agent: { conversation: sub, name: "reviewer" } }, context);
			await until(held.name, (name) => name === "reviewer", within("the name", ctx));
			await s.store.report(
				{
					session,
					incarnation: "w1",
					report: {
						kind: "whole",
						seq: 1,
						run: { kind: "idle" },
						busy: 0,
						conversations: [seen("first")],
						lastMessageAt: ids.epochMs(0),
						answeredAt: ids.epochMs(0),
						wakeAt: null,
						active: false,
					},
				},
				context,
			);
			await until(held.model, (value) => value?.model === "first", within("the reported model", ctx));
			await s.store.report(
				{ session, incarnation: "w1", report: { kind: "changes", seq: 2, conversations: [seen("next")] } },
				context,
			);
			await until(held.model, (value) => value?.model === "next", within("the next report's", ctx));
		});
	});

	it("is a person's while let in on the session's agent thing, refused at once when not, let in again", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const ann = await s.n.person("Ann");
		const person = { kind: "person", person: ann.person } as const;
		await choiceOf(ann, session, ROOT_CONVERSATION, async (held, ctx) => {
			await s.n.role(session, agent, person, "none");
			await until(held.state, (state) => state.kind === "failed", within("refused", ctx));
		});
		await s.n.role(session, agent, person, undefined);
		await choiceOf(ann, session, ROOT_CONVERSATION, async (held, ctx) => {
			await until(held.state, (state) => state.kind === "live", within("let in again", ctx));
		});
	});

	// People's pages hold it; no worker does: its own session's worker and another session's are refused alike.
	it("is no worker's, its own session's or another's", async () => {
		const session = await s.session("Robot");
		const setup = await s.session("Setup");
		await s.n.role(session, await s.agentOf(session), { kind: "agent", session: setup }, "viewer");
		for (const worker of [session, setup]) {
			await assert.rejects(
				s.n.host.root(
					async (ctx) =>
						ctx.get(ConversationChoice, { session, conversation: ROOT_CONVERSATION }, { readyTimeout: 300 }),
					context,
					{ principal: { kind: "worker", session: worker } },
				),
				`the worker of ${worker === session ? "its own session" : "another session"} refused`,
			);
		}
	});

	it("is refused to someone not let in on the session's agent thing", async () => {
		const secret = await s.session("Secret", { shared: false });
		const ann = await s.n.person("Ann");
		await assert.rejects(
			s.n.host.root(
				async (ctx) =>
					ctx.get(ConversationChoice, { session: secret, conversation: ROOT_CONVERSATION }, { readyTimeout: 300 }),
				context,
				{ principal: ann },
			),
		);
	});
});
