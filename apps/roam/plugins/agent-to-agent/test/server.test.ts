// The agent to agent kind on the server (`server.ts`, `broker.ts`'s rules, `facts.ts`, `list.ts`) over a real World:
// who gets what of a thing (people read its switches, the agents use the broker, Admin alone switches, makes, hides and
// removes); the rules read from the World for the brief's tree (an outer network at a place, a Private journal, a setup
// session whose agents are Admin there, an override fencing webshop, a Disable here at docs): each refused pair in
// words, `list` naming exactly whom each session may start with; a call through a thing no longer in effect, a switch
// off, a gone target; a session's inbox turned Private over a set one (refusing a send, open again once shared; who
// reads and sets it is `inbox-object.test.ts`'s); `list`'s pages over more sessions than one page reads, its replies
// (live ones, none twice, none with send off), a cursor it never answered; a session as the facts read it (archived,
// removed, another kind: none, nothing thrown; a target going between its reads, or archived after a hold answered,
// gone, never waited for); a session's lifecycle (a reply refused while the session it answers is archived, its grant
// kept for a restore and through its move; a session removed for good forgotten); and a reload of the plugin while
// held. The accepted sends, reads and stops act on a session's worker: `broker.test.ts` (a stand-in `SessionControl`)
// and `worker.test.ts` (real workers). One server for the file: each case's sessions and places are its own, below
// places of its own, but for the brief's tree, which no case changes.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	forbidden,
	isChordError,
	type PiRoamPrincipal,
	type SessionId,
	type ThingId,
	ThingsList,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { refused } from "@earendil-works/pi-roam/v1/testing";
import { eventually } from "../../../test/until.ts";
import type { ListedSession, MessagesId } from "../contract.ts";
import { sessionNow, targetOf } from "../facts.ts";
import { PAGE } from "../list.ts";
import { A2AStore } from "../own.server.ts";
import { type A2AWorld, a2aWorld, type Messages } from "./a2a-world.ts";

let w: A2AWorld;

/** The brief's tree (see the file's head), below a place of its own whose override is its outer network. */
let tree: {
	global: WorkspaceId;
	network: MessagesId;
	setup: SessionId;
	journal: SessionId;
	s1: SessionId;
	s2: SessionId;
	webshop: WorkspaceId;
	shop: MessagesId;
	s4: SessionId;
	docs: WorkspaceId;
	s7: SessionId;
};

before(async () => {
	w = await a2aWorld(context);
	const global = await w.place("Global");
	const network = await w.override(global);
	const setup = await w.session("Setup", global);
	// Its agents Admin at Global: Setup turns Private in the same commit (a role outside it).
	await w.role(global, setup, "admin");
	const journal = await w.session("journal", global, { private: true });
	const s1 = await w.session("S1", global);
	const s2 = await w.session("S2", global);
	const webshop = await w.place("webshop", global);
	const shop = await w.override(webshop);
	const s4 = await w.session("S4", webshop);
	const docs = await w.place("docs", global);
	await w.hide(docs, network);
	const s7 = await w.session("S7", docs);
	tree = { global, network, setup, journal, s1, s2, webshop, shop, s4, docs, s7 };
});

after(() => w?.close());

/** Asserts that `promise` is refused `forbidden` with words holding `words`. */
async function refusedWith(promise: Promise<unknown>, words: string): Promise<void> {
	await assert.rejects(promise, (error: unknown) => {
		assert.ok(isChordError(error), String(error));
		assert.equal(error.code, "forbidden");
		assert.ok(error.message.includes(words), `"${error.message}" says "${words}"`);
		return true;
	});
}

/** Member `name` of `of`, a function bound to it: a context's methods read its private fields. */
function bound(of: object, name: string | symbol): unknown {
	const value: unknown = Reflect.get(of, name, of);
	return typeof value === "function" ? value.bind(of) : value;
}

/** A send's arguments to `session`. */
const sending = (session: SessionId) => ({ session, message: "hello", call: "t1:c1" });

/** Every session `list` names for session `session`'s agents through `thing`, all its pages read. */
async function listAll(session: SessionId, thing: ThingId): Promise<ListedSession[]> {
	return w.asAgents(session, thing, async (ref, ctx) => {
		const all: ListedSession[] = [];
		let cursor: string | undefined;
		do {
			const page = await ref.list!(cursor === undefined ? {} : { cursor }, ctx);
			all.push(...page.sessions);
			cursor = page.next;
		} while (cursor !== undefined);
		return all;
	});
}

/** `listed` as `[may, by, session]` rows, sorted. */
const rows = (listed: readonly ListedSession[]) =>
	listed.map((row) => [row.may, row.may === "start" ? row.by : "", row.session].join(" ")).sort();

describe("who gets what", () => {
	it("gives a session's agents the broker (Use) and Read, never Edit; people Read at Viewer", async () => {
		const granted: string[] = await w.asAgents(tree.s1, tree.network, async (ref) => [...ref.granted].sort());
		for (const member of ["send", "answer", "stop", "list", "disabled"]) assert.ok(granted.includes(member), member);
		assert.ok(!granted.includes("switchTool"), "no Edit for a session's own agents");
		const ann = await w.s.n.person("Ann", tree.global);
		const theirs: string[] = await w.as(ann, tree.global, tree.network, async (ref) => [...ref.granted].sort());
		assert.ok(theirs.includes("disabled") && !theirs.includes("send"), "people read, never use the broker");
		assert.ok(!theirs.includes("switchTool"), "an Editor switches nothing: Admin's");
	});

	it("lets Admin agents switch (Edit), at Admin people and agents alike", async () => {
		const granted: string[] = await w.asAgents(tree.setup, tree.network, async (ref) => [...ref.granted]);
		assert.ok(granted.includes("switchTool"));
	});

	it("refuses an Editor Disable here and removing a network's thing: Admin's (`placeAtLeast`)", async () => {
		const place = await w.place("Fenced");
		const inner = await w.place("Inner", place);
		const thing = await w.override(place);
		const eve = await w.s.n.person("Eve", place);
		await w.s.n.host.root(
			async (ctx) => {
				const below = await ctx.get(Workspace, { workspace: inner });
				await refused(below.hideThing!({ thing, shown: false }, ctx), "forbidden", "needsAdmin");
				const home = await ctx.get(Workspace, { workspace: place });
				await refused(home.removeThing!({ thing }, ctx), "forbidden", "needsAdmin");
			},
			context,
			{ principal: eve },
		);
	});

	it("refuses the broker to anyone but a session's agents: the server holds no Use", async () => {
		const ann = await w.s.n.person("Cid", tree.global);
		await w.as(ann, tree.global, tree.network, async (ref) => assert.equal((ref as Messages).send, undefined));
	});
});

describe("the brief's tree", () => {
	it("refuses each pair the rules refuse, in words", async () => {
		await w.asAgents(tree.s1, tree.network, async (ref, ctx) => {
			await refusedWith(ref.send!(sending(tree.s4), ctx), "in another Agent to agent network");
			await refusedWith(ref.answer!({ session: tree.journal }, ctx), "takes only replies");
			await refusedWith(ref.stop!({ session: tree.setup }, ctx), "takes only replies");
			await refusedWith(ref.send!(sending(tree.s7), ctx), "has no Agent to agent tools in effect");
			await refusedWith(ref.send!(sending(tree.s1), ctx), "your own session");
		});
		await w.asAgents(tree.s4, tree.shop, async (ref, ctx) => {
			await refusedWith(ref.send!(sending(tree.s1), ctx), "in another Agent to agent network");
		});
		await w.asAgents(tree.setup, tree.network, async (ref, ctx) => {
			await refusedWith(ref.stop!({ session: tree.s7 }, ctx), "has no Agent to agent tools in effect");
		});
	});

	it("lists for each session exactly whom it may start with", async () => {
		assert.deepEqual(rows(await listAll(tree.s1, tree.network)), [`start network ${tree.s2}`]);
		assert.deepEqual(rows(await listAll(tree.s2, tree.network)), [`start network ${tree.s1}`]);
		assert.deepEqual(rows(await listAll(tree.s4, tree.shop)), []);
		assert.deepEqual(
			rows(await listAll(tree.setup, tree.network)),
			[
				`start admin ${tree.journal}`,
				`start admin ${tree.s4}`,
				`start network ${tree.s1}`,
				`start network ${tree.s2}`,
			].sort(),
		);
	});

	it("refuses a call through a thing no longer in effect for the caller: an override nearer", async () => {
		// S4 still holds Global's network's thing from above, overridden by webshop's.
		await w.asAgents(tree.s4, tree.network, async (ref, ctx) => {
			await refusedWith(ref.send!(sending(tree.s1), ctx), "no longer in effect");
			await refusedWith(ref.list!({}, ctx), "no longer in effect");
		});
	});
});

describe("calls refused before they act", () => {
	it("refuses a tool switched off in the thing in effect", async () => {
		const place = await w.place("Quiet");
		const thing = await w.override(place, ["send"]);
		const a = await w.session("A", place);
		const b = await w.session("B", place);
		await w.asAgents(a, thing, async (ref, ctx) => {
			await refusedWith(ref.send!(sending(b), ctx), "switched off");
			assert.deepEqual(
				(await ref.list!({}, ctx)).sessions.map(({ session }) => session),
				[b],
			);
		});
	});

	it("refuses an archived session, and one that is no session", async () => {
		const place = await w.place("Archive");
		const thing = await w.override(place);
		const a = await w.session("A", place);
		const b = await w.session("B", place);
		await w.s.n.things.setArchived({ parent: place, workspace: b, archived: true }, context);
		await w.asAgents(a, thing, async (ref, ctx) => {
			await refusedWith(ref.send!(sending(b), ctx), "no live session");
			await refusedWith(ref.answer!({ session: place as SessionId }, ctx), "no live session");
			assert.deepEqual((await ref.list!({}, ctx)).sessions, [], "an archived session is listed nowhere");
		});
	});
});

describe("a session's inbox", () => {
	it("reads replies once the session turned Private over an inbox set open, and open again once it is shared", async () => {
		const place = await w.place("Turning");
		const thing = await w.override(place);
		const session = await w.session("Session", place);
		const peer = await w.session("Peer", place);
		const ann = await w.s.n.person("Ann", place);
		// Read by its own agents: Private, it keeps Ann out.
		const agents = { kind: "worker", session } as const;
		const inbox = () => w.inbox(agents, session, async (held) => held.inbox.value.inbox);
		await w.inbox(ann, session, (held, ctx) => held.setInbox!({ inbox: "open" }, ctx));
		await w.s.n.things.setPrivate({ workspace: session, private: true }, context);
		assert.equal(await inbox(), "replies");
		await w.asAgents(peer, thing, async (ref, ctx) => {
			await refusedWith(ref.send!(sending(session), ctx), "takes only replies");
		});
		await w.s.n.things.setPrivate({ workspace: session, private: false }, context);
		assert.equal(await inbox(), "open");
	});
});

describe("list", () => {
	it("reads more sessions than one page a page at a time, each named once", async () => {
		const place = await w.place("Many");
		const thing = await w.override(place);
		const sessions: SessionId[] = [];
		for (let n = 0; n <= PAGE + 4; n++) sessions.push(await w.session(`S${n}`, place));
		const [first, ...others] = sessions as [SessionId, ...SessionId[]];
		const pages = await w.asAgents(first, thing, async (ref, ctx) => {
			const one = await ref.list!({}, ctx);
			assert.ok(one.next !== undefined, "more follow");
			const two = await ref.list!({ cursor: one.next }, ctx);
			return [one, two];
		});
		assert.deepEqual(pages.flatMap((page) => page.sessions.map(({ session }) => session)).sort(), [...others].sort());
		assert.equal(pages[1]!.next, undefined, "the second page is the last");
	});

	it("names the sessions the caller may reply to, live ones only", async () => {
		const place = await w.place("Owed");
		const thing = await w.override(place);
		const caller = await w.session("Caller", place);
		const asker = await w.session("Asker", place, { private: true });
		const gone = await w.session("Gone", place);
		await w.s.n.host.root(async (ctx) => {
			const store = await ctx.get(A2AStore, {});
			await store.started({ request: "a2a:asker:1", from: asker, to: caller }, ctx);
			await store.started({ request: "a2a:asker:2", from: asker, to: caller }, ctx);
			await store.started({ request: "a2a:gone:1", from: gone, to: caller }, ctx);
		}, context);
		await w.s.n.things.setArchived({ parent: place, workspace: gone, archived: true }, context);
		assert.deepEqual(rows(await listAll(caller, thing)), [`reply  ${asker}`]);
	});

	it("names a session the caller may start with once, never again as one it may reply to", async () => {
		const place = await w.place("Both");
		const thing = await w.override(place);
		const caller = await w.session("Caller", place);
		const peer = await w.session("Peer", place);
		await w.s.n.host.root(
			async (ctx) => (await ctx.get(A2AStore, {})).started({ request: "a2a:peer:1", from: peer, to: caller }, ctx),
			context,
		);
		assert.deepEqual(rows(await listAll(caller, thing)), [`start network ${peer}`]);
	});

	it("names no session to reply to while the caller's send is switched off", async () => {
		const place = await w.place("Silent");
		const thing = await w.override(place, ["send"]);
		const caller = await w.session("Caller", place);
		const asker = await w.session("Asker", place, { private: true });
		await w.s.n.host.root(
			async (ctx) =>
				(await ctx.get(A2AStore, {})).started({ request: "a2a:silent:1", from: asker, to: caller }, ctx),
			context,
		);
		assert.deepEqual(rows(await listAll(caller, thing)), []);
	});

	it("refuses a cursor it never answered", async () => {
		await w.asAgents(tree.s1, tree.network, async (ref, ctx) => {
			await refused(ref.list!({ cursor: "{}" }, ctx), "invalid");
			await refused(ref.list!({ cursor: "not json" }, ctx), "invalid");
		});
	});
});

describe("a session as the facts read it", () => {
	it("is no live one once archived or removed, or for a workspace of another kind: nothing thrown", async () => {
		const place = await w.place("Facts");
		const archived = await w.session("Archived", place);
		const removed = await w.session("Removed", place);
		const live = await w.session("Live", place);
		await w.s.n.things.setArchived({ parent: place, workspace: archived, archived: true }, context);
		await w.s.n.things.removeWorkspace({ workspace: removed }, context);
		const read = (session: WorkspaceId) => w.s.n.host.root((ctx) => sessionNow(session, ctx), context);
		assert.deepEqual(
			[await read(archived), await read(removed), await read(place), await read(live)],
			[undefined, undefined, undefined, { name: "Live", private: false }],
		);
	});
});

describe("a target as the facts read it", () => {
	it("is gone when it went between its reads (its things list's hold denied), never a failure", async () => {
		const place = await w.place("Going");
		const caller = await w.session("Caller", place);
		const going = await w.session("Going", place);
		const target = await w.s.n.host.root(
			(ctx) =>
				// The things list's hold denied, as for a session archived after its own read.
				targetOf(
					caller,
					going,
					new Proxy(ctx, {
						get: (of, name) =>
							name === "get"
								? (type: { readonly name?: string }, ...rest: unknown[]) =>
										type.name === ThingsList.name
											? Promise.reject(forbidden("test: archived meanwhile"))
											: (of.get as (...args: unknown[]) => unknown)(type, ...rest)
								: bound(of, name),
					}),
				),
			context,
		);
		assert.deepEqual(target, { kind: "gone" });
	});
});

describe("a session archived after its hold answered", () => {
	/**
	 * `ctx` as the facts read through it, archiving session `session` (below `place`) right after the hold of a
	 * `contract` answered, before any member of it is read.
	 */
	const archivingAfter = (ctx: Ctx<PiRoamPrincipal>, contract: string, place: WorkspaceId, session: SessionId) =>
		new Proxy(ctx, {
			get: (of, name) =>
				name === "get"
					? async (type: { readonly name?: string }, ...rest: unknown[]) => {
							const ref = await (of.get as (...args: unknown[]) => Promise<unknown>)(type, ...rest);
							if (type.name === contract)
								await w.s.n.things.setArchived({ parent: place, workspace: session, archived: true }, context);
							return ref;
						}
					: bound(of, name),
		});

	it("is no live session: its info never waited for", async () => {
		const place = await w.place("Archived after");
		const session = await w.session("Session", place);
		const live = await w.s.n.host.root(
			(ctx) => sessionNow(session, archivingAfter(ctx, Workspace.name, place, session)),
			context,
		);
		assert.equal(live, undefined);
	});

	it("is a gone target when it went after its things list's hold answered", async () => {
		const place = await w.place("Archived later");
		const caller = await w.session("Caller", place);
		const session = await w.session("Session", place);
		const target = await w.s.n.host.root(
			(ctx) => targetOf(caller, session, archivingAfter(ctx, ThingsList.name, place, session)),
			context,
		);
		assert.deepEqual(target, { kind: "gone" });
	});
});

describe("a session's lifecycle", () => {
	/** Gives `to` a grant to send back to `from`, as a message `from` sent would. */
	const granted = (from: SessionId, to: SessionId, request: string) =>
		w.s.n.host.root(async (ctx) => (await ctx.get(A2AStore, {})).started({ request, from, to }, ctx), context);

	/** Whether `to` holds a grant to send back to `from`. */
	const owes = (from: SessionId, to: SessionId) =>
		w.s.n.host.root(async (ctx) => (await ctx.get(A2AStore, {})).owes({ from, to }, ctx), context);

	it("refuses a reply while the session it answers is archived, keeping the grant for its restore", async () => {
		const place = await w.place("Restored");
		const thing = await w.override(place);
		const caller = await w.session("Caller", place);
		const asker = await w.session("Asker", place, { private: true });
		await granted(asker, caller, "a2a:restored:1");
		await w.s.n.things.setArchived({ parent: place, workspace: asker, archived: true }, context);
		await w.asAgents(caller, thing, async (ref, ctx) => {
			await refusedWith(ref.send!(sending(asker), ctx), "no live session");
		});
		assert.equal(await owes(asker, caller), true, "the grant stays");
		await w.s.n.things.setArchived({ parent: place, workspace: asker, archived: false }, context);
		assert.deepEqual(rows(await listAll(caller, thing)), [`reply  ${asker}`]);
	});

	it("keeps a grant when the session it answers moves", async () => {
		const place = await w.place("Moving");
		const elsewhere = await w.place("Elsewhere", place);
		const thing = await w.override(place);
		const caller = await w.session("Caller", place);
		const asker = await w.session("Asker", place, { private: true });
		await granted(asker, caller, "a2a:moving:1");
		await w.s.n.things.moveWorkspace({ parent: place, workspace: asker, to: elsewhere }, context);
		assert.deepEqual(rows(await listAll(caller, thing)), [`reply  ${asker}`]);
	});

	it("forgets a session removed for good: its inbox and every grant it gave or holds", async () => {
		const place = await w.place("Removed");
		const gone = await w.session("Gone", place);
		const other = await w.session("Other", place);
		await w.s.n.host.root(async (ctx) => {
			await (await ctx.get(A2AStore, {})).setInbox({ session: gone, inbox: "replies", whilePrivate: false }, ctx);
		}, context);
		await granted(gone, other, "a2a:gone:1");
		await granted(other, gone, "a2a:other:1");
		await w.s.n.things.removeWorkspace({ workspace: gone }, context);
		await eventually(
			async () => [await owes(gone, other), await owes(other, gone)],
			(both) => both.every((owed) => !owed),
		);
		assert.equal(
			await w.s.n.host.root(async (ctx) => (await ctx.get(A2AStore, {})).inboxOf({ session: gone }, ctx), context),
			null,
		);
	});
});

describe("a reload", () => {
	it("keeps a held thing working: the switches and the broker read again", async () => {
		await w.asAgents(tree.s1, tree.network, async (ref, ctx) => {
			await w.s.n.world.reload("pi.agent-to-agent", context);
			assert.deepEqual(
				(await ref.list!({}, ctx)).sessions.map(({ session }) => session),
				[tree.s2],
			);
		});
	});
});
