// The docs plugin's switch reaches the prompt (`worker.ts`), end to end on a test server with a real session worker
// routed by its runner and a faux model provider: the conversation's first request carries the `identity` section; the
// docs plugin switched off (`ServerRuntime.plugins.change`, as the Plugins page's switch), the next request's system
// entry removes it; switched on again, one entry adds it back. Its line naming Pi Roam's code follows the agents' Work on
// This device: This device hidden in the session, the next request's entry gives the section without it; shown again,
// with it. Asked as the session's owner; the prompt read on the worker (`test/plugins/prompt-probe`), as the feed sends
// none.
//
// One server, one session: the cases run in order on the same conversation, each switch's effect read on the next
// request.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, OneThing, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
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
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView, EntryRecord } from "@earendil-works/pi-roam/v1/web";
import { PI_ROAM_CODE } from "@earendil-works/pi-roam/v1/worker";
import { PromptProbe } from "../../../test/plugins/prompt-probe/contract.ts";
import { codeText, IDENTITY_TEXT } from "../identity-section.ts";

/** The prompt probe: what a request's prompt says, read on the session's worker. */
const PROMPT_PROBE = fileURLToPath(new URL("../../../test/plugins/prompt-probe/", import.meta.url));

let t: TestServer;
let owner: PagePerson;
let session: SessionId;
let workspace: WorkspaceId;

before(async () => {
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER, PROMPT_PROBE] }, context);
	owner = await machineOwner(t, context);
	const pi = (await thingsStore(t.host, context)).pi;
	const script = ["One.", "Two.", "Three.", "Four.", "Five."];
	const provider = await testModelProvider(t, { workspace: pi, by: owner, script, name: "Main" }, context);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	session = await t.host.root(async (ctx) => {
		const made = await makeWorkspace(
			await ctx.get(Things, {}),
			SessionWorkspace,
			{ workspace: pi, name: "Documentation tools", input: { model }, by: { kind: "person", person: owner.person } },
			ctx,
		);
		workspace = made.workspace;
		return sessionOf(made.workspace);
	}, context);
});

after(() => t?.close(context));

/** Runs `fn` as the owner (the session's maker), over a link signed in as them. */
async function asOwner<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return (await t.client(owner, context)).root(fn, context);
}

/** The session's main conversation's feed, held as the owner in `ctx`. */
async function mainFeed(ctx: Ctx<PiRoamPrincipal>) {
	const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const [row] = (await until(things.list, (list) => list.rows.length > 0, within("A's row", ctx))).rows;
	const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
	const main = (await until(agent.main, (key) => key !== null, within("A's main", ctx)))!;
	return ctx.get(AgentConversation, { session, conversation: main });
}

/**
 * Sends `text` to the main conversation, then waits until the model answered `answer`: what each system entry says of
 * the `identity` section by then, in order: its text, or `null` where it removes it.
 */
async function identityAfter(text: string, answer: string): Promise<(string | null)[]> {
	await asOwner(async (ctx) => {
		const feed = await mainFeed(ctx);
		await withTicks(feed, "send")!.submit({ parts: [text], whenBusy: "followUp", requestId: uuidv7() }, ctx);
		// The feed's view is Durable's shape, sent as `unknown()`: typed here as Durable's.
		const entries = (view: unknown) => ((view as ConversationView | null)?.entries ?? []) as readonly EntryRecord[];
		const answered = (view: unknown) => entries(view).some((entry) => textOf(entry) === answer);
		await until(withTicks(feed, "read")!.view, answered, within(`the answer ${answer}`, ctx));
	});
	return t.host.root(async (ctx) => (await ctx.get(PromptProbe, { session })).changes("identity", ctx), context);
}

/** An assistant entry's text, else none. */
function textOf(entry: EntryRecord): string | undefined {
	const message = entry.model?.[0];
	if (message?.role !== "assistant") return undefined;
	return message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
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

/** Shows or hides This device in the session: hidden, the session's agents hold no Work on it. */
async function showDevice(shown: boolean): Promise<void> {
	const store = await thingsStore(t.host, context);
	const device = await t.host.root(
		async (ctx) => (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value,
		context,
	);
	await store.setSwitch({ workspace, item: { kind: "thing", thing: device }, shown }, context);
}

/** The section as the conversation's system entry carries it, the agents holding Work on This device. */
const IDENTITY = `<identity>\n${IDENTITY_TEXT}\n\n${codeText(PI_ROAM_CODE)}\n</identity>`;

/** The section without Pi Roam's code, the agents holding no Work on This device. */
const NO_CODE = `<identity>\n${IDENTITY_TEXT}\n</identity>`;

describe("the docs plugin's switch", () => {
	it("removes the identity section from the next request when off, and adds it back once when on", async () => {
		assert.deepEqual(await identityAfter("one", "One."), [IDENTITY], "the first request carries it");
		await switchDocs(false);
		assert.deepEqual(await identityAfter("two", "Two."), [IDENTITY, null], "off: the next entry removes it");
		await switchDocs(true);
		assert.deepEqual(
			await identityAfter("three", "Three."),
			[IDENTITY, null, IDENTITY],
			"on: one entry adds it back",
		);
	});
});

describe("This device's Work", () => {
	it("takes Pi Roam's code out of the section while the agents hold no Work there, and puts it back", async () => {
		await showDevice(false);
		assert.deepEqual((await identityAfter("four", "Four.")).slice(3), [NO_CODE], "hidden: without the code");
		await showDevice(true);
		assert.deepEqual((await identityAfter("five", "Five.")).slice(3), [NO_CODE, IDENTITY], "shown: with it");
	});
});
