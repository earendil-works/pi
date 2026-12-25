// A person renamed while their links are open, end to end: a real server, real session workers, links over WebSocket
// signed in by the plugin's own sign-ins, a faux model provider. What they send next from the same link is theirs under
// the new name, in the stored author and in the sender block the agent reads; no link closes and a call under way
// finishes; every device of theirs and a worker started later have it, another person keeps theirs; a page that loads
// again is signed in under it. The plugin's part alone is in `sign-ins.test.ts`.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	type Host,
	idOf,
	Person,
	type PersonId,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	type WorkspaceId,
	webSocketLink,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	person,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView, EntryRecord } from "@earendil-works/pi-roam/v1/web";
import { ServerCaller, WorkerCaller } from "../../../test/plugins/caller-probe/contract.ts";
import { eventually } from "../../../test/until.ts";
import { SignIns } from "../contract.server.ts";

const CALLER_PROBE = fileURLToPath(new URL("../../../test/plugins/caller-probe/", import.meta.url));

let t: TestServer;
let pi: WorkspaceId;

before(async () => {
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER, CALLER_PROBE] }, context);
	pi = (await thingsStore(t.host, context)).pi;
});

after(() => t?.close(context));

/** One device of a person: its token, its page's host and whether its link closed. */
type Device = { readonly token: string; readonly page: Host<PiRoamPrincipal>; readonly socket: WebSocket };

/** A link signed in with `token`, as a page's. */
async function linked(token: string): Promise<Device> {
	const socket = new WebSocket(`ws://127.0.0.1:${t.port}/chord`, ["pi-roam", `pi.token.${token}`]);
	const page = createHost<PiRoamPrincipal>({ onError: () => {} });
	page.connect(webSocketLink(socket), { principal: { kind: "server" } }, context);
	await page.load([], context);
	return { token, page, socket };
}

/** Signs `who`, named `name` now, in on a new device. */
async function device(who: PersonId, name: string): Promise<Device> {
	const signIns = await t.host.get(SignIns, {}, context);
	const issued = await signIns.issue(
		{ person: who, name, provider: "test", subject: who, label: "a browser", kind: "browser" },
		context,
	);
	signIns.release();
	return linked(issued.token);
}

/** A new person `name`, an Editor in Pi, and a device of theirs. */
async function newcomer(name: string) {
	const { person: who } = await person(t, { name, in: [pi], role: "editor" }, context);
	return { who, laptop: await device(who, name) };
}

/** A session made in Pi by `who`, its agent answering "Seen.". */
async function session(who: PersonId): Promise<{ readonly place: WorkspaceId; readonly session: SessionId }> {
	const by = { kind: "person", person: who, name: "Someone" } as const;
	const provider = await testModelProvider(t, { workspace: pi, by, script: ["Seen."] }, context);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	const { workspace } = await t.host.root(
		async (ctx) =>
			makeWorkspace(
				await ctx.get(Things, {}),
				SessionWorkspace,
				{ workspace: pi, name: "Chat", input: { model }, by: { kind: "person", person: who } },
				ctx,
			),
		context,
	);
	return { place: workspace, session: sessionOf(workspace) };
}

/** Renames `who` to `name` as their own page does, over the link of `on`, which is answered. */
async function rename({ page }: Device, who: PersonId, name: string): Promise<void> {
	const own = await page.get(Person, { person: who }, context);
	await own.renamePerson!({ name }, context);
	own.release();
}

/** The session's main conversation as `on`'s page holds it, held until its host closes. */
async function conversation({ page }: Device, place: WorkspaceId, session: SessionId) {
	const things = await page.get(ThingsList, { workspace: place, kind: AgentKind.name, from: "" }, context);
	const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent's row", context))).rows;
	const agent = await page.get(AgentKind.contract, { workspace: place, thing: idOf(AgentKind, row!)! }, context);
	const main = (await until(agent.main, (key) => key !== null, within("the main conversation", context)))!;
	return withTicks(await page.get(AgentConversation, { session, conversation: main }, context), "read", "send")!;
}

type Conversation = Awaited<ReturnType<typeof conversation>>;

/** `conversation`'s inputs once there are `count` and the agent answered the last. */
async function inputs(conversation: Conversation, count: number): Promise<readonly EntryRecord[]> {
	// The feed's view is Durable's shape, sent as `unknown()`: typed here as Durable's.
	const entries = (view: unknown) => ((view as ConversationView | null)?.entries ?? []) as readonly EntryRecord[];
	const said = (all: readonly EntryRecord[]) => all.filter((entry) => inputAuthor(entry) !== undefined);
	const view = await until(
		conversation.view,
		(view) => {
			const all = entries(view);
			const last = said(all)[count - 1];
			return last !== undefined && all.slice(all.indexOf(last) + 1).some(({ kind }) => kind === "pi.assistant");
		},
		within(`${count} inputs, answered`, context),
	);
	return said(entries(view));
}

/** The author entry `entry` keeps, and the name in the sender block the model read with it. */
function senderOf(entry: EntryRecord | undefined): { readonly author: string; readonly read: string } {
	const author = inputAuthor(entry!);
	const block = (entry!.model?.[0] as { content: { text: string }[] }).content[0]!.text;
	return { author: author?.kind === "person" ? author.name : "", read: /name="([^"]*)"/.exec(block)?.[1] ?? "" };
}

describe("a person renamed on their open links", () => {
	it("sends the next message under the new name: the stored author and what the agent reads, on the same link", async () => {
		const mario = await newcomer("Mario");
		const chat = await session(mario.who);
		const held = await conversation(mario.laptop, chat.place, chat.session);
		const probe = await mario.laptop.page.get(WorkerCaller, { session: chat.session }, context);
		const states: string[] = [];
		(await held.state.watch(context)).start(async (call) => {
			if (call.kind === "value") states.push(call.value.kind);
		});
		await held.submit({ requestId: "one", parts: ["Hello"], whenBusy: "followUp" }, context);
		await inputs(held, 1);
		// Sent before the rename on the same link, so it is in the worker before the new name is.
		const underWay = probe.held(context);
		const before = await workerOf(chat.session);

		await rename(mario.laptop, mario.who, "Leo");
		await eventually(
			() => probe.name(context),
			(name) => name === "Leo",
		);
		await held.submit({ requestId: "two", parts: ["Again"], whenBusy: "followUp" }, context);
		const [first, second] = await inputs(held, 2);
		assert.deepEqual(senderOf(first), { author: "Mario", read: "Mario" });
		assert.deepEqual(senderOf(second), { author: "Leo", read: "Leo" });

		// The call from before it finishes, as whom it began.
		await eventually(
			() => probe.letGo(context),
			(count) => count === "1",
		);
		assert.equal(await underWay, "Mario");
		assert.equal(mario.laptop.socket.readyState, WebSocket.OPEN, "the link never closed");
		assert.deepEqual(
			states.filter((state) => state !== "live"),
			[],
			"nor was anything on it held again",
		);
		assert.equal(await workerOf(chat.session), before, "the session's worker went on");
	});

	it("is renamed on each device, in a session whose worker starts later, and when a page loads again; nobody else is", async () => {
		const ada = await newcomer("Ada");
		const kim = await newcomer("Kim");
		const phone = await device(ada.who, "Ada");
		const open = await session(ada.who);
		const later = await session(ada.who);
		const names = async (on: Device) => [
			await (await on.page.get(ServerCaller, {}, context)).name(context),
			await (await on.page.get(WorkerCaller, { session: open.session }, context)).name(context),
		];
		for (const on of [ada.laptop, phone]) assert.deepEqual(await names(on), ["Ada", "Ada"]);
		assert.deepEqual(await names(kim.laptop), ["Kim", "Kim"]);
		await rename(ada.laptop, ada.who, "Ada Lovelace");
		for (const on of [ada.laptop, phone]) {
			await eventually(
				() => names(on),
				([server, worker]) => server === "Ada Lovelace" && worker === "Ada Lovelace",
			);
			assert.equal(on.socket.readyState, WebSocket.OPEN);
			// Its worker starts for this hold, or a little before.
			const started = await on.page.get(WorkerCaller, { session: later.session }, context);
			assert.equal(await started.name(context), "Ada Lovelace");
		}
		assert.deepEqual(await names(kim.laptop), ["Kim", "Kim"]);
		assert.equal(kim.laptop.socket.readyState, WebSocket.OPEN);
		// The page loads again: a new link with the same token.
		await phone.page.close(context);
		assert.deepEqual(await names(await linked(phone.token)), ["Ada Lovelace", "Ada Lovelace"]);
	});
});

/** The process of `session`'s worker now. */
async function workerOf(session: SessionId): Promise<number | undefined> {
	const state = (await t.workers(context))[session];
	return state?.status === "running" ? state.pid : undefined;
}
