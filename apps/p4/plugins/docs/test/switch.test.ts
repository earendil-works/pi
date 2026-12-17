// The docs plugin's switch reaches the prompt (`worker.ts`), end to end on a test server with a real session worker
// routed by its runner and a faux model provider: the conversation's first request carries the `identity` section; the
// docs plugin switched off (`ServerRuntime.plugins.change`, as the Plugins page's switch), the next request's system
// entry removes it; switched on again, one entry adds it back. Read from the session's main conversation as its owner.
//
// One server, one session: the cases run in order on the same conversation, each switch's effect read on the next
// request.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type P4Principal,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	withTicks,
} from "@earendil-works/p4/v1";
import { makeWorkspace, ServerRuntime, Things } from "@earendil-works/p4/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	ids,
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/p4/v1/testing";
import type { ConversationView, EntryRecord } from "@earendil-works/p4/v1/web";
import { IDENTITY_TEXT } from "../identity-section.ts";

let t: TestServer;
let owner: PagePerson;
let session: SessionId;

before(async () => {
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	const pi = (await thingsStore(t.host, context)).pi;
	const script = ["One.", "Two.", "Three."];
	const provider = await testModelProvider(t, { workspace: pi, by: owner, script, name: "Main" }, context);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	session = await t.host.root(async (ctx) => {
		const made = await makeWorkspace(
			await ctx.get(Things, {}),
			SessionWorkspace,
			{ workspace: pi, name: "Docs", input: { model }, by: { kind: "person", person: owner.person } },
			ctx,
		);
		return sessionOf(made.workspace);
	}, context);
});

after(() => t?.close(context));

/** Runs `fn` as the owner (the session's maker), over a link signed in as them. */
async function asOwner<T>(fn: (ctx: Ctx<P4Principal>) => Promise<T>): Promise<T> {
	return (await t.client(owner, context)).root(fn, context);
}

/** The session's main conversation's feed, held as the owner in `ctx`. */
async function mainFeed(ctx: Ctx<P4Principal>) {
	const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const [row] = (await until(things.list, (list) => list.rows.length > 0, within("A's row", ctx))).rows;
	const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
	const main = (await until(agent.main, (key) => key !== null, within("A's main", ctx)))!;
	return ctx.get(AgentConversation, { session, conversation: main });
}

/** Sends `text` to the main conversation, then waits until the model answered `answer`: the conversation's entries. */
async function ask(text: string, answer: string): Promise<readonly EntryRecord[]> {
	return asOwner(async (ctx) => {
		const feed = await mainFeed(ctx);
		await withTicks(feed, "send")!.submit({ parts: [text], whenBusy: "followUp", requestId: uuidv7() }, ctx);
		// The feed's view is Durable's shape, sent as `unknown()`: typed here as Durable's.
		const entries = (view: unknown) => ((view as ConversationView | null)?.entries ?? []) as readonly EntryRecord[];
		const answered = (view: unknown) => entries(view).some((entry) => textOf(entry) === answer);
		return entries(await until(withTicks(feed, "read")!.view, answered, within(`the answer ${answer}`, ctx)));
	});
}

/** An assistant entry's text, else none. */
function textOf(entry: EntryRecord): string | undefined {
	const message = entry.model?.[0];
	if (message?.role !== "assistant") return undefined;
	return message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
}

/** What each system entry says of the `identity` section, in order: its text, or `null` where it removes it. */
function identityChanges(entries: readonly EntryRecord[]): (string | null)[] {
	return entries.flatMap(({ kind, model }) => {
		if (kind !== "pi.system") return [];
		const sections = (model?.[0] as { sections?: Record<string, string | null> } | undefined)?.sections ?? {};
		return "identity" in sections ? [sections.identity ?? null] : [];
	});
}

/** Switches the docs plugin on or off, as the Plugins page's switch does: the switch delivered. */
async function switchDocs(on: boolean): Promise<void> {
	const runtime = await t.host.registry(ServerRuntime, context);
	const answer = await runtime.value.plugins.change(
		{ kind: "switch", request: { plugins: ["pi.docs"], on } },
		context,
	);
	assert.equal(answer.kind, "delivered", JSON.stringify(answer));
}

/** The section as the conversation's system entry carries it. */
const IDENTITY = `<identity>\n${IDENTITY_TEXT}\n</identity>`;

describe("the docs plugin's switch", () => {
	it("removes the identity section from the next request when off, and adds it back once when on", async () => {
		assert.deepEqual(identityChanges(await ask("one", "One.")), [IDENTITY], "the first request carries it");
		await switchDocs(false);
		assert.deepEqual(identityChanges(await ask("two", "Two.")), [IDENTITY, null], "off: the next entry removes it");
		await switchDocs(true);
		assert.deepEqual(
			identityChanges(await ask("three", "Three.")),
			[IDENTITY, null, IDENTITY],
			"on: one entry adds it back",
		);
	});
});
