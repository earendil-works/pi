// Tests of principal updates (design §4, "Principal updates"): `host.updatePrincipal` on one host (calls, presence, what
// it refuses), through a relay to workers (their holds told, workers that start or come back later, several devices, what
// objects and calls under way keep), the `principal` message (from the parent only, passed on by a relay), its cost and GC.

import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { hostKind, method, obj, remote, type Static, str } from "../../src/contracts/index.ts";
import type { PrincipalKeyFunction } from "../../src/data/index.ts";
import {
	createHost,
	defineFacet,
	type Facet,
	type FacetHost,
	type Host,
	type HostError,
	type Reference,
} from "../../src/host/index.ts";
import { type Link, memoryLinkPair } from "../../src/link/index.ts";
import { jsonPart, type Message } from "../../src/link/internal.ts";
import { HostLink } from "../../src/remote/host-link.ts";
import { constant } from "../../src/state/index.ts";
import {
	delivered,
	expectCollected,
	forEachCodec,
	framesOf,
	instancesOf,
	RawPeer,
	rejection,
	testCodec,
	transported,
	until,
} from "../support.ts";

/** Every link that opened in this file, weakly. */
const hostLinks = instancesOf(HostLink, "opened");

type P =
	| { kind: "person"; person: string; name: string; signIn?: string }
	| { kind: "worker"; session: string }
	| { kind: "server" };

/** A person is one caller whatever their name and device: the key an update must keep. */
const key: PrincipalKeyFunction<P> = (p) =>
	p.kind === "person" ? `person:${p.person}` : p.kind === "worker" ? `worker:${p.session}` : "server";

const Server = hostKind("server");
const Session = hostKind("session", { id: str() });

const Who = obj({ name: str(), signIn: str(), made: str() });
type Who = Static<typeof Who>;

/**
 * On a session's worker: who calls (`made`: the name the object's factory got), directly, through the object's own
 * reference (`peer`) or one its call takes (`peerOfCall`).
 */
const Chat = remote("test.chat", {
	version: 1,
	params: { session: str() },
	hostAddress: ({ session }) => Session({ id: session }),
	state: { title: str() },
	methods: {
		who: method(undefined, Who),
		wait: method(undefined, Who),
		peer: method(undefined, Who),
		peerOfCall: method(undefined, Who),
	},
});

/** Beside `Chat`, held by it. */
const Peer = remote("test.peer", {
	version: 1,
	params: { session: str() },
	hostAddress: ({ session }) => Session({ id: session }),
	methods: { who: method(undefined, Who) },
});

/** On the server: who calls it, and who its references to a worker's `Chat` act for there. */
const Desk = remote("test.desk", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	methods: { who: method(undefined, Who), own: method(undefined, Who), ofCall: method(undefined, Who) },
});

const nameOf = (p: P | undefined): string => (p?.kind === "person" ? p.name : (p?.kind ?? "nobody"));
const whoOf = (p: P | undefined, made: P): Who => ({
	name: nameOf(p),
	signIn: p?.kind === "person" ? (p.signIn ?? "") : "",
	made: nameOf(made),
});

/** The calls of `wait` under way, each with what lets it answer. */
type Gates = { readonly open: (() => void)[] };

function serveChat(h: FacetHost<P>, gates: Gates): void {
	h.serve(Peer, (_, made) => ({ who: async (ctx) => whoOf(ctx.principal, made) }));
	h.serve(Chat, ({ session }, made, self) => {
		const peer = self.get(Peer, { session });
		return {
			title: constant("chat"),
			who: async (ctx) => whoOf(ctx.principal, made),
			wait: async (ctx) => {
				await new Promise<void>((resolve) => gates.open.push(resolve));
				return whoOf(ctx.principal, made);
			},
			peer: async (ctx) => peer.who(ctx),
			peerOfCall: async (ctx) => (await ctx.get(Peer, { session })).who(ctx),
		};
	});
}

const serveDesk = (h: FacetHost<P>): void =>
	h.serve(Desk, (_, made, self) => {
		const chat = self.get(Chat, { session: "S1" });
		return {
			who: async (ctx) => whoOf(ctx.principal, made),
			own: async (ctx) => chat.who(ctx),
			ofCall: async (ctx) => (await ctx.get(Chat, { session: "S1" })).who(ctx),
		};
	});

/** `link`, recording the messages sent on it, decoded, in `sent`. */
function recorded(link: Link, sent: Message[]): Link {
	const codec = testCodec();
	return {
		send: (bytes) => {
			sent.push(codec.decode(bytes));
			link.send(bytes);
		},
		onMessage: (listener) => link.onMessage(listener),
		close: () => link.close(),
		onClose: (listener) => link.onClose(listener),
	};
}

/** A server routing `Session` to in-process workers, and tabs on it; `beforeLoad` holds back a worker's load. */
async function world(options: { readonly beforeLoad?: Promise<void> } = {}) {
	const gates: Gates = { open: [] };
	const errors: HostError[] = [];
	const onError = (error: HostError): void => void errors.push(error);
	/** What the server sent each worker, by session, in the order the workers started. */
	const sent: Message[][] = [];
	const workers: Host<P>[] = [];
	const routeLinks: Link[] = [];
	const server = createHost<P>({ address: Server(), principal: { kind: "server" }, principalKey: key, onError });
	server.route(
		Session,
		{
			authorize: () => true,
			resolve: async (address) => {
				const session = address.params.id;
				const [up, down] = memoryLinkPair();
				const worker = createHost<P>({
					address,
					principal: { kind: "worker", session },
					principalKey: key,
					onError,
				});
				worker.connect(up, { principal: { kind: "server" }, codec: testCodec(), trusted: true }, context);
				const facet: Facet<P> = defineFacet<P>((h) => serveChat(h, gates));
				void (async () => {
					await options.beforeLoad;
					await worker.load([{ name: "@test/chat", facet }], context);
				})();
				workers.push(worker);
				const messages: Message[] = [];
				sent.push(messages);
				const link = recorded(down, messages);
				routeLinks.push(link);
				return { link, principal: { kind: "worker", session } as const, codec: testCodec(), trusted: true };
			},
		},
		context,
	);
	await server.load([{ name: "@test/desk", facet: defineFacet<P>(serveDesk) }], context);
	const tab = async (principal: P) => {
		const host = createHost<P>({ onError });
		await host.load([], context);
		const [a, b] = memoryLinkPair();
		server.accept(a, { principal, codec: testCodec() }, context);
		host.connect(b, { principal: { kind: "server" }, codec: testCodec() }, context);
		return { host, chat: () => host.get(Chat, { session: "S1" }, context), link: a };
	};
	const rename = (person: string, name: string): void =>
		server.updatePrincipal((p) => (p.kind === "person" && p.person === person ? { ...p, name } : undefined), context);
	/** The `principal` messages the server sent the worker started as number `index`. */
	const told = (index = 0) => (sent[index] ?? []).filter((message) => message.kind === "principal");
	return { server, workers, sent, told, routeLinks, tab, rename, gates, errors };
}

const ann = (name: string, signIn = "laptop"): P => ({ kind: "person", person: "ann", name, signIn });

/** The states `ref` was in, from now on. */
async function statesOf(ref: Pick<Reference<typeof Chat>, "state">): Promise<string[]> {
	const states: string[] = [];
	(await ref.state.watch(context)).start(async (call) => {
		if (call.kind === "value") states.push(call.value.kind);
	});
	return states;
}

forEachCodec(() => {
	describe("updatePrincipal on one host", () => {
		it("is what calls that start after it see, on the same link and hold", async () => {
			const w = await world();
			const tab = await w.tab(ann("Mario"));
			const desk = await tab.host.get(Desk, {}, context);
			expect(await desk.who(context)).toEqual({ name: "Mario", signIn: "laptop", made: "Mario" });
			w.rename("ann", "Leo");
			// The object lives on: its factory's principal is that of its run.
			expect(await desk.who(context)).toEqual({ name: "Leo", signIn: "laptop", made: "Mario" });
			expect(w.errors).toEqual([]);
		});

		it("refuses another kind or principal key before any link changed: nobody becomes someone else", async () => {
			const w = await world();
			const first = await w.tab(ann("Mario"));
			const second = await w.tab({ kind: "person", person: "kim", name: "Kim" });
			const desks = [await first.host.get(Desk, {}, context), await second.host.get(Desk, {}, context)] as const;
			const become =
				(to: P) =>
				(p: P): P =>
					p.kind === "person" && p.person === "kim" ? to : { ...p };
			for (const to of [ann("Ann"), { kind: "server" } as const]) {
				expect(() => w.server.updatePrincipal(become(to), context)).toThrow(
					expect.objectContaining({ code: "invalid", reason: "args" }),
				);
			}
			// The first link's answer was fine: it is not applied either.
			expect(() =>
				w.server.updatePrincipal(
					(p) => (p.kind === "person" ? { ...p, name: "X", person: "ann" } : undefined),
					context,
				),
			).toThrow("person:kim would become another party");
			expect((await desks[0].who(context)).name).toBe("Mario");
			expect((await desks[1].who(context)).name).toBe("Kim");
		});

		it("refuses a function that changes the principal it was given into another's, also with no hold on the link yet", async () => {
			for (const held of [false, true]) {
				const w = await world();
				const tab = await w.tab(ann("Mario"));
				if (held) await tab.host.get(Desk, {}, context);
				const become = (p: P): P => Object.assign(p, { person: "kim" });
				expect(() => w.server.updatePrincipal(become, context)).toThrow("person:ann would become another party");
			}
		});

		it("refuses another kind also where both kinds have one key", async () => {
			const host = createHost<P>({
				address: Server(),
				principal: { kind: "server" },
				principalKey: () => "all",
				onError: () => {},
			});
			await host.load([], context);
			host.accept(memoryLinkPair()[0], { principal: ann("Mario") }, context);
			expect(() => host.updatePrincipal(() => ({ kind: "server" }), context)).toThrow("another party");
		});

		it("changes nothing for a person without a link, and is never asked for the parent or the host itself", async () => {
			const w = await world();
			const tab = await w.tab(ann("Mario"));
			await tab.chat();
			const asked: P[] = [];
			w.server.updatePrincipal((p) => {
				asked.push(p);
				return undefined;
			}, context);
			expect(asked).toEqual([ann("Mario"), { kind: "worker", session: "S1" }]);
			w.workers[0]!.updatePrincipal(() => {
				throw new Error("asked for the parent");
			}, context);
			w.rename("nobody", "Leo");
			await transported();
			expect(w.told()).toEqual([]);
		});

		it("replaces the presence entries where they are, one splice each", async () => {
			const w = await world();
			const kim: P = { kind: "person", person: "kim", name: "Kim" };
			// Asked first: the list is in the order the references bind.
			const references = w.server.references(Desk);
			for (const p of [ann("Mario"), kim, ann("Mario", "phone")]) await (await w.tab(p)).host.get(Desk, {}, context);
			const frames = framesOf(await references.watch(context));
			const names = () => references.value.map(({ principal }) => nameOf(principal));
			w.rename("ann", "Leo");
			await delivered();
			expect(names()).toEqual(["Leo", "Kim", "Leo"]);
			expect(frames.map(([, ops]) => ops.map((op) => op.slice(0, 4)))).toEqual([
				[
					["p", [], 0, 1],
					["p", [], 2, 1],
				],
			]);
			// The frame's value is the same list.
			expect(frames[0]![0].map(({ principal }) => nameOf(principal))).toEqual(["Leo", "Kim", "Leo"]);
		});
	});

	describe("updatePrincipal through a relay", () => {
		it("reaches the worker's holds: the next call has the new name, a call under way keeps its own and finishes", async () => {
			const w = await world();
			const tab = await w.tab(ann("Mario"));
			const chat = await tab.chat();
			const states = await statesOf(chat);
			expect((await chat.who(context)).name).toBe("Mario");
			const under = chat.wait(context);
			await until(() => w.gates.open.length === 1);
			w.rename("ann", "Leo");
			expect(await chat.who(context)).toEqual({ name: "Leo", signIn: "laptop", made: "Mario" });
			w.gates.open[0]!();
			expect((await under).name).toBe("Mario");
			// One message, naming the hold; nothing closed, nothing bound again.
			expect(w.told()).toEqual([
				{ kind: "principal", origin: expect.any(Number), holds: [0], principal: ann("Leo") },
			]);
			expect(states.filter((state) => state !== "live")).toEqual([]);
			expect(w.sent[0]!.filter(({ kind }) => kind === "hold")).toHaveLength(1);
			expect(w.sent).toHaveLength(1);
			expect(w.errors).toEqual([]);
		});

		it("keeps each device's own fields, and leaves other persons and their workers alone", async () => {
			const w = await world();
			const laptop = await (await w.tab(ann("Mario"))).chat();
			const phone = await (await w.tab(ann("Mario", "phone"))).chat();
			const other = await w.tab({ kind: "person", person: "kim", name: "Kim", signIn: "kim" });
			const kims = await other.chat();
			const elsewhere = await other.host.get(Chat, { session: "S2" }, context);
			w.rename("ann", "Leo");
			expect(await laptop.who(context)).toMatchObject({ name: "Leo", signIn: "laptop" });
			expect(await phone.who(context)).toMatchObject({ name: "Leo", signIn: "phone" });
			expect(await kims.who(context)).toMatchObject({ name: "Kim", signIn: "kim" });
			expect(await elsewhere.who(context)).toMatchObject({ name: "Kim", signIn: "kim" });
			// One per device at the worker they use, none at the other.
			expect(w.told(0)).toHaveLength(2);
			expect(w.told(1)).toEqual([]);
		});

		it("arrives in order: of two updates the later one stays", async () => {
			const w = await world();
			const chat = await (await w.tab(ann("Mario"))).chat();
			w.rename("ann", "Leo");
			w.rename("ann", "Lia");
			expect((await chat.who(context)).name).toBe("Lia");
		});

		it("names the new principal on a hold made while it passed: a worker starting, one started anew", async () => {
			const loading = Promise.withResolvers<void>();
			const w = await world({ beforeLoad: loading.promise });
			const tab = await w.tab(ann("Mario"));
			const starting = tab.chat();
			// Before the route's link exists: the hold goes out with the new principal.
			w.rename("ann", "Leo");
			await until(() => w.workers.length === 1);
			await transported();
			// Held at a worker that has not loaded: its hold waits there, and is told.
			w.rename("ann", "Lia");
			loading.resolve();
			const chat = await starting;
			expect(await chat.who(context)).toEqual({ name: "Lia", signIn: "laptop", made: "Lia" });
			// The worker's link drops: the next worker's hold carries it.
			w.routeLinks[0]!.close();
			w.rename("ann", "Zoe");
			await until(() => w.workers.length === 2);
			expect(await chat.who(context)).toEqual({ name: "Zoe", signIn: "laptop", made: "Zoe" });
		});

		it("leaves an object's own work the principal it was made with, as its factory's; a reference taken by a new call has the new one", async () => {
			const w = await world();
			const tab = await w.tab(ann("Mario"));
			const [desk, chat] = [await tab.host.get(Desk, {}, context), await tab.chat()];
			const names = async () => {
				const answers = [desk.own, chat.peer, desk.ofCall, chat.peerOfCall].map((call) => call(context));
				return (await Promise.all(answers)).map(({ name }) => name);
			};
			expect(await names()).toEqual(["Mario", "Mario", "Mario", "Mario"]);
			w.rename("ann", "Leo");
			expect(await names()).toEqual(["Mario", "Mario", "Leo", "Leo"]);
		});

		it("holds twice at most while a call from before it runs, whose references keep its principal, and once after it", async () => {
			const Waits = remote("test.waits", {
				version: 1,
				params: {},
				hostAddress: () => Server(),
				methods: { run: method(undefined, Who) },
			});
			const w = await world();
			const release = Promise.withResolvers<void>();
			let running = 0;
			await w.server.reload(
				[
					{
						name: "@test/waits",
						facet: defineFacet<P>((h) =>
							h.serve(Waits, () => ({
								run: async (ctx) => {
									const chat = await ctx.get(Chat, { session: "S1" });
									running++;
									await release.promise;
									return chat.who(ctx);
								},
							})),
						),
					},
				],
				context,
			);
			const waits = await (await w.tab(ann("Mario"))).host.get(Waits, {}, context);
			const before = waits.run(context);
			await until(() => running === 1);
			w.rename("ann", "Leo");
			const after = waits.run(context);
			await until(() => running === 2);
			const held = () => w.workers[0]!.references(Chat).value.map(({ principal }) => nameOf(principal));
			expect(held()).toEqual(["Mario", "Leo"]);
			release.resolve();
			expect([(await before).name, (await after).name]).toEqual(["Mario", "Leo"]);
			await until(() => held().length === 0);
		});
	});

	describe("the principal message", () => {
		/** A host serving `Chat` for session S1 and routing the others to raw peers; `peer` is its parent or its child. */
		async function peered(role: "parent" | "child") {
			const routed: RawPeer[] = [];
			const errors: HostError[] = [];
			const host = createHost<P>({
				address: Session({ id: "S1" }),
				principal: { kind: "worker", session: "S1" },
				principalKey: key,
				onError: (error) => errors.push(error),
			});
			host.route(
				Session,
				{
					authorize: () => true,
					resolve: async () => {
						const [a, b] = memoryLinkPair();
						routed.push(new RawPeer(b));
						return { link: a, principal: { kind: "worker", session: "S2" }, codec: testCodec() };
					},
				},
				context,
			);
			await host.load([{ name: "@test/chat", facet: defineFacet<P>((h) => serveChat(h, { open: [] })) }], context);
			const [a, b] = memoryLinkPair();
			if (role === "parent") host.connect(a, { principal: { kind: "server" }, codec: testCodec() }, context);
			else host.accept(a, { principal: ann("Mario"), codec: testCodec() }, context);
			const peer = new RawPeer(b);
			await peer.next("hello");
			const hold = (id: number, session: string): void =>
				peer.send({
					kind: "hold",
					...(role === "parent" ? { origin: 7 } : {}),
					hold: id,
					type: Chat.name,
					version: Chat.version,
					fingerprint: Chat.fingerprint,
					params: jsonPart({ session }),
					address: { kind: "session", params: { id: session } },
					principal: ann("Mario"),
				});
			const names = () => host.references(Chat).value.map(({ principal }) => nameOf(principal));
			return { host, peer, hold, routed, errors, names };
		}

		it("names holds: only those change, unknown ids are ignored, and a relay passes it on with its own origin", async () => {
			const { host, peer, hold, routed, names } = await peered("parent");
			hold(0, "S1");
			hold(1, "S1");
			hold(2, "S2");
			await until(() => names().length === 2 && routed[0]?.kinds().includes("hold") === true);
			const relayed = await routed[0]!.next("hold");
			expect(relayed.principal).toEqual(ann("Mario"));
			peer.send({ kind: "principal", origin: 7, holds: [1, 2, 99], principal: ann("Leo") });
			expect(await routed[0]!.next("principal")).toEqual({
				kind: "principal",
				origin: relayed.origin,
				holds: [2],
				principal: ann("Leo"),
			});
			expect(names()).toEqual(["Mario", "Leo"]);
			// An origin without holds: nothing to tell.
			peer.send({ kind: "principal", origin: 8, holds: [0], principal: ann("Leo") });
			await transported();
			expect(names()).toEqual(["Mario", "Leo"]);
			expect(peer.closed).toBe(false);
			await host.close(context);
		});

		it("from a tab changes nothing: it cannot say who it is", async () => {
			const { host, peer, hold, routed, errors, names } = await peered("child");
			hold(0, "S1");
			hold(1, "S2");
			await until(() => names().length === 1 && routed[0]?.kinds().includes("hold") === true);
			peer.send({ kind: "principal", holds: [0, 1], principal: { kind: "server" } });
			await transported();
			expect(names()).toEqual(["Mario"]);
			expect(routed[0]!.kinds()).not.toContain("principal");
			expect([peer.closed, errors]).toEqual([false, []]);
			await host.close(context);
		});

		it("is not sent to a parent, which asks nobody below it who they are", async () => {
			const host = createHost<P>({
				address: Session({ id: "S1" }),
				principal: { kind: "worker", session: "S1" },
				principalKey: key,
				onError: () => {},
			});
			await host.load([], context);
			const [up, down] = memoryLinkPair();
			host.connect(up, { principal: { kind: "server" }, codec: testCodec() }, context);
			const parent = new RawPeer(down);
			const child = createHost<P>({ onError: () => {} });
			await child.load([], context);
			const [a, b] = memoryLinkPair();
			host.accept(a, { principal: ann("Mario"), codec: testCodec() }, context);
			child.connect(b, { principal: { kind: "server" }, codec: testCodec() }, context);
			child.hold(Desk, {}, context);
			await parent.next("hold");
			host.updatePrincipal((p) => (p.kind === "person" ? { ...p, name: "Leo" } : undefined), context);
			await transported();
			expect(parent.kinds()).not.toContain("principal");
			await host.close(context);
		});

		it("from a worker changes nothing at the server", async () => {
			const { host, routed, hold, names } = await peered("child");
			hold(0, "S2");
			await until(() => routed.length === 1);
			routed[0]!.send({
				kind: "hold",
				hold: 0,
				type: Chat.name,
				version: Chat.version,
				fingerprint: Chat.fingerprint,
				params: jsonPart({ session: "S1" }),
				address: { kind: "session", params: { id: "S1" } },
			});
			await until(() => names().length === 1);
			routed[0]!.send({ kind: "principal", holds: [0], principal: ann("Leo") });
			await transported();
			expect(names()).toEqual(["worker"]);
			await host.close(context);
		});
	});
});

describe("what an update costs and keeps", () => {
	it("sends one message per device and worker, however many holds it names, and none to a worker without any", async () => {
		const w = await world();
		const tab = await w.tab(ann("Mario"));
		await tab.chat();
		await tab.host.get(Peer, { session: "S1" }, context);
		await tab.host.get(Chat, { session: "S2" }, context);
		await (await w.tab({ kind: "person", person: "kim", name: "Kim" })).host.get(Chat, { session: "S3" }, context);
		w.rename("ann", "Leo");
		await transported();
		expect(w.told(0).map((message) => message.kind === "principal" && message.holds)).toEqual([[0, 1]]);
		expect(w.told(1)).toHaveLength(1);
		expect(w.told(2)).toEqual([]);
	});

	it("keeps nothing of a closed link or of the principals it had (GC)", async () => {
		const { w, refs } = await (async () => {
			const w = await world();
			const opened = hostLinks.length;
			const tab = await w.tab(ann("Mario"));
			const chat = await tab.chat();
			const next: WeakRef<P>[] = [];
			w.server.updatePrincipal((p) => {
				if (p.kind !== "person") return undefined;
				const renamed = { ...p, name: "Leo" };
				next.push(new WeakRef(renamed));
				return renamed;
			}, context);
			await chat.who(context);
			// The server's end of the tab's link.
			const links = hostLinks.slice(opened, opened + 1);
			await tab.host.close(context);
			await transported();
			expect(await rejection(chat.who(context))).toMatchObject({ code: "released" });
			return { w, refs: [...links, ...next] };
		})();
		await expectCollected(...refs);
		expect(w.workers[0]!.references(Chat).value).toEqual([]);
	});
});
