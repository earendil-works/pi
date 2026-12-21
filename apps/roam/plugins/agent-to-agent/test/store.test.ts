// The agent to agent store (`store.ts`) alone, as the broker writes it: an inbox kept with whether the session was
// Private when set; a message recorded and granted once per request; a reply spending its pair's oldest grant, once per
// request, pending until placed, a spent grant's request kept known; a refused reply taken back (its grant back, its
// request forgotten); the senders a replier owes, each once, in id order after a cursor; a session forgotten with every
// grant it gave or holds and its inbox, others kept. And the plans of its reads (testing.md rule 6): every read of the
// grants by `by_pair` (the inbox's named query `inboxes.ofSession` by its key); none sorts in a temporary B-tree.

import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it } from "node:test";
import { NodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Host,
	openStore,
	type PiRoamPrincipal,
	type Reference,
	Server,
	sqliteBackend,
} from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { assertPlans, first, recorded } from "../../../test/things/plans.ts";
import { A2AStore } from "../own.server.ts";
import { serveStore } from "../store.ts";

/** The store's own facet, alone on a host. */
const STORE = { name: "pi.agent-to-agent", facet: defineFacet((host) => serveStore(host)) };

const ANN = ids.session("ann");
const BOB = ids.session("bob");
const CID = ids.session("cid");

let host: Host<PiRoamPrincipal>;
let close: () => Promise<void>;
let store: Reference<typeof A2AStore>;

/** Opens the store on a SQLite database of `database` (one in memory unless given). */
async function opened(database = new NodeSqliteDatabase(new DatabaseSync(":memory:"))) {
	const chordStore = await openStore(sqliteBackend(database), context);
	host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		store: chordStore,
		onError: (e) => assert.fail(e.kind),
	});
	await host.load([STORE], context);
	store = await host.get(A2AStore, {}, context);
	close = async () => {
		await host.close(context);
		await chordStore.close(context);
	};
}

describe("the store", () => {
	beforeEach(() => opened());

	afterEach(() => close());

	it("keeps an inbox with whether the session was Private when it was set", async () => {
		assert.equal(await store.inboxOf({ session: ANN }, context), null);
		await store.setInbox({ session: ANN, inbox: "replies", whilePrivate: false }, context);
		assert.deepEqual(await store.inboxOf({ session: ANN }, context), { inbox: "replies", whilePrivate: false });
	});

	it("records a message once per request and grants once: a request seen again changes nothing", async () => {
		assert.equal(await store.started({ request: "r1", from: ANN, to: BOB }, context), "message");
		assert.equal(await store.started({ request: "r1", from: ANN, to: BOB }, context), "message");
		assert.equal(await store.sent({ request: "r1" }, context), "message");
		assert.equal(await store.owes({ from: ANN, to: BOB }, context), true, "Bob may answer Ann");
		assert.equal(await store.owes({ from: BOB, to: ANN }, context), false, "a grant goes one way");
		const reply = await store.replied({ request: "b1", from: BOB, to: ANN }, context);
		assert.equal(reply.kind === "spent" && reply.grant.request, "r1");
		assert.deepEqual(await store.replied({ request: "b2", from: BOB, to: ANN }, context), { kind: "none" });
	});

	it("spends a pair's oldest grant per reply, once per request, pending until placed, and keeps a spent grant's request known", async () => {
		await store.started({ request: "r1", from: ANN, to: BOB }, context);
		await store.started({ request: "r2", from: ANN, to: BOB }, context);
		const first = await store.replied({ request: "b1", from: BOB, to: ANN }, context);
		assert.equal(first.kind === "spent" && first.grant.request, "r1", "the oldest first");
		assert.deepEqual(await store.replied({ request: "b1", from: BOB, to: ANN }, context), {
			kind: "known",
			as: "pending",
		});
		await store.placed({ request: "b1" }, context);
		assert.equal(await store.sent({ request: "b1" }, context), "reply", "placed");
		assert.equal(await store.owes({ from: ANN, to: BOB }, context), true, "the second grant stays");
		assert.equal(await store.started({ request: "r1", from: ANN, to: BOB }, context), "message", "r1 grants no more");
		const second = await store.replied({ request: "b2", from: BOB, to: ANN }, context);
		assert.equal(second.kind === "spent" && second.grant.request, "r2");
		assert.equal(await store.owes({ from: ANN, to: BOB }, context), false);
	});

	it("takes back a refused reply: its grant comes back and its request is forgotten", async () => {
		await store.started({ request: "r1", from: ANN, to: BOB }, context);
		const spent = await store.replied({ request: "b1", from: BOB, to: ANN }, context);
		assert.equal(spent.kind, "spent");
		if (spent.kind !== "spent") return;
		await store.unreplied({ request: "b1", grant: spent.grant }, context);
		assert.equal(await store.sent({ request: "b1" }, context), null);
		const again = await store.replied({ request: "b1", from: BOB, to: ANN }, context);
		assert.equal(again.kind === "spent" && again.grant.request, "r1");
	});

	it("names each sender a replier owes once, in id order, after a cursor", async () => {
		const senders = [ANN, CID, ids.session("dan")].sort();
		for (const [at, from] of senders.entries()) {
			await store.started({ request: `a${at}`, from, to: BOB }, context);
			await store.started({ request: `b${at}`, from, to: BOB }, context);
		}
		assert.deepEqual(await store.owedTo({ to: BOB, limit: 10 }, context), senders);
		assert.deepEqual(await store.owedTo({ to: BOB, limit: 2 }, context), senders.slice(0, 2));
		assert.deepEqual(await store.owedTo({ to: BOB, after: senders[1], limit: 10 }, context), senders.slice(2));
	});

	it("forgets a session: its inbox, the grants it gave and holds, its sends' records; others stay", async () => {
		await store.setInbox({ session: ANN, inbox: "open", whilePrivate: true }, context);
		await store.started({ request: "r1", from: ANN, to: BOB }, context);
		await store.started({ request: "r2", from: BOB, to: ANN }, context);
		await store.started({ request: "r3", from: CID, to: BOB }, context);
		await store.forget({ session: ANN }, context);
		await store.forget({ session: ANN }, context);
		assert.equal(await store.inboxOf({ session: ANN }, context), null);
		assert.equal(await store.owes({ from: ANN, to: BOB }, context), false);
		assert.equal(await store.owes({ from: BOB, to: ANN }, context), false);
		assert.equal(await store.owes({ from: CID, to: BOB }, context), true);
		assert.deepEqual(
			[await store.sent({ request: "r1" }, context), await store.sent({ request: "r2" }, context)],
			[null, null],
		);
		assert.equal(await store.sent({ request: "r3" }, context), "message");
	});
});

describe("the plans of the store's reads", () => {
	const recording = recorded(/pi\.agent-to-agent\.store:/);

	beforeEach(() => opened(new NodeSqliteDatabase(recording.database)));

	afterEach(() => close());

	it("read the grants by `by_pair`, and never sort", async () => {
		await store.setInbox({ session: ANN, inbox: "open", whilePrivate: false }, context);
		for (const [at, from] of [ANN, CID].entries()) {
			await store.started({ request: `a${at}`, from, to: BOB }, context);
			await store.started({ request: `b${at}`, from, to: BOB }, context);
		}
		const pair = "pi.agent-to-agent.store:pi.agent-to-agent.grants:by_pair";
		await assertPlans(recording, [
			["inboxes.ofSession", first(store.inboxes.ofSession, { session: ANN }), undefined],
			["owes", [() => store.owes({ from: ANN, to: BOB }, context)], pair],
			["owedTo", [() => store.owedTo({ to: BOB, limit: 3 }, context)], pair],
			["owedTo after", [() => store.owedTo({ to: BOB, after: ANN, limit: 3 }, context)], pair],
		]);
	});
});
