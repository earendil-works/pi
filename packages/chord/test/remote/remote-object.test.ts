import { InMemoryTelemetryContext } from "@earendil-works/pi-telemetry";
import { describe, expect, it, vi } from "vitest";
import { BACKGROUND_CONTEXT as context, withCancel, withTelemetry } from "../../src/context/index.ts";
import {
	type Address,
	arr,
	type Contract,
	evolve,
	hostKind,
	type IntegerSchema,
	int,
	local,
	method,
	obj,
	remote,
	str,
	whileFollowed,
} from "../../src/contracts/index.ts";
import { currentVersion } from "../../src/contracts/internal.ts";
import { ChordError, PluginError } from "../../src/data/index.ts";
import { defineDocument } from "../../src/documents/index.ts";
import {
	allow,
	createHost,
	defineFacet,
	type FacetHost,
	type Host,
	type HostError,
	type Reference,
} from "../../src/host/index.ts";
import { resolveWatchable } from "../../src/host/reference.ts";
import { type Link, memoryLinkPair } from "../../src/link/index.ts";
import { DeflatedPart, jsonPart, wireError } from "../../src/link/internal.ts";
import { nodeCompression } from "../../src/node/compression.ts";
import { Path } from "../../src/remote/path.ts";
import { RemoteObject } from "../../src/remote/remote-object.ts";
import { constant } from "../../src/state/index.ts";
import type { Watchable } from "../../src/watch.ts";
import {
	bindHold,
	bindNext,
	changesOf,
	delivered,
	EDITOR,
	expectCollected,
	failures,
	fakeTimers,
	forEachCodec,
	framesOf,
	grantOf,
	instancesOf,
	linked,
	MATCH_PLAYER,
	Match,
	metered,
	NOTES_GRANTED,
	Notes,
	PlacedNotes,
	partValue,
	pendingWatch,
	RawPeer,
	rawParent,
	rawProvider,
	rejection,
	relayed,
	Server,
	Session,
	serveNotes,
	statesOf,
	type TestPrincipal,
	testCodec,
	tickLabel,
	transported,
	valuesOf,
	waitLive,
	wireNames,
} from "../support.ts";

/** A counter document of the remote types defined in tests. */
const Counter = defineDocument("counter", { schema: obj({ n: int() }), version: 1, initial: () => ({ n: 0 }) });

forEachCodec(() => {
	describe("a hold over the parent link", () => {
		it("reject a broken failure at once", async () => {
			const Broken = remote("app.broken", {
				version: 1,
				params: {},
				hostAddress: () => Server(),
				state: { n: int() },
			});
			const { client } = await linked((h) =>
				h.serve(Broken, () => {
					throw new Error("factory threw");
				}),
			);
			expect(await rejection(client.get(Broken, {}, context, { readyTimeout: 5_000 }))).toEqual({
				code: "unavailable",
				message: "app.broken: factory threw",
			});
		});

		it("gone: the reference ends keeping its last values (read or not), its pending calls reject with the error", async () => {
			const { client, peer } = await rawProvider();
			const got = client.get(Notes, { session: "S1" }, context);
			const hold = await bindNext(peer, [{ text: "a" }]);
			const notes = await got;
			const watch = await notes.notes.watch(context);
			const call = notes.wait(context);
			await peer.next("call");
			peer.send({
				kind: "gone",
				hold,
				error: { kind: "chord", error: { code: "released", reason: "ended", message: "app.notes(S1): ended" } },
			});
			expect(await rejection(call)).toEqual({ code: "released", reason: "ended", message: "app.notes(S1): ended" });
			expect(await watch.closed).toEqual({ kind: "ended" });
			// Watched and unread alike: what the replicas had when the hold went.
			expect([notes.notes.value, notes.count.value]).toEqual([[{ text: "a" }], 1]);
			expect(notes.state.value).toMatchObject({ kind: "ended", error: { message: "app.notes(S1): ended" } });
		});

		it("two references from one host with one key share one hold; another key is another hold", async () => {
			const { client, peer } = await rawProvider();
			const first = client.get(Notes, { session: "S1" }, context);
			const second = client.get(Notes, { session: "S1" }, context);
			const other = client.get(Notes, { session: "S2" }, context);
			expect(await bindNext(peer)).toBe(0);
			expect(await bindNext(peer)).toBe(1);
			await Promise.all([first, second, other]);
			expect(peer.kinds().filter((kind) => kind === "hold")).toEqual([]);
		});

		it("a member failure fails only that replica: reads throw it, its watch gets a failure call and stays open; the others update", async () => {
			const { client, peer } = await rawProvider();
			const got = client.get(Notes, { session: "S1" }, context);
			const hold = await bindNext(peer);
			const notes = await got;
			const count = changesOf(await notes.count.watch(context));
			const list = framesOf(await notes.notes.watch(context));
			const failed = [{ member: EDITOR.state.count!, error: wireError(new PluginError("derive", "count threw")) }];
			const members = [{ member: EDITOR.state.notes!, ops: jsonPart([["p", [], 0, 0, [{ text: "a" }]]]) }];
			peer.send({ kind: "state", holds: [{ hold, members, failed, retired: [], fresh: [] }] });
			await delivered();
			expect(count).toEqual([{ kind: "failed", error: expect.objectContaining({ code: "derive" }) }]);
			expect(list).toEqual([[[{ text: "a" }], [["p", [], 0, 0, [{ text: "a" }]]]]]);
			expect(() => notes.count.value).toThrow("count threw");
			// The provider's derive healed: its next value is a root replacement, in the same hold.
			const healed = [{ member: EDITOR.state.count!, ops: jsonPart([["r", 1]]) }];
			peer.send({ kind: "state", holds: [{ hold, members: healed, failed: [], retired: [], fresh: [] }] });
			await delivered();
			expect(notes.count.value).toBe(1);
			expect(count.at(-1)).toEqual({ kind: "value", value: 1, ops: [["r", 1]], retired: false });
		});
	});

	describe("retired members", () => {
		it("reach the replicas' watches with the flag: with the member's ops, or alone", async () => {
			const { client, peer } = await rawProvider();
			const got = client.get(Notes, { session: "S1" }, context);
			const hold = await bindNext(peer, [{ text: "a" }]);
			const notes = await got;
			const list = changesOf(await notes.notes.watch(context));
			const count = changesOf(await notes.count.watch(context));
			const members = [{ member: EDITOR.state.notes!, ops: jsonPart([["r", []]]) }];
			const retired = [EDITOR.state.notes!, EDITOR.state.count!];
			peer.send({ kind: "state", holds: [{ hold, members, failed: [], retired, fresh: [] }] });
			await delivered();
			expect(list).toEqual([{ kind: "value", value: [], ops: [["r", []]], retired: true }]);
			expect(count).toEqual([{ kind: "value", value: 1, ops: [], retired: true }]);
		});

		it("of a failed member wait for its next value: never read from the failed replica; the link stays open", async () => {
			const { client, peer, errors } = await rawProvider();
			const got = client.get(Notes, { session: "S1" }, context);
			const hold = await bindNext(peer, [{ text: "a" }]);
			const notes = await got;
			const count = changesOf(await notes.count.watch(context));
			const member = EDITOR.state.count!;
			const failed = [{ member, error: wireError(new PluginError("derive", "count threw")) }];
			peer.send({ kind: "state", holds: [{ hold, members: [], failed, retired: [], fresh: [] }] });
			// A retirement alone (no ops) of the failed member, then its healed value.
			peer.send({ kind: "state", holds: [{ hold, members: [], failed: [], retired: [member], fresh: [] }] });
			await delivered();
			const value = [{ member, ops: jsonPart([["r", 5]]) }];
			peer.send({ kind: "state", holds: [{ hold, members: value, failed: [], retired: [], fresh: [] }] });
			await transported();
			expect([peer.closed, notes.state.value, errors]).toEqual([false, { kind: "live" }, []]);
			expect(count).toEqual([
				{ kind: "failed", error: expect.objectContaining({ message: "count threw" }) },
				{ kind: "value", value: 5, ops: [["r", 5]], retired: true },
			]);
		});

		it.each([
			["names a member outside the grant", [7]],
			["names a member twice", [EDITOR.state.count!, EDITOR.state.count!]],
		])("that %s closes the link", async (_, retired) => {
			const { client, peer, errors } = await rawProvider();
			const got = client.get(Notes, { session: "S1" }, context);
			const hold = await bindNext(peer);
			await got;
			peer.send({ kind: "state", holds: [{ hold, members: [], failed: [], retired, fresh: [] }] });
			await transported();
			expect(peer.closed).toBe(true);
			expect(errors.map(({ kind }) => kind)).toEqual(["protocol_error"]);
		});
	});

	describe("a wide state frame (review of aeceda143)", () => {
		it("costs about as much per member at 16,384 members as at 256: no scan per member", async () => {
			const costs: number[] = [];
			for (const count of [256, 16_384]) {
				const names = Array.from({ length: count }, (_, index) => `v${index.toString().padStart(5, "0")}`);
				const Wide = remote(`app.wide${count}`, {
					version: 1,
					params: {},
					hostAddress: () => Server(),
					state: Object.fromEntries(names.map((name) => [name, int()])) as Record<string, IntegerSchema>,
				});
				const { client, peer } = await rawProvider();
				try {
					const ref = client.hold(Wide, {}, context) as unknown as Record<string, { readonly value: unknown }>;
					const { hold } = await peer.next("hold");
					const values = names.map((_, member) => ({ member, value: jsonPart(1) }));
					peer.send({ kind: "bound", holds: [{ hold, granted: [], members: values, failed: [] }] });
					await transported();
					const frames = [2, 3].map((n) => ({
						kind: "state" as const,
						holds: [
							{
								hold,
								members: names.map((_, member) => ({ member, ops: jsonPart([["r", n]]) })),
								retired: [],
								fresh: [],
								failed: [],
							},
						],
					}));
					const samples: number[] = [];
					for (let run = 0; run < 14; run++) {
						const started = performance.now();
						peer.send(frames[run % 2]!);
						await transported();
						if (run >= 5) samples.push(((performance.now() - started) * 1000) / count);
						expect(ref[names[0]!]!.value).toBe((run % 2) + 2);
					}
					costs.push(samples.sort((a, b) => a - b)[4]!);
				} finally {
					await client.close(context);
				}
			}
			// A scan per member made it 10 times as much per member (18.6 against 1.9 µs).
			expect(costs[1]! / costs[0]!).toBeLessThan(3.25);
		});
	});

	describe("granted sets", () => {
		it("are shared by the remote objects of a version granted the same, and found again while one has it", async () => {
			const { client, peer } = await rawProvider();
			const a = client.hold(Notes, { session: "S1" }, context);
			await bindNext(peer);
			const b = client.hold(Notes, { session: "S2" }, context);
			await bindNext(peer);
			await transported();
			expect(grantOf(a)).toEqual(NOTES_GRANTED);
			expect(b.granted).toBe(a.granted);
			// Another grant has its own set; the first one's is found again while `b` keeps it.
			const c = client.hold(Notes, { session: "S3" }, context);
			const { hold } = await peer.next("hold");
			const members = [
				{ member: wireNames(Notes).state.notes!, value: jsonPart([]) },
				{ member: wireNames(Notes).state.count!, value: jsonPart(0) },
			];
			peer.send({ kind: "bound", holds: [{ hold, granted: wireNames(Notes).granted, members, failed: [] }] });
			await transported();
			expect(grantOf(c)).toEqual([]);
			expect(c.granted).not.toBe(a.granted);
			a.release();
			const d = client.hold(Notes, { session: "S4" }, context);
			await bindNext(peer);
			await transported();
			expect(d.granted).toBe(b.granted);
		});

		it("are kept by no version: a set goes once no binding has it", async () => {
			// A type of its own: another test's live reference granted the same would keep a set of `Notes`.
			const Granted = remote("app.granted-set", {
				version: 1,
				params: { id: str() },
				hostAddress: () => Server(),
				state: { n: int() },
				methods: { go: method() },
				ticks: { goer: { gives: ["go"] } },
			});
			const { client, peer } = await rawProvider();
			const set = await (async () => {
				const ref = client.hold(Granted, { id: "a" }, context);
				const { hold } = await peer.next("hold");
				const names = wireNames(Granted, ["goer"]);
				const members = [{ member: names.state.n!, value: jsonPart(1) }];
				peer.send({ kind: "bound", holds: [{ hold, granted: names.granted, members, failed: [] }] });
				await transported();
				expect(grantOf(ref)).toEqual(["go", "goer"]);
				const set = new WeakRef(ref.granted);
				ref.release();
				await transported();
				return set;
			})();
			await expectCollected(set);
		});

		it("keep no table of a version gone meanwhile when an app keeps a set (review of d806bd7a4)", async () => {
			// Watches the insertions into the version's table only: it keeps neither the table nor its slots.
			const tables: WeakRef<object>[] = [];
			const set = Map.prototype.set;
			Map.prototype.set = function (this: Map<unknown, unknown>, key: unknown, value: unknown) {
				const held = value instanceof WeakRef ? value.deref() : undefined;
				if (typeof key === "number" && held instanceof Set && held.has("home")) tables.push(new WeakRef(this));
				return set.call(this, key, value);
			};
			let kept: { readonly version: WeakRef<object>; readonly granted: ReadonlySet<string> };
			try {
				kept = await (async () => {
					const Homed = remote("app.released-version", {
						version: 1,
						params: {},
						hostAddress: () => Server(),
						state: { n: int() },
						ticks: { home: { label: tickLabel("home") } },
					});
					const version = new WeakRef(currentVersion(Homed));
					const { client, peer } = await rawProvider();
					const ref = client.hold(Homed, {}, context);
					const { hold } = await peer.next("hold");
					peer.send({
						kind: "bound",
						holds: [{ hold, granted: [0], members: [{ member: 0, value: "1" }], failed: [] }],
					});
					await waitLive(ref);
					const granted = ref.granted;
					ref.release();
					await transported();
					await client.close(context);
					return { version, granted };
				})();
			} finally {
				Map.prototype.set = set;
			}
			expect(tables).toHaveLength(1);
			await expectCollected(kept.version);
			await expectCollected(...tables);
			expect([...kept.granted]).toEqual(["home"]);
		});

		it("keep no slot or registration of a version gone meanwhile, while an app keeps every set (review of 46aeaa1e0)", async () => {
			const tables: WeakRef<object>[] = [];
			const slots: WeakRef<object>[] = [];
			const set = Map.prototype.set;
			// Watches the insertions into the version's table only: it keeps neither the table nor its slots.
			Map.prototype.set = function (this: Map<unknown, unknown>, key: unknown, value: unknown) {
				const held = value instanceof WeakRef ? value.deref() : undefined;
				if (
					typeof key === "number" &&
					held instanceof Set &&
					[...held].some((name) => `${name}`.startsWith("kept"))
				) {
					tables.push(new WeakRef(this));
					slots.push(new WeakRef(value as object));
				}
				return set.call(this, key, value);
			};
			let kept: { readonly version: WeakRef<object>; readonly sets: ReadonlySet<string>[] };
			try {
				kept = await (async () => {
					const Kept = remote("app.kept-sets", {
						version: 1,
						params: {},
						hostAddress: () => Server(),
						state: { n: int() },
						ticks: {
							kept0: { label: tickLabel("kept0") },
							kept1: { label: tickLabel("kept1") },
							kept2: { label: tickLabel("kept2") },
							kept3: { label: tickLabel("kept3") },
							kept4: { label: tickLabel("kept4") },
						},
					});
					const { client, peer } = await rawProvider();
					const ref = client.hold(Kept, {}, context);
					const { hold } = await peer.next("hold");
					const sets: ReadonlySet<string>[] = [];
					for (let mask = 1; mask < 32; mask++) {
						const granted = [0, 1, 2, 3, 4].filter((index) => (mask & (1 << index)) !== 0);
						peer.send({
							kind: "bound",
							holds: [{ hold, granted, members: [{ member: 0, value: "1" }], failed: [] }],
						});
						await transported();
						await waitLive(ref);
						sets.push(ref.granted);
					}
					ref.release();
					await transported();
					await client.close(context);
					return { version: new WeakRef(currentVersion(Kept)), sets };
				})();
			} finally {
				Map.prototype.set = set;
			}
			expect(slots).toHaveLength(31);
			await expectCollected(kept.version);
			await expectCollected(...tables);
			await expectCollected(...slots);
			expect(kept.sets.at(-1)!.size).toBe(5);
		});

		it("leave no slot of a collected set while the version lives (review of 9b548ea93)", async () => {
			const Flagged = remote("app.granted-slots", {
				version: 1,
				params: { id: str() },
				hostAddress: () => Server(),
				state: { n: int() },
				ticks: {
					f0: { label: tickLabel("f0") },
					f1: { label: tickLabel("f1") },
					f2: { label: tickLabel("f2") },
					f3: { label: tickLabel("f3") },
					f4: { label: tickLabel("f4") },
				},
			});
			const { client, peer } = await rawProvider();
			// Watches the cache's insertions only: it keeps neither the map, the slot nor its set.
			const slots: WeakRef<WeakRef<ReadonlySet<string>>>[] = [];
			const set = Map.prototype.set;
			Map.prototype.set = function (this: Map<unknown, unknown>, key: unknown, value: unknown) {
				const held = value instanceof WeakRef ? value.deref() : undefined;
				if (typeof key === "number" && held instanceof Set && [...held][0]?.startsWith("f")) {
					slots.push(new WeakRef(value as WeakRef<ReadonlySet<string>>));
				}
				return set.call(this, key, value);
			};
			const sets: WeakRef<ReadonlySet<string>>[] = [];
			try {
				await (async () => {
					const ref = client.hold(Flagged, { id: "a" }, context);
					const { hold } = await peer.next("hold");
					for (let mask = 1; mask <= 31; mask++) {
						const granted = [0, 1, 2, 3, 4].filter((index) => (mask & (1 << index)) !== 0);
						const members = [{ member: 0, value: "1" }];
						peer.send({ kind: "bound", holds: [{ hold, granted, members, failed: [] }] });
						await transported();
						expect([...ref.granted]).toEqual(granted.map((index) => `f${index}`));
						sets.push(new WeakRef(ref.granted));
					}
					ref.release();
					await transported();
				})();
			} finally {
				Map.prototype.set = set;
			}
			expect(slots).toHaveLength(31);
			await expectCollected(...sets);
			await expectCollected(...slots);
			expect(Flagged.version).toBe(1);
		});
	});

	describe("a snapshot", () => {
		it.each([
			["misses a member", [{ member: EDITOR.state.notes!, value: "[]" }], EDITOR.granted],
			[
				"names a member twice",
				[
					{ member: EDITOR.state.notes!, value: "[]" },
					{ member: EDITOR.state.notes!, value: "[]" },
					{ member: EDITOR.state.count!, value: "0" },
				],
				EDITOR.granted,
			],
			["names a member outside the binding", [{ member: 7, value: "0" }], EDITOR.granted],
			["grants a name outside the version", [], [5]],
		])("that %s closes the link; the reference stays loading", async (_, members, granted) => {
			const { client, peer, errors } = await rawProvider();
			const notes = client.hold(Notes, { session: "S1" }, context);
			const { hold } = await peer.next("hold");
			peer.send({ kind: "bound", holds: [{ hold, granted, members, failed: [] }] });
			await transported();
			expect(peer.closed).toBe(true);
			expect(errors.map(({ kind }) => kind)).toEqual(["protocol_error"]);
			expect(notes.state.value).toEqual({ kind: "loading" });
			expect(grantOf(notes)).toEqual([]);
		});
	});

	describe("transient failures over a link", () => {
		fakeTimers();

		it("are waited through; the deadline rejects with the last cause and releases the hold", async () => {
			const Flaky = remote("app.flaky", {
				version: 1,
				params: { id: int() },
				hostAddress: () => Server(),
				state: { n: int() },
			});
			const opens: string[] = [];
			const { client } = await linked((h) =>
				h.serve(Flaky, ({ id }, _principal, self) => {
					self.open(
						async (ctx) => {
							opens.push(`open ${opens.length + 1}`);
							if (opens.length === 1) throw new Error("offline");
							await new Promise((resolve) => ctx.abortSignal?.addEventListener("abort", resolve));
							opens.push("aborted");
						},
						() => {},
					);
					return { n: constant(id) };
				}),
			);
			const got = rejection(client.get(Flaky, { id: 1 }, context, { readyTimeout: 1_500 }));
			await transported();
			await vi.advanceTimersByTimeAsync(1_000);
			await transported();
			expect(opens).toEqual(["open 1", "open 2"]);
			await vi.advanceTimersByTimeAsync(500);
			expect(await got).toEqual({ code: "unavailable", message: "app.flaky(1): offline" });
			await transported();
			// The release ended the object: its pending attempt was abandoned.
			expect(opens).toEqual(["open 1", "open 2", "aborted"]);
		});
	});

	/** Every remote object bound while this file runs, weakly. */
	const remoteObjects = instancesOf(RemoteObject, "hold");

	describe("GC of a released remote reference", () => {
		it("a released reference retained by the test keeps no hold, replica or object", async () => {
			const { server, client, errors } = await linked((h) => void serveNotes(h));
			const { notes, refs } = await (async () => {
				const made = remoteObjects.length;
				const notes = await client.get(Notes, { session: "S1" }, context);
				const refs: WeakRef<object>[] = [new WeakRef(resolveWatchable(notes.notes)!), ...remoteObjects.slice(made)];
				expect(refs).toHaveLength(2);
				notes.release();
				await transported();
				return { notes, refs };
			})();
			// What the hosts reported: an error's unformatted stack would keep what threw it.
			expect(errors).toEqual({ server: [], client: [] });
			await expectCollected(...refs);
			expect([notes, server, client]).toBeDefined();
		});

		it("a failure call's error kept by the app keeps neither the replica nor the remote object", async () => {
			const Halves = remote("app.halves", {
				version: 1,
				params: {},
				hostAddress: () => Server(),
				state: { half: int() },
				methods: { set: method(int()) },
			});
			const { server, client, errors } = await linked((h) =>
				h.serve(Halves, (_, _principal, self) => {
					const doc = self.document(Counter);
					return {
						half: self.derive([doc], ([{ n }]) => {
							// A fresh error: its stack's frames would keep what threw it.
							if (n === 2) throw new Error("half threw");
							return n / 2;
						}),
						set: async (value, ctx) => {
							await doc.change((draft) => {
								draft.n = value;
							}, ctx);
							return null;
						},
					};
				}),
			);
			const kept: unknown[] = [];
			const refs = await (async () => {
				const made = remoteObjects.length;
				const halves = await client.get(Halves, {}, context);
				const refs: WeakRef<object>[] = [new WeakRef(resolveWatchable(halves.half)!), ...remoteObjects.slice(made)];
				(await halves.half.watch(context)).start(async (call) => {
					if (call.kind === "failed") kept.push(call.error);
				});
				await halves.set(2, context);
				await transported();
				halves.release();
				await transported();
				return refs;
			})();
			expect(kept).toHaveLength(1);
			expect(errors.client).toEqual([]);
			await expectCollected(...refs);
			expect([server, client]).toBeDefined();
		});
	});

	describe("the last state of a reference that went away (ERNDL-1536)", () => {
		// Astra, round 1: the reference's sources read again after the hold's end had ended the replica.
		it("a live derive over a remote dependency keeps its input at that dependency's last release", async () => {
			const { server, client } = await linked((h) => void serveNotes(h));
			const Reader = local("test.reader", { version: 1, params: {}, members: { plus: int() } });
			let dependency!: Reference<typeof Notes>;
			const facet = defineFacet<TestPrincipal>((h) =>
				h.serve(Reader, (_, self) => {
					dependency = self.get(Notes, { session: "S1" });
					return { plus: self.derive([dependency.count], ([n]) => n + 1) };
				}),
			);
			await client.reload([{ name: "@test/reader", facet }], context);
			const reader = await client.get(Reader, {}, context);
			expect(reader.plus.value).toBe(1);
			dependency.release();
			expect([dependency.count.value, reader.state.value.kind, reader.plus.value]).toEqual([0, "live", 1]);
			await client.close(context);
			await server.close(context);
		});

		it("released, a member failed at the end keeps its own error, the others their values", async () => {
			const { client, peer } = await rawProvider();
			const got = client.get(Notes, { session: "S1" }, context);
			const hold = await bindNext(peer, [{ text: "a" }]);
			const notes = await got;
			const failed = [{ member: EDITOR.state.count!, error: wireError(new PluginError("derive", "count threw")) }];
			peer.send({ kind: "state", holds: [{ hold, members: [], failed, retired: [], fresh: [] }] });
			await delivered();
			notes.release();
			expect(notes.notes.value).toEqual([{ text: "a" }]);
			expect(() => notes.count.value).toThrow("count threw");
		});

		it("denied, then released: the last state stays, a retained one keeps no remote object or source (GC)", async () => {
			const { client, peer } = await rawProvider();
			const { notes, refs } = await (async () => {
				const made = remoteObjects.length;
				const got = client.get(Notes, { session: "S1" }, context);
				const hold = await bindNext(peer, [{ text: "a" }]);
				const notes = await got;
				const source = new WeakRef(resolveWatchable(notes.notes)!);
				const error = { kind: "chord", error: { code: "forbidden", message: "no access" } } as const;
				peer.send({ kind: "failed", hold, cause: { kind: "denied", error } });
				await delivered();
				expect([notes.count.value, grantOf(notes)]).toEqual([1, NOTES_GRANTED]);
				notes.release();
				return { notes, refs: [source, ...remoteObjects.slice(made)] };
			})();
			await expectCollected(...refs);
			expect([notes.notes.value, notes.count.value, grantOf(notes)]).toEqual([[{ text: "a" }], 1, NOTES_GRANTED]);
			await client.close(context);
		});
	});

	describe("self.get of a type over the link (dependency model §3)", () => {
		it("a failed hold parks the dependent failed { waiting }: no new attempt or hold; bound wakes it", async () => {
			const View = local("app.view", { version: 1, params: {}, members: { count: int() } });
			const errors: HostError[] = [];
			const client = createHost({ onError: (error) => errors.push(error) });
			const [a, b] = memoryLinkPair();
			client.connect(a, { principal: { kind: "server" }, codec: testCodec() }, context);
			const peer = new RawPeer(b);
			let factories = 0;
			const facet = defineFacet((h) =>
				h.serve(View, (_, self) => {
					factories++;
					return { count: self.get(Notes, { session: "S1" }).count };
				}),
			);
			const loading = client.load([{ name: "@test/view", facet }], context);
			const { hold } = await peer.next("hold");
			peer.send({
				kind: "failed",
				hold,
				cause: { kind: "transient", error: { kind: "chord", error: { code: "unavailable", message: "warming" } } },
			});
			// Parked on a remote blocker: its first outcome, so the start barrier is over.
			await loading;
			await transported();
			expect(errors).toEqual([]);
			const view = client.hold(View, {}, context);
			expect(view.state.value).toMatchObject({
				kind: "failed",
				cause: { kind: "waiting", error: { message: "waiting for app.notes(S1): warming" } },
			});
			bindHold(peer, hold, [{ text: "a" }]);
			await transported();
			expect(view.state.value).toEqual({ kind: "live" });
			expect(view.count.value).toBe(1);
			expect([factories, peer.kinds().filter((kind) => kind === "hold" || kind === "release")]).toEqual([1, []]);
		});
	});

	describe("self.get through a relay whose upstream dropped (R18)", () => {
		it("a loading notice while loading changes nothing: the dependent goes on waiting and goes live when bound", async () => {
			const View = local("app.view", { version: 1, params: {}, members: { count: int() } });
			const errors: HostError[] = [];
			const client = createHost({ onError: (error) => errors.push(error) });
			const [a, b] = memoryLinkPair();
			client.connect(a, { principal: { kind: "server" }, codec: testCodec() }, context);
			const peer = new RawPeer(b);
			const facet = defineFacet((h) =>
				h.serve(View, (_, self) => ({ count: self.get(Notes, { session: "S1" }).count })),
			);
			const loading = client.load([{ name: "@test/view", facet }], context);
			const { hold } = await peer.next("hold");
			// The relay's upstream link dropped before the hold was bound: a drop is not a dependency failure (audit).
			peer.send({ kind: "loading", hold });
			await transported();
			bindHold(peer, hold, [{ text: "a" }]);
			await loading;
			expect(errors).toEqual([]);
			const view = await client.get(View, {}, context);
			expect(view.count.value).toBe(1);
		});
	});

	describe("a dependent of an object failed transiently over the link", () => {
		// Timers stand still: neither the backoff window nor a readyTimeout ends while the test runs.
		fakeTimers();

		it("parks at once on the real cause when its load holds it (no wait for a timeout)", async () => {
			const Flaky = remote("app.flaky", {
				version: 1,
				params: {},
				hostAddress: () => Server(),
				state: { n: int() },
			});
			const View = local("app.view", { version: 1, params: {}, members: { n: int() } });
			const { server, client: first } = await linked((h) =>
				h.serve(Flaky, (_, _principal, self) => {
					self.open(
						async () => {
							throw new Error("offline");
						},
						() => {},
					);
					return { n: constant(1) };
				}),
			);
			// The first client's get makes the object fail; it stays failed for its backoff window.
			const failing = first.get(Flaky, {}, context).catch(() => {});
			await transported();
			const errors: HostError[] = [];
			const second = createHost({ onError: (error) => errors.push(error) });
			const [a, b] = memoryLinkPair();
			server.accept(a, { principal: { kind: "owner" }, codec: testCodec() }, context);
			second.connect(b, { principal: { kind: "server" }, codec: testCodec() }, context);
			const facet = defineFacet((h) => h.serve(View, (_, self) => ({ n: self.get(Flaky, {}).n })));
			await second.load([{ name: "@test/view", facet }], context);
			await transported();
			expect(errors).toEqual([]);
			expect(second.hold(View, {}, context).state.value).toMatchObject({
				kind: "failed",
				cause: { kind: "waiting", error: { message: "waiting for app.flaky: app.flaky: offline" } },
			});
			await first.close(context);
			await failing;
		});
	});
});

/** A remote type with `y` for everyone; `x` and a method one tick gives (`A`), `z` another (`B`). */
const Shifting = remote("app.shifting", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	state: { x: int(), y: int(), z: int() },
	methods: { m: method() },
	ticks: { a: { gives: ["x", "m"] }, b: { gives: ["z"] } },
});

/** A client whose `View` derives `x`+`y` of a `Shifting` reference, connected to a raw provider; `View` is bound. */
async function shifting() {
	const View = local("app.view", { version: 1, params: {}, members: { sum: int(), label: str() } });
	const errors: HostError[] = [];
	const client = createHost<TestPrincipal>({ onError: (error) => errors.push(error) });
	const peer = await rawParent(client);
	let held: Reference<typeof Shifting> | undefined;
	const facet = defineFacet<TestPrincipal>((h) =>
		h.serve(View, (_, self) => {
			const ref = self.get(Shifting, {});
			held = ref;
			// Before it binds, every member of the reference is there (slice 15 §1.4).
			const { x, y } = ref;
			return {
				sum: self.derive([x!, y], ([x, y]) => x + y),
				// Reads what the reference was granted when `y` changes.
				label: self.derive([y], ([y]) => `${[...ref.granted].join(",")}:${y}`),
			};
		}),
	);
	const loading = client.load([{ name: "@test/view", facet }], context);
	const A = wireNames(Shifting, ["a"]);
	const { hold } = await peer.next("hold");
	const members = [
		{ member: A.state.x!, value: "1" },
		{ member: A.state.y!, value: "2" },
	];
	peer.send({ kind: "bound", holds: [{ hold, granted: A.granted, members, failed: [] }] });
	await loading;
	const view = await client.get(View, {}, context);
	return { client, peer, view, ref: held!, errors };
}

forEachCodec(() => {
	describe("re-holds after a drop", () => {
		it("hold every reference not released again on the next link, with that link's fresh ids, in order", async () => {
			const { client, peer } = await rawProvider();
			const refs = ["S1", "S2", "S3"].map((session) => client.hold(Notes, { session }, context));
			for (let i = 0; i < 3; i++) await bindNext(peer);
			refs[1]!.release();
			peer.close();
			await transported();
			const next = await rawParent(client);
			const holds = [await next.next("hold"), await next.next("hold")];
			expect(holds.map(({ hold, params }) => [hold, partValue(params)])).toEqual([
				[0, { session: "S1" }],
				[1, { session: "S3" }],
			]);
		});

		it("apply bound in one batch: each member gets one frame (a diff from its last value) and a fresh decoder", async () => {
			const { client, peer } = await rawProvider();
			const notes = client.hold(Notes, { session: "S1" }, context);
			await bindNext(peer, [{ text: "a" }]);
			await transported();
			const frames = framesOf(await notes.notes.watch(context));
			const counts = framesOf(await notes.count.watch(context));
			peer.close();
			await transported();
			const next = await rawParent(client);
			const hold = await bindNext(next, [{ text: "a" }, { text: "b" }]);
			await delivered();
			const list = [{ text: "a" }, { text: "b" }];
			// One frame each, a diff from the last value the reference kept while its hold re-bound.
			expect(frames).toEqual([[list, [["p", [], 1, 0, [{ text: "b" }]]]]]);
			expect(counts).toEqual([[2, [["r", 2]]]]);
			// The fresh decoder: the provider's new encoder starts over, interning paths anew.
			next.send({
				kind: "state",
				holds: [
					{
						hold,
						members: [{ member: EDITOR.state.count!, ops: '[["r",3]]' }],
						failed: [],
						retired: [],
						fresh: [],
					},
				],
			});
			await delivered();
			expect(counts.at(-1)).toEqual([3, [["r", 3]]]);
		});

		it("a derive over two members of a re-held reference sees the snapshot whole: one batch", async () => {
			const { client, peer, view } = await shifting();
			const sums = framesOf(await view.sum.watch(context));
			peer.close();
			await transported();
			const next = await rawParent(client);
			const { hold } = await next.next("hold");
			const A = wireNames(Shifting, ["a"]);
			const members = [
				{ member: A.state.x!, value: "10" },
				{ member: A.state.y!, value: "20" },
			];
			next.send({ kind: "bound", holds: [{ hold, granted: A.granted, members, failed: [] }] });
			await transported();
			expect(sums.map(([sum]) => sum)).toEqual([30]);
		});

		it("another grant: vanished members fail (watches stay open), derives over them fail, new members get values, parked calls are checked (race 14)", async () => {
			const { client, peer, view, ref } = await shifting();
			expect(view.sum.value).toBe(3);
			// Taken before the rebind: a reference that was live has a grantable member only while granted.
			const a = { x: ref.x!, y: ref.y, m: ref.m! };
			const x = changesOf(await a.x.watch(context));
			const y = framesOf(await a.y.watch(context));
			const sum = changesOf(await view.sum.watch(context));
			const labels = framesOf(await view.label.watch(context));
			peer.close();
			await transported();
			const parked = rejection(a.m(context));
			const next = await rawParent(client);
			const { hold } = await next.next("hold");
			const B = wireNames(Shifting, ["b"]);
			const members = [
				{ member: B.state.y!, value: "20" },
				{ member: B.state.z!, value: "30" },
			];
			next.send({ kind: "bound", holds: [{ hold, granted: B.granted, members, failed: [] }] });
			await transported();
			expect([...ref.granted]).toEqual(["b", "z"]);
			expect([ref.x, ref.m]).toEqual([undefined, undefined]);
			const vanished = { kind: "failed", error: expect.objectContaining({ code: "forbidden" }) };
			expect(x).toEqual([vanished]);
			expect(sum).toEqual([vanished]);
			expect(y).toEqual([[20, [["r", 20]]]]);
			// The grant changed in the same batch: the derive recomputed with the new one.
			expect(labels.map(([label]) => label)).toEqual(["b,z:20"]);
			expect(ref.z?.value).toBe(30);
			expect(() => a.x.value).toThrow('app.shifting has not granted "x"');
			expect(await parked).toEqual({ code: "forbidden", message: 'app.shifting has not granted "m"' });
			// A later binding granted `x` brings it back in the same watches; the derive heals.
			next.close();
			await transported();
			const third = await rawParent(client);
			const again = (await third.next("hold")).hold;
			const A = wireNames(Shifting, ["a"]);
			const back = [
				{ member: A.state.x!, value: "5" },
				{ member: A.state.y!, value: "6" },
			];
			third.send({ kind: "bound", holds: [{ hold: again, granted: A.granted, members: back, failed: [] }] });
			await transported();
			expect(x.at(-1)).toEqual({ kind: "value", value: 5, ops: [["r", 5]], retired: false });
			expect(view.sum.value).toBe(11);
			expect(sum.at(-1)).toEqual({ kind: "value", value: 11, ops: [["r", 11]], retired: false });
		});

		it("calls sent before a drop fail unavailable, never resent; an old link's leftovers never reach the next (race 1)", async () => {
			const { client, peer } = await rawProvider();
			const notes = client.hold(Notes, { session: "S1" }, context);
			await bindNext(peer);
			const { context: cancellable, cancel } = withCancel(context);
			const sent = notes.wait(cancellable);
			await peer.next("call");
			peer.close();
			expect(await rejection(sent)).toEqual({ code: "unavailable", message: "the link closed" });
			const next = await rawParent(client);
			const hold = await bindNext(next);
			await transported();
			cancel(new Error("late"));
			notes.release();
			await transported();
			expect(next.received).toEqual([{ kind: "ack" }, { kind: "release", hold }]);
		});

		it("a drop before bound, or during the next link's handshake, leaves it loading; the next connect holds again (race 5)", async () => {
			const { client, peer } = await rawProvider();
			const notes = client.hold(Notes, { session: "S1" }, context);
			await peer.next("hold");
			peer.close();
			await transported();
			const [a, b] = memoryLinkPair();
			client.connect(a, { principal: { kind: "server" }, codec: testCodec() }, context);
			// The peer never answers the handshake; the hold waits in the channel, then the link drops.
			b.close();
			await transported();
			expect(notes.state.value).toEqual({ kind: "loading" });
			await bindNext(await rawParent(client));
			await transported();
			expect(notes.state.value).toEqual({ kind: "live" });
		});

		it("a re-hold refused after a provider upgrade stays failed; the next connect holds it again", async () => {
			const NotesV2 = remote("app.notes", {
				version: 2,
				params: { session: str() },
				hostAddress: () => Server(),
				state: { count: int() },
			});
			const { server, client, links } = await linked((h) => void serveNotes(h));
			const upgraded = createHost<TestPrincipal>({
				address: Server(),
				principal: { kind: "server" },
				onError: () => {},
			});
			const facet = defineFacet<TestPrincipal>((h) => h.serve(NotesV2, () => ({ count: constant(0) })));
			await upgraded.load([{ name: "@test/app", facet }], context);
			const notes = await client.get(Notes, { session: "S1" }, context);
			/** Drops the client's link and connects it to `to`. */
			const relink = async (to: Host<TestPrincipal>, from: Link) => {
				from.close();
				await transported();
				const [a, b] = memoryLinkPair();
				to.accept(a, { principal: { kind: "owner" }, codec: testCodec() }, context);
				client.connect(b, { principal: { kind: "server" }, codec: testCodec() }, context);
				await transported();
				return a;
			};
			const toUpgraded = await relink(upgraded, links[0]);
			expect(notes.state.value).toMatchObject({
				kind: "failed",
				cause: { kind: "waiting", error: { code: "contract_mismatch" } },
				retryAt: undefined,
			});
			notes.retry();
			await transported();
			expect(notes.state.value.kind).toBe("failed");
			await relink(server, toUpgraded);
			expect(notes.state.value).toEqual({ kind: "live" });
		});

		it("ref.retry() of a broken failure sends retry on the same hold: no release, no new hold (audit)", async () => {
			const { client, peer } = await rawProvider();
			const notes = client.hold(Notes, { session: "S1" }, context);
			const { hold } = await peer.next("hold");
			const error = { code: "forbidden", message: "not authorized" } as const;
			peer.send({ kind: "failed", hold, cause: { kind: "broken", error: { kind: "chord", error } } });
			await transported();
			expect(notes.state.value).toMatchObject({ kind: "failed", cause: { kind: "broken" } });
			notes.retry();
			expect(await peer.next("retry")).toEqual({ kind: "retry", hold, hops: 16 });
			bindHold(peer, hold);
			await transported();
			expect(notes.state.value).toEqual({ kind: "live" });
			expect(peer.received.filter(({ kind }) => kind === "hold" || kind === "release")).toEqual([]);
		});

		it("ref.retry() of an object whose factory threw, held twice: failed, loading, live; a call made then succeeds (audit)", async () => {
			const Flaky = remote("app.flaky", {
				version: 1,
				params: {},
				hostAddress: () => Server(),
				state: {},
				methods: { ping: method() },
			});
			let factories = 0;
			const { client } = await linked((h) =>
				h.serve(Flaky, () => {
					if (++factories === 1) throw new Error("bad factory");
					return { ping: async () => null };
				}),
			);
			const one = client.hold(Flaky, {}, context);
			const two = client.hold(Flaky, {}, context);
			await transported();
			const states: string[] = [];
			const watch = await one.state.watch(context);
			states.push(watch.value.kind);
			watch.start(async (call) => {
				if (call.kind === "value") states.push(call.value.kind);
			});
			one.retry();
			// A call made while it loads again waits for the binding; none sees the old failure.
			let called: Promise<string> | undefined;
			const unwatch = await one.state.watch(context);
			unwatch.start(async (call) => {
				if (call.kind === "value" && call.value.kind === "loading" && called === undefined) {
					called = one.ping(context).then(
						() => "ok",
						(error: Error) => `rejected: ${error.message}`,
					);
				}
			});
			await transported();
			await transported();
			expect(states).toEqual(["failed", "loading", "live"]);
			expect(await called).toBe("ok");
			expect(two.state.value).toEqual({ kind: "live" });
			expect(factories).toBe(2);
		});

		it("a drop while failed: loading, held again on the next link (race 19)", async () => {
			const { client, peer } = await rawProvider();
			const notes = client.hold(Notes, { session: "S1" }, context);
			const { hold } = await peer.next("hold");
			const error = { code: "unavailable", message: "no configuration" } as const;
			peer.send({ kind: "failed", hold, cause: { kind: "broken", error: { kind: "chord", error } } });
			await transported();
			expect(notes.state.value.kind).toBe("failed");
			peer.close();
			await transported();
			expect(notes.state.value).toEqual({ kind: "loading" });
			await bindNext(await rawParent(client));
			await transported();
			expect(notes.state.value).toEqual({ kind: "live" });
		});

		it("a member watch before the first binding waits for it through a failure, and rejects when released (race 16)", async () => {
			const { client, peer } = await rawProvider();
			const bound = client.hold(Notes, { session: "S1" }, context);
			const failing = client.hold(Notes, { session: "S2" }, context);
			const released = client.hold(Notes, { session: "S3" }, context);
			const watches = [bound.count.watch(context), failing.count.watch(context), released.count.watch(context)];
			await bindNext(peer, [{ text: "a" }]);
			const { hold } = await peer.next("hold");
			const error = { code: "unavailable", message: "offline" } as const;
			peer.send({
				kind: "failed",
				hold,
				cause: { kind: "transient", error: { kind: "chord", error } },
				retryIn: 1_000,
			});
			released.release();
			expect((await watches[0]!).value).toBe(1);
			expect(await rejection(watches[2]!)).toEqual({ code: "released", message: "app.notes: released" });
			// A failure is waited through (Opus G3): the watch rejects only when its reference ends.
			let settled = false;
			const settle = (): void => {
				settled = true;
			};
			void watches[1]!.then(settle, settle);
			await transported();
			expect([failing.state.value.kind, settled]).toEqual(["failed", false]);
			failing.release();
			expect(await rejection(watches[1]!)).toMatchObject({ code: "released" });
		});
	});

	describe("a get across a drop", () => {
		fakeTimers();

		it("keeps waiting within its one deadline, from the moment it was called", async () => {
			const { client, peer } = await rawProvider();
			const got = client.get(Notes, { session: "S1" }, context, { readyTimeout: 1_000 });
			const late = rejection(client.get(Notes, { session: "S2" }, context, { readyTimeout: 1_000 }));
			await peer.next("hold");
			await peer.next("hold");
			await vi.advanceTimersByTimeAsync(400);
			peer.close();
			await transported();
			const next = await rawParent(client);
			await bindNext(next, [{ text: "a" }]);
			expect((await got).count.value).toBe(1);
			await vi.advanceTimersByTimeAsync(600);
			expect(await late).toEqual({
				code: "unavailable",
				message: "app.notes(S2): did not become live within 1000 ms",
			});
		});
	});

	describe("an activating dependent whose remote dependency's link drops (audit; supersedes race 18)", () => {
		fakeTimers();

		const View = local("app.view", { version: 1, params: {}, members: { count: int() } });
		const facet = defineFacet<TestPrincipal>((h) =>
			h.serve(View, (_, self) => ({ count: self.get(Notes, { session: "S1" }).count })),
		);

		it("stays loading through the drop, no failure reported, and goes live when the next link binds it", async () => {
			const errors: HostError[] = [];
			const client = createHost<TestPrincipal>({ onError: (error) => errors.push(error) });
			const peer = await rawParent(client);
			const loading = client.load([{ name: "@test/view", facet }], context);
			await peer.next("hold");
			peer.close();
			await transported();
			const view = client.hold(View, {}, context);
			expect(view.state.value).toEqual({ kind: "loading" });
			const next = await rawParent(client);
			expect(await bindNext(next, [{ text: "a" }])).toBe(0);
			await loading;
			await transported();
			expect(view.state.value).toEqual({ kind: "live" });
			expect(errors).toEqual([]);
		});

		it("dropped and never bound again, stays parked loading: nothing fails, one parked_long (audit A11)", async () => {
			const errors: HostError[] = [];
			const client = createHost<TestPrincipal>({ readyTimeout: 1_000, onError: (error) => errors.push(error) });
			const peer = await rawParent(client);
			const loading = client.load([{ name: "@test/view", facet }], context);
			await peer.next("hold");
			// A remote blocker ends the start barrier's first pass.
			await loading;
			peer.close();
			await transported();
			await vi.advanceTimersByTimeAsync(10_000);
			// A diagnostic whatever the blocker (audit A11): its path without a link too; nothing failed.
			expect(errors).toEqual([
				{ kind: "parked_long", object: "app.view", waitingFor: "app.notes(S1)", state: "loading", since: 0 },
			]);
			expect(client.hold(View, {}, context).state.value).toEqual({ kind: "loading" });
		});

		it("without any link stays loading past its readyTimeout and goes live when the first link binds its one hold", async () => {
			const errors: HostError[] = [];
			const client = createHost<TestPrincipal>({ readyTimeout: 1_000, onError: (error) => errors.push(error) });
			await client.load([{ name: "@test/view", facet }], context);
			await vi.advanceTimersByTimeAsync(500);
			expect(failures(errors)).toEqual([]);
			const next = await rawParent(client);
			expect(await bindNext(next, [{ text: "a" }])).toBe(0);
			expect((await client.get(View, {}, context, { readyTimeout: 1 })).count.value).toBe(1);
			expect(next.kinds().filter((kind) => kind === "hold" || kind === "release")).toEqual([]);
		});
	});

	describe("GC across a drop", () => {
		it("a reference that lived through a drop keeps nothing of the closed link", async () => {
			const { client, peer } = await rawProvider();
			const notes = client.hold(Notes, { session: "S1" }, context);
			await bindNext(peer);
			const closed = await (async () => {
				const [a, b] = memoryLinkPair();
				peer.close();
				await transported();
				client.connect(a, { principal: { kind: "server" }, codec: testCodec() }, context);
				const second = new RawPeer(b);
				await second.next("hello");
				await bindNext(second);
				second.close();
				await transported();
				return [new WeakRef(a), new WeakRef(second)];
			})();
			await bindNext(await rawParent(client));
			await expectCollected(...closed);
			expect(notes.state.value).toEqual({ kind: "live" });
		});
	});
});

describe("consumer spans (slice 9)", () => {
	it("holds in a `chord.hold` span until bound, its carrier on the hold; a call in a `chord.call` span, its carrier on the call", async () => {
		const telemetry = new InMemoryTelemetryContext();
		const { client, peer } = await rawProvider({ telemetry });
		await telemetry.startSpan({ name: "view" }, async (span) => {
			const traced = withTelemetry(span, context);
			const getting = client.get(Notes, { session: "S1" }, traced);
			const held = await peer.next("hold");
			bindHold(peer, held.hold);
			const notes = await getting;
			const calling = notes.add!({ text: "a" }, traced);
			const call = await peer.next("call");
			peer.send({ kind: "error", call: call.call, error: wireError(new PluginError("quota", "full")) });
			await rejection(calling);
			const spans = telemetry.getSpans();
			const hold = spans.find(({ name }) => name === "chord.hold")!;
			const chordCall = spans.find(({ name }) => name === "chord.call")!;
			expect(held.trace).toEqual(hold.context);
			expect(call.trace).toEqual(chordCall.context);
			expect(hold.attributes).toEqual({
				"chord.host": "client",
				type: "app.notes",
				object: "app.notes(S1)",
				"address.kind": "server",
				outcome: "bound",
			});
			expect(chordCall.attributes).toMatchObject({ member: "add", outcome: "error" });
			expect(chordCall.status).toEqual({ status: "error", error: { name: "call_failed", message: "full" } });
		});
	});

	it("keeps a call its caller cancelled ok, outcome `aborted` (a thrown cancel is no error)", async () => {
		const telemetry = new InMemoryTelemetryContext();
		const { client, peer } = await rawProvider({ telemetry });
		const getting = client.get(Notes, { session: "S1" }, context);
		bindHold(peer, (await peer.next("hold")).hold);
		const notes = (await getting) as Reference<typeof Notes>;
		const { context: cancellable, cancel } = withCancel(context);
		await telemetry.startSpan({ name: "view" }, async (span) => {
			const calling = notes.add!({ text: "a" }, withTelemetry(span, cancellable));
			await peer.next("call");
			cancel();
			await rejection(calling);
		});
		const call = telemetry.getSpans().find(({ name }) => name === "chord.call")!;
		expect([call.attributes.outcome, call.status]).toEqual(["aborted", { status: "ok" }]);
	});

	it("ends a hold's span failed when its first answer is a failure", async () => {
		const telemetry = new InMemoryTelemetryContext();
		const { client, peer } = await rawProvider({ telemetry });
		await telemetry.startSpan({ name: "view" }, async (span) => {
			client.hold(Notes, { session: "S1" }, withTelemetry(span, context));
			const { hold } = await peer.next("hold");
			const error = { kind: "chord", error: { code: "unavailable", message: "not served" } } as const;
			peer.send({ kind: "failed", hold, cause: { kind: "waiting", error } });
			await delivered();
		});
		const hold = telemetry.getSpans().find(({ name }) => name === "chord.hold")!;
		expect(hold.attributes.outcome).toBe("failed");
		expect(hold.status).toEqual({ status: "error", error: { name: "hold_failed", message: "not served" } });
	});
});

/** The kinds of the messages a raw provider received of `kind`, taken: how many holds or releases it saw. */
function taken(peer: RawPeer, kind: "hold" | "release" | "call" | "abort" | "retry"): number {
	const count = peer.received.filter((message) => message.kind === kind).length;
	peer.received.splice(0, peer.received.length, ...peer.received.filter((message) => message.kind !== kind));
	return count;
}

/** A remote panel: `x` for everyone; `y` and `poke` given by the tick `wide`, granted to a wide panel only. */
const Panel = remote("app.panel", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	state: { x: int(), y: int() },
	methods: { poke: method(str(), int()) },
	ticks: { wide: { gives: ["y", "poke"] } },
});

const WIDE = wireNames(Panel, ["wide"]);

const NARROW = wireNames(Panel);

/** Binds `hold` of `Panel` granted `grant` with `values` (absent members failed with `failure`). */
function bindPanel(
	peer: RawPeer,
	hold: number,
	grant: "wide" | "narrow",
	values: { readonly x?: number; readonly y?: number },
	failure = "member threw",
): void {
	const names = grant === "wide" ? WIDE : NARROW;
	const members: { member: number; value: ReturnType<typeof jsonPart> }[] = [];
	const failed: { member: number; error: ReturnType<typeof wireError> }[] = [];
	for (const [member, index] of Object.entries(names.state)) {
		const value = values[member as "x" | "y"];
		if (value === undefined) failed.push({ member: index, error: wireError(new PluginError("derive", failure)) });
		else members.push({ member: index, value: jsonPart(value) });
	}
	peer.send({ kind: "bound", holds: [{ hold, granted: names.granted, members, failed }] });
}

/** Sends a `state` message setting `x` of `Panel`'s hold (bound `wide` or `narrow`), or failing it. */
function setX(peer: RawPeer, hold: number, x: number | undefined, grant: "wide" | "narrow" = "wide"): void {
	const member = (grant === "wide" ? WIDE : NARROW).state.x!;
	if (x === undefined) {
		const failed = [{ member, error: wireError(new PluginError("derive", "x threw")) }];
		peer.send({ kind: "state", holds: [{ hold, members: [], failed, retired: [], fresh: [] }] });
		return;
	}
	peer.send({
		kind: "state",
		holds: [{ hold, members: [{ member, ops: jsonPart([["r", x]]) }], failed: [], retired: [], fresh: [] }],
	});
}

/** What `opened` found: a value, a rejection, or a wait with the failure a read throws meanwhile. */
type Opened = { readonly opened?: unknown; readonly rejected?: string; readonly waiting?: string };

/**
 * What a watch asked for now on `member` gives once delivered: its value (the last good one when failed), its
 * rejection, or, waiting (a member failed with no value to open at, ERNDL-1797), the failure a read of it throws; the
 * waiting watch is then cancelled.
 */
async function opened(member: Watchable<unknown>): Promise<Opened> {
	const watch = pendingWatch(member);
	await delivered();
	const result = watch.result();
	if (result !== "pending") {
		await watch.done;
		// Values are JSON: an error is the rejection.
		return result instanceof Error ? { rejected: result.message } : { opened: result };
	}
	let read = "";
	try {
		void member.value;
	} catch (error) {
		read = (error as Error).message;
	}
	await watch.cancel();
	return { waiting: read };
}

describe('references sharing one wire hold (decision "References share one wire hold")', () => {
	describe("sharing", () => {
		it("two holds of one remote object: one hold, one snapshot; the second is live at once; a commit reaches both", async () => {
			const { client, peer } = await rawProvider();
			const first = client.hold(Notes, { session: "S1" }, context);
			const hold = await bindNext(peer, [{ text: "a" }]);
			await waitLive(first);
			const second = client.hold(Notes, { session: "S1" }, context);
			expect(second.state.value).toEqual({ kind: "live" });
			expect(second.count.value).toBe(1);
			expect(taken(peer, "hold")).toBe(0);
			const frames = [framesOf(await first.count.watch(context)), framesOf(await second.count.watch(context))];
			peer.send({
				kind: "state",
				holds: [
					{
						hold,
						members: [{ member: EDITOR.state.count!, ops: jsonPart([["r", 2]]) }],
						failed: [],
						retired: [],
						fresh: [],
					},
				],
			});
			await delivered();
			expect(frames).toEqual([[[2, [["r", 2]]]], [[2, [["r", 2]]]]]);
			// Accepted difference 6: shared values are identical.
			expect(first.notes.value).toBe(second.notes.value);
		});

		it("joins show the object's state: loading, failed transient (retryAt), live; failed waiting over the link and broken hold anew", async () => {
			const { client, peer } = await rawProvider();
			const first = client.hold(Notes, { session: "S1" }, context);
			const { hold } = await peer.next("hold");
			expect(client.hold(Notes, { session: "S1" }, context).state.value).toEqual({ kind: "loading" });
			const error = wireError(new PluginError("down", "down"));
			peer.send({ kind: "failed", hold, cause: { kind: "transient", error }, retryIn: 60_000 });
			await delivered();
			const transient = client.hold(Notes, { session: "S1" }, context);
			expect(transient.state.value).toMatchObject({ kind: "failed", cause: { kind: "transient" } });
			expect((transient.state.value as { retryAt?: number }).retryAt).toBeGreaterThan(Date.now());
			peer.send({ kind: "loading", hold });
			bindHold(peer, hold);
			await delivered();
			expect(client.hold(Notes, { session: "S1" }, context).state.value).toEqual({ kind: "live" });
			expect(taken(peer, "hold")).toBe(0);
			// A refusal over the link: a new reference is a new request (a relay's failed route resolves again for it).
			peer.send({ kind: "failed", hold, cause: { kind: "waiting", error } });
			await delivered();
			client.hold(Notes, { session: "S1" }, context);
			expect((await peer.next("hold")).hold).toBe(1);
			// A broken object leaves the table for good.
			peer.send({ kind: "failed", hold: 1, cause: { kind: "broken", error } });
			peer.send({ kind: "failed", hold, cause: { kind: "broken", error } });
			await delivered();
			client.hold(Notes, { session: "S1" }, context);
			expect((await peer.next("hold")).hold).toBe(2);
			expect(first.state.value).toMatchObject({ kind: "failed", cause: { kind: "broken" } });
		});

		it("releasing one sends nothing and the other keeps receiving; the last sends one release; a reference after it holds anew, also in the same turn", async () => {
			const { client, peer } = await rawProvider();
			const first = client.hold(Notes, { session: "S1" }, context);
			const second = client.hold(Notes, { session: "S1" }, context);
			const hold = await bindNext(peer);
			await waitLive(second);
			first.release();
			await delivered();
			expect(taken(peer, "release")).toBe(0);
			peer.send({
				kind: "state",
				holds: [
					{
						hold,
						members: [{ member: EDITOR.state.count!, ops: jsonPart([["r", 5]]) }],
						failed: [],
						retired: [],
						fresh: [],
					},
				],
			});
			await delivered();
			expect(second.count.value).toBe(5);
			second.release();
			const third = client.hold(Notes, { session: "S1" }, context);
			await delivered();
			expect(peer.kinds().filter((kind) => kind === "release" || kind === "hold")).toEqual(["release", "hold"]);
			expect(third.state.value).toEqual({ kind: "loading" });
		});

		it("a getter timing out or aborted, before and after the object's first binding, releases only its own binding", async () => {
			const { client, peer } = await rawProvider();
			const kept = client.hold(Notes, { session: "S1" }, context);
			const { hold } = await peer.next("hold");
			const late = client.get(Notes, { session: "S1" }, context, { readyTimeout: 20 });
			const cancel = withCancel(context);
			const aborted = client.get(Notes, { session: "S1" }, cancel.context);
			cancel.cancel(new Error("gone"));
			expect(await rejection(aborted)).toMatchObject({ message: "gone" });
			expect(await rejection(late)).toMatchObject({ code: "unavailable" });
			bindHold(peer, hold);
			await waitLive(kept);
			// After the first binding: a getter of a failed object times out.
			const error = wireError(new PluginError("down", "down"));
			peer.send({ kind: "failed", hold, cause: { kind: "transient", error }, retryIn: 60_000 });
			await delivered();
			const again = client.get(Notes, { session: "S1" }, context, { readyTimeout: 20 });
			await rejection(again);
			await delivered();
			expect(taken(peer, "release")).toBe(0);
			expect(kept.state.value).toMatchObject({ kind: "failed" });
		});

		it("calls through two references are both answered; calls parked per reference go in order once live", async () => {
			const { client, peer } = await rawProvider();
			const first = client.hold(Notes, { session: "S1" }, context) as unknown as Reference<typeof Notes>;
			const second = client.hold(Notes, { session: "S1" }, context) as unknown as Reference<typeof Notes>;
			const parked = [first.add!({ text: "a" }, context), second.add!({ text: "b" }, context)];
			const hold = await bindNext(peer);
			const calls = [await peer.next("call"), await peer.next("call")];
			expect(calls.map(({ hold: held, args }) => [held, partValue(args!)])).toEqual([
				[hold, { text: "a" }],
				[hold, { text: "b" }],
			]);
			for (const [index, { call }] of calls.entries())
				peer.send({ kind: "result", call, value: jsonPart(index + 1) });
			expect(await Promise.all(parked)).toEqual([1, 2]);
		});
	});

	describe("state changes", () => {
		it("a rebind with another grant moves every binding in one batch; a member no longer granted fails for all", async () => {
			const { client, peer } = await rawProvider();
			const first = client.hold(Panel, {}, context);
			const second = client.hold(Panel, {}, context);
			const { hold } = await peer.next("hold");
			bindPanel(peer, hold, "wide", { x: 1, y: 2 });
			await waitLive(second);
			const y = second.y!;
			const calls = [changesOf(await first.y!.watch(context)), changesOf(await y.watch(context))];
			peer.send({ kind: "loading", hold });
			bindPanel(peer, hold, "narrow", { x: 3 });
			await delivered();
			expect([grantOf(first), grantOf(second), first.y, second.y]).toEqual([[], [], undefined, undefined]);
			expect(calls.map((each) => each.map(({ kind }) => kind))).toEqual([["failed"], ["failed"]]);
			expect(() => y.value).toThrow('app.panel has not granted "y"');
		});

		it("gone and the host's close end every binding exactly once (watches, subscriptions and calls too); a later reference holds anew", async () => {
			const { client, peer } = await rawProvider();
			const first = client.hold(Notes, { session: "S1" }, context) as unknown as Reference<typeof Notes>;
			const second = client.hold(Notes, { session: "S1" }, context) as unknown as Reference<typeof Notes>;
			const hold = await bindNext(peer);
			await waitLive(second);
			const watches = [await first.count.watch(context), await second.count.watch(context)];
			const call = rejection(second.add!({ text: "a" }, context));
			await peer.next("call");
			const error = {
				kind: "chord",
				error: { code: "released", reason: "ended", message: "app.notes(S1): ended" },
			} as const;
			peer.send({ kind: "gone", hold, error });
			await delivered();
			expect([first.state.value.kind, second.state.value.kind]).toEqual(["ended", "ended"]);
			expect(await Promise.all(watches.map((watch) => watch.closed))).toEqual([
				{ kind: "ended" },
				{ kind: "ended" },
			]);
			expect(await call).toMatchObject({ code: "released", reason: "ended" });
			client.hold(Notes, { session: "S1" }, context);
			expect((await peer.next("hold")).hold).toBe(1);
			const third = client.hold(Notes, { session: "S2" }, context);
			const fourth = client.hold(Notes, { session: "S2" }, context);
			const waits = [third.count.watch(context), rejection(fourth.count.watch(context))];
			await client.close(context);
			expect([third.state.value.kind, fourth.state.value.kind]).toEqual(["ended", "ended"]);
			expect(await rejection(waits[0]!)).toMatchObject({ code: "released" });
			expect(await waits[1]).toMatchObject({ code: "released" });
		});

		it("a link drop: one re-hold, every binding live again", async () => {
			const { client, peer } = await rawProvider();
			const first = client.hold(Notes, { session: "S1" }, context);
			const second = client.hold(Notes, { session: "S1" }, context);
			await bindNext(peer);
			await waitLive(second);
			peer.close();
			await transported();
			expect([first.state.value.kind, second.state.value.kind]).toEqual(["loading", "loading"]);
			const next = await rawParent(client);
			await bindNext(next, [{ text: "b" }]);
			await waitLive(first);
			await waitLive(second);
			expect(taken(next, "hold")).toBe(0);
			expect(second.count.value).toBe(1);
		});

		it("failure and loading fan out to every binding: watch callbacks in batch order; a last release while the first binding is pending", async () => {
			const { client, peer } = await rawProvider();
			const first = client.hold(Notes, { session: "S1" }, context);
			const second = client.hold(Notes, { session: "S1" }, context);
			const { hold } = await peer.next("hold");
			first.release();
			second.release();
			await delivered();
			expect(taken(peer, "release")).toBe(1);
			const third = client.hold(Notes, { session: "S1" }, context);
			const fourth = client.hold(Notes, { session: "S1" }, context);
			const next = await bindNext(peer);
			expect(next).toBe(hold + 1);
			await waitLive(fourth);
			const order: string[] = [];
			for (const [name, ref] of [
				["third", third],
				["fourth", fourth],
			] as const) {
				(await ref.state.watch(context)).start(async (call) => {
					if (call.kind === "value") order.push(`${name} ${call.value.kind}`);
				});
			}
			const error = wireError(new PluginError("down", "down"));
			peer.send({ kind: "failed", hold: next, cause: { kind: "transient", error }, retryIn: 60_000 });
			await delivered();
			peer.send({ kind: "loading", hold: next });
			await delivered();
			expect(order).toEqual(["third failed", "fourth failed", "third loading", "fourth loading"]);
		});

		it("a broken object that recovers stays out of the table; ending it leaves the newer entry alone", async () => {
			const { client, peer } = await rawProvider();
			const a = client.hold(Notes, { session: "S1" }, context);
			const { hold } = await peer.next("hold");
			const error = wireError(new PluginError("down", "down"));
			peer.send({ kind: "failed", hold, cause: { kind: "broken", error } });
			await delivered();
			const c = client.hold(Notes, { session: "S1" }, context);
			const { hold: newer } = await peer.next("hold");
			a.retry();
			await peer.next("retry");
			peer.send({ kind: "loading", hold });
			bindHold(peer, hold);
			bindHold(peer, newer);
			await delivered();
			expect([a.state.value.kind, c.state.value.kind]).toEqual(["live", "live"]);
			a.release();
			await delivered();
			expect((await peer.next("release")).hold).toBe(hold);
			// D joins C's object: the recovered one never came back, and its end took nothing of C's.
			const d = client.hold(Notes, { session: "S1" }, context);
			expect([d.state.value.kind, taken(peer, "hold")]).toEqual(["live", 0]);
		});

		it("a refused hold's retry restarts it for every reference sharing it (accepted difference 8)", async () => {
			const { client, peer } = await rawProvider();
			const first = client.hold(Notes, { session: "S1" }, context);
			const second = client.hold(Notes, { session: "S1" }, context);
			const { hold } = await peer.next("hold");
			const error = wireError(new ChordError({ code: "unavailable", message: "not served" }));
			peer.send({ kind: "failed", hold, cause: { kind: "waiting", error } });
			await delivered();
			const states = [statesOf(await first.state.watch(context)), statesOf(await second.state.watch(context))];
			first.retry();
			expect(await peer.next("retry")).toMatchObject({ hold });
			peer.send({ kind: "loading", hold });
			peer.send({ kind: "failed", hold, cause: { kind: "waiting", error } });
			await delivered();
			expect(states).toEqual([
				["loading", "failed: not served"],
				["loading", "failed: not served"],
			]);
		});
	});

	describe("too_large/part and the retry alone", () => {
		/** A remote type whose `hostAddress` throws while `throws.now` is set. */
		const throws = { now: false };
		const Placed = remote("app.placed", {
			version: 1,
			params: {},
			hostAddress: () => {
				if (throws.now) throw new Error("no address");
				return Server();
			},
			state: { text: str() },
			methods: {},
		});
		const PLACED = wireNames(Placed);

		/** Binds `hold` of `Placed` with `text`. */
		const bindText = (peer: RawPeer, hold: number, text: string): void => {
			const members = [{ member: PLACED.state.text!, value: jsonPart(text) }];
			peer.send({ kind: "bound", holds: [{ hold, granted: PLACED.granted, members, failed: [] }] });
		};

		it("fails every binding broken; a new reference holds anew; a retry moves only its binding, keeping its last value", async () => {
			throws.now = false;
			const { client, peer } = await rawProvider({ limits: { part: 64 } });
			const a1 = client.hold(Placed, {}, context) as unknown as Reference<typeof Placed>;
			const a2 = client.hold(Placed, {}, context) as unknown as Reference<typeof Placed>;
			const { hold } = await peer.next("hold");
			bindText(peer, hold, "short");
			await waitLive(a2);
			const watch = changesOf(await a1.text.watch(context));
			// A state part past the link's limit: the shared object fails, every binding with it.
			peer.send({
				kind: "state",
				holds: [
					{
						hold,
						members: [{ member: PLACED.state.text!, ops: jsonPart([["r", "x".repeat(100)]]) }],
						failed: [],
						retired: [],
						fresh: [],
					},
				],
			});
			await delivered();
			expect(await peer.next("release")).toMatchObject({ hold });
			expect([a1.state.value, a2.state.value]).toMatchObject([
				{ kind: "failed", cause: { kind: "broken", error: { code: "too_large" } } },
				{ kind: "failed", cause: { kind: "broken", error: { code: "too_large" } } },
			]);
			// C makes a new hold, owning the new entry.
			const c = client.hold(Placed, {}, context);
			const held = await peer.next("hold");
			// A1 alone moves to a private hold, its watch and last value its own.
			a1.retry();
			const retried = await peer.next("hold");
			expect(retried.hold).not.toBe(held.hold);
			expect([a1.state.value.kind, a2.state.value.kind, a1.text.value]).toEqual(["loading", "failed", "short"]);
			bindText(peer, retried.hold, "again");
			await waitLive(a1);
			await delivered();
			expect(valuesOf(watch)).toEqual([{ failed: expect.stringContaining("over the wire limit") }, "again"]);
			// D joins C's entry, not A1's private object.
			bindText(peer, held.hold, "c");
			await waitLive(c);
			const d = client.hold(Placed, {}, context) as unknown as Reference<typeof Placed>;
			expect([d.state.value.kind, d.text.value, taken(peer, "hold")]).toEqual(["live", "c", 0]);
			// The old object's last binding leaves: nothing more is sent for it.
			a2.release();
			c.release();
			await delivered();
			expect(taken(peer, "release")).toBe(0);
			d.release();
			a1.release();
			await delivered();
			expect(
				peer.received
					.filter((m) => m.kind === "release")
					.map((m) => (m as { hold: number }).hold)
					.sort(),
			).toEqual([held.hold, retried.hold].sort());
		});

		it("a retry whose placement throws fails only that binding; the old object's last binding retrying ends it", async () => {
			const { client, peer } = await rawProvider({ limits: { part: 64 } });
			throws.now = false;
			const a1 = client.hold(Placed, {}, context);
			const a2 = client.hold(Placed, {}, context);
			const { hold } = await peer.next("hold");
			bindText(peer, hold, "x".repeat(100));
			await delivered();
			await peer.next("release");
			throws.now = true;
			a1.retry();
			expect(a1.state.value).toMatchObject({
				kind: "failed",
				cause: { kind: "broken", error: { message: expect.stringContaining("no address") } },
			});
			expect(a2.state.value).toMatchObject({ kind: "failed", cause: { error: { code: "too_large" } } });
			throws.now = false;
			// A2, the old object's last binding, retries: the old object ends, A2 holds on its own.
			a2.retry();
			const { hold: again } = await peer.next("hold");
			bindText(peer, again, "ok");
			await waitLive(a2);
			a1.retry();
			expect((await peer.next("hold")).hold).toBe(again + 1);
			throws.now = false;
		});
	});

	/**
	 * What each generation's `hostAddress` does now: the session id it places on, or a function that answers the
	 * address (or throws).
	 */
	const placing = new Map<number, string | (() => Address)>();
	/** The generations whose `hostAddress` ran, in order. */
	const placements: number[] = [];

	/**
	 * A copy of the remote type `app.gen` as plugin generation `gen` bundles it: equal name, version and fingerprint
	 * (its references share one hold), its `hostAddress` that generation's code. `token`, which only that code
	 * keeps, stands for the generation's scope: collected once nothing keeps the copy.
	 */
	function generation(gen: number) {
		const token = { gen };
		const Type = remote("app.gen", {
			version: 1,
			params: {},
			hostAddress: () => {
				placements.push(token.gen);
				const now = placing.get(token.gen) ?? "s1";
				return typeof now === "string" ? Session({ id: now }) : now();
			},
			state: { text: str() },
			methods: {},
		});
		return { Type, token: new WeakRef(token) };
	}
	const GEN = wireNames(generation(-1).Type);

	/** Binds `hold` with `text`: past the link's 64-byte part limit when long, failing its object `too_large`. */
	const bindGen = (peer: RawPeer, hold: number, text: string): void => {
		const members = [{ member: GEN.state.text!, value: jsonPart(text) }];
		peer.send({ kind: "bound", holds: [{ hold, granted: GEN.granted, members, failed: [] }] });
	};

	/**
	 * Generations 0 and 1 hold one shared object, failed `too_large/part` (each retries alone from there), on a client
	 * whose parent link has a 64-byte part limit and records its spans in `telemetry`; `placements` empty.
	 */
	async function sharedTooLarge(telemetry?: InMemoryTelemetryContext) {
		placing.clear();
		placements.length = 0;
		const { client, peer } = await rawProvider({ limits: { part: 64 }, telemetry });
		const [g0, g1] = [generation(0), generation(1)];
		const refs = [client.hold(g0.Type, {}, context), client.hold(g1.Type, {}, context)] as const;
		const { hold } = await peer.next("hold");
		bindGen(peer, hold, "x".repeat(100));
		await delivered();
		await peer.next("release");
		expect([placements, taken(peer, "hold")]).toEqual([[0, 1], 0]);
		placements.length = 0;
		return { client, peer, refs, first: g0.token };
	}

	/** Retries `ref` alone and binds its new hold with `text`; the hold message. */
	async function retryAlone(peer: RawPeer, ref: Reference<Contract>, text: string) {
		ref.retry();
		const held = await peer.next("hold");
		bindGen(peer, held.hold, text);
		await waitLive(ref);
		return held;
	}

	describe("a shared object keeps no consumer's contract (hot swap)", () => {
		it("the first generation's contract is collected while a joiner of the second keeps the hold", async () => {
			placing.clear();
			const { client, peer } = await rawProvider();
			const { second, first } = await (async () => {
				const g0 = generation(0);
				const a = client.hold(g0.Type, {}, context);
				bindGen(peer, (await peer.next("hold")).hold, "one");
				await waitLive(a);
				const b = client.hold(generation(1).Type, {}, context);
				expect([b.state.value.kind, taken(peer, "hold")]).toEqual(["live", 0]);
				a.release();
				return { second: b, first: g0.token };
			})();
			await delivered();
			await expectCollected(first);
			expect([second.state.value.kind, second.text.value, taken(peer, "release")]).toEqual(["live", "one", 0]);
			second.release();
		});

		it("the first generation retries alone and leaves: the old object keeps the second, not the first's contract", async () => {
			const { peer, refs, first } = await sharedTooLarge();
			await (async () => {
				await retryAlone(peer, refs[0], "zero");
				expect([placements, refs[1].state.value.kind]).toEqual([[0], "failed"]);
				refs[0].release();
			})();
			await delivered();
			await expectCollected(first);
			// The second, still on the old object, retries by its own contract.
			placements.length = 0;
			await retryAlone(peer, refs[1], "one");
			expect([placements, refs[1].text.value]).toEqual([[1], "one"]);
			refs[1].release();
		});

		it("the second generation retries alone first: placed by its own contract, the first's collected once it leaves", async () => {
			const { peer, refs, first } = await sharedTooLarge();
			await retryAlone(peer, refs[1], "one");
			expect([placements, refs[0].state.value.kind]).toEqual([[1], "failed"]);
			refs[0].release();
			await delivered();
			await expectCollected(first);
			expect([refs[1].state.value.kind, refs[1].text.value]).toEqual(["live", "one"]);
			refs[1].release();
		});

		it("a repeated retry alone places by the retrying reference's contract each time", async () => {
			const { peer, refs, first } = await sharedTooLarge();
			// The private object fails past the limits again: the next retry moves the reference to another one.
			refs[1].retry();
			bindGen(peer, (await peer.next("hold")).hold, "x".repeat(100));
			await delivered();
			await peer.next("release");
			expect([placements, refs[1].state.value.kind]).toEqual([[1], "failed"]);
			refs[0].release();
			await delivered();
			await expectCollected(first);
			placements.length = 0;
			await retryAlone(peer, refs[1], "one");
			expect([placements, refs[1].text.value]).toEqual([[1], "one"]);
			refs[1].release();
		});

		it("a retry whose placement computes another address holds there: its path and address from one placement", async () => {
			const { peer, refs } = await sharedTooLarge();
			placing.set(1, "s2");
			const moved = await retryAlone(peer, refs[1], "one");
			const stayed = await retryAlone(peer, refs[0], "zero");
			expect([moved.address, stayed.address, placements]).toEqual([
				{ kind: "session", params: { id: "s2" } },
				{ kind: "session", params: { id: "s1" } },
				[1, 0],
			]);
			for (const ref of refs) ref.release();
		});

		it("a placement that throws fails only its own generation's retry; the other's retry is placed by its own", async () => {
			const { peer, refs, first } = await sharedTooLarge();
			placing.set(0, () => {
				throw new Error("wrong placement");
			});
			await retryAlone(peer, refs[1], "one");
			expect(placements).toEqual([1]);
			refs[0].retry();
			expect([placements, refs[0].state.value, refs[1].state.value.kind]).toEqual([
				[1, 0],
				expect.objectContaining({
					kind: "failed",
					cause: {
						kind: "broken",
						error: expect.objectContaining({ message: expect.stringContaining("wrong placement") }),
					},
				}),
				"live",
			]);
			refs[0].release();
			await delivered();
			await expectCollected(first);
			expect(refs[1].text.value).toBe("one");
			refs[1].release();
		});

		it("a private retry's hold span names the kind of the host its placement chose; a failed placement's the old one", async () => {
			const telemetry = new InMemoryTelemetryContext();
			const { peer, refs } = await sharedTooLarge(telemetry);
			placing.set(1, () => {
				throw new Error("no address");
			});
			refs[1].retry();
			placing.set(1, () => Server());
			const moved = await retryAlone(peer, refs[1], "one");
			const holds = telemetry.getSpans().filter(({ name }) => name === "chord.hold");
			expect([moved.address, holds.slice(-2).map(({ attributes }) => attributes)]).toEqual([
				{ kind: "server", params: {} },
				[
					expect.objectContaining({ "address.kind": "session", outcome: "failed" }),
					expect.objectContaining({ "address.kind": "server", outcome: "bound" }),
				],
			]);
			for (const ref of refs) ref.release();
		});

		for (const order of ["while the other stays", "as the old object's last"] as const) {
			it(`a reference released while its retry's placement runs holds nothing (${order})`, async () => {
				const { peer, refs } = await sharedTooLarge();
				if (order === "as the old object's last") {
					await retryAlone(peer, refs[1], "one");
					placements.length = 0;
				}
				placing.set(0, () => {
					refs[0].release();
					return Session({ id: "s1" });
				});
				refs[0].retry();
				await delivered();
				expect([placements, refs[0].state.value.kind, refs[1].state.value.kind, taken(peer, "hold")]).toEqual([
					[0],
					"ended",
					order === "as the old object's last" ? "live" : "failed",
					0,
				]);
				refs[1].release();
			});
		}

		it("a reference retried again while its retry's placement runs holds once, by the inner retry", async () => {
			const { peer, refs } = await sharedTooLarge();
			let nested = true;
			placing.set(0, () => {
				if (nested) {
					nested = false;
					refs[0].retry();
				}
				return Session({ id: "s1" });
			});
			refs[0].retry();
			const { hold } = await peer.next("hold");
			bindGen(peer, hold, "zero");
			await waitLive(refs[0]);
			await delivered();
			expect([placements, refs[0].text.value, refs[1].state.value.kind, taken(peer, "hold")]).toEqual([
				[0, 0],
				"zero",
				"failed",
				0,
			]);
			for (const ref of refs) ref.release();
		});
	});

	describe("a kept failure keeps no live stack (hot swap)", () => {
		it("a kept failure keeps nothing of the code that threw it: its stack is text before it is kept", async () => {
			const { refs } = await sharedTooLarge();
			// The placement's error is made by a closure over `scope`: its unformatted stack keeps that frame's function.
			const scope = (() => {
				const scope = { thrown: 0 };
				placing.set(0, () => {
					scope.thrown++;
					throw new ChordError({ code: "unavailable", message: "no address now" });
				});
				return new WeakRef(scope);
			})();
			refs[0].retry();
			placing.delete(0);
			expect(refs[0].state.value).toMatchObject({ kind: "failed", cause: { kind: "broken" } });
			await expectCollected(scope);
			expect(refs[0].state.value).toMatchObject({ cause: { error: { message: "no address now" } } });
			for (const ref of refs) ref.release();
		});

		/** What a failing placement throws: a ChordError, an Error (kept as its wrapper's cause), or a ChordError over one. */
		const thrown: readonly [string, () => Error, string][] = [
			["a ChordError", () => new ChordError({ code: "unavailable", message: "no address now" }), "no address now"],
			[
				"an Error, kept as the cause of its ChordError",
				() => new Error("no address now"),
				"app.gen: no address now",
			],
			[
				"a ChordError with an Error as its cause",
				() => new ChordError({ code: "unavailable", message: "no address now" }, { cause: new Error("below") }),
				"no address now",
			],
		];
		for (const [what, make, message] of thrown) {
			for (const which of [0, 1] as const) {
				it(`a retry whose placement throws ${what} keeps none of its frames (generation ${which} retries)`, async () => {
					const { refs } = await sharedTooLarge();
					// Made by a closure over `scope`: an unformatted stack (its own or a cause's) keeps that frame's function.
					const scope = (() => {
						const scope = { thrown: 0 };
						placing.set(which, () => {
							scope.thrown++;
							throw make();
						});
						return new WeakRef(scope);
					})();
					refs[which].retry();
					placing.delete(which);
					expect([refs[which].state.value, refs[1 - which].state.value.kind]).toEqual([
						expect.objectContaining({
							kind: "failed",
							cause: { kind: "broken", error: expect.objectContaining({ message }) },
						}),
						"failed",
					]);
					await expectCollected(scope);
					expect(refs[which].state.value).toMatchObject({ cause: { error: { message } } });
					for (const ref of refs) ref.release();
				});
			}
		}
	});

	describe("seen members", () => {
		it("a join to a live object with a failed member: no last value, its watch waits until a value arrives", async () => {
			const { client, peer } = await rawProvider();
			const a = client.hold(Panel, {}, context) as unknown as Reference<typeof Panel>;
			const { hold } = await peer.next("hold");
			bindPanel(peer, hold, "wide", { x: 7, y: 1 });
			await waitLive(a);
			setX(peer, hold, undefined);
			await delivered();
			const b = client.hold(Panel, {}, context) as unknown as Reference<typeof Panel>;
			expect([await opened(a.x), await opened(b.x)]).toEqual([{ opened: 7 }, { waiting: "x threw" }]);
			// A watch asked for meanwhile opens at the first value that arrives (ERNDL-1797).
			const waiting = b.x.watch(context);
			setX(peer, hold, 8);
			await delivered();
			const watch = await waiting;
			expect(watch.value).toBe(8);
			await watch.stop();
			expect(await opened(b.x)).toEqual({ opened: 8 });
		});

		it("a member not granted at the join: likewise, also across grants (missing, present, missing)", async () => {
			const { client, peer } = await rawProvider();
			const a = client.hold(Panel, {}, context);
			const { hold } = await peer.next("hold");
			bindPanel(peer, hold, "wide", { x: 1, y: 2 });
			await waitLive(a);
			// Taken while granted: a reference that was live has a grantable member only while granted.
			const ay = a.y!;
			peer.send({ kind: "loading", hold });
			bindPanel(peer, hold, "narrow", { x: 3 });
			await delivered();
			const b = client.hold(Panel, {}, context);
			expect((await opened(ay)).opened).toBe(2);
			expect([a.y, b.y]).toEqual([undefined, undefined]);
			peer.send({ kind: "loading", hold });
			bindPanel(peer, hold, "wide", { x: 4, y: 5 });
			await delivered();
			const by = b.y!;
			peer.send({ kind: "loading", hold });
			bindPanel(peer, hold, "narrow", { x: 6 });
			await delivered();
			// Seen while present: its own last value now.
			expect((await opened(by)).opened).toBe(5);
		});

		it("a join while loading sees nothing of before: the reconnect's snapshot with x failed has its watch wait; the old one starts at 7", async () => {
			const { client, peer } = await rawProvider();
			const a = client.hold(Panel, {}, context) as unknown as Reference<typeof Panel>;
			bindPanel(peer, (await peer.next("hold")).hold, "wide", { x: 7, y: 1 });
			await waitLive(a);
			expect(a.x.value).toBe(7);
			peer.close();
			await transported();
			const b = client.hold(Panel, {}, context) as unknown as Reference<typeof Panel>;
			const next = await rawParent(client);
			bindPanel(next, (await next.next("hold")).hold, "wide", { y: 2 });
			await waitLive(b);
			expect([await opened(a.x), await opened(b.x)]).toEqual([{ opened: 7 }, { waiting: "member threw" }]);
		});

		it("failed, then good, then failed again before the joiner's first read: the joiner keeps that value as its own", async () => {
			const { client, peer } = await rawProvider();
			const a = client.hold(Panel, {}, context) as unknown as Reference<typeof Panel>;
			const { hold } = await peer.next("hold");
			bindPanel(peer, hold, "wide", { x: 7, y: 1 });
			await waitLive(a);
			setX(peer, hold, undefined);
			await delivered();
			const b = client.hold(Panel, {}, context) as unknown as Reference<typeof Panel>;
			setX(peer, hold, 9);
			setX(peer, hold, undefined);
			await delivered();
			expect(await opened(b.x)).toEqual({ opened: 9 });
		});

		it("unseen members and own last values survive the retry alone after too_large/part", async () => {
			const { client, peer } = await rawProvider({ limits: { part: 64 } });
			const a = client.hold(Panel, {}, context) as unknown as Reference<typeof Panel>;
			const { hold } = await peer.next("hold");
			bindPanel(peer, hold, "wide", { x: 7, y: 1 });
			await waitLive(a);
			setX(peer, hold, undefined);
			await delivered();
			const b = client.hold(Panel, {}, context) as unknown as Reference<typeof Panel>;
			expect((await opened(b.y!)).opened).toBe(1);
			const y = WIDE.state.y!;
			peer.send({
				kind: "state",
				holds: [
					{
						hold,
						members: [{ member: y, ops: jsonPart([["r", "y".repeat(100)]]) }],
						failed: [],
						retired: [],
						fresh: [],
					},
				],
			});
			await delivered();
			await peer.next("release");
			b.retry();
			const { hold: own } = await peer.next("hold");
			bindPanel(peer, own, "wide", { y: 2 });
			await waitLive(b);
			// x: still unseen (failed at the join, no value since); y: its own.
			expect(await opened(b.x)).toEqual({ waiting: "member threw" });
			setX(peer, own, 3);
			setX(peer, own, undefined);
			await delivered();
			expect(await opened(b.x)).toEqual({ opened: 3 });
		});
	});

	describe("the accepted differences", () => {
		it("presence and activity at the provider: one entry and count per hold; a non-final release changes neither", async () => {
			const { server, client } = await linked((h) => void serveNotes(h));
			const listed = (): number => (server.references(Notes).value as unknown[]).length;
			const a = await client.get(Notes, { session: "S1" }, context);
			const b = await client.get(Notes, { session: "S1" }, context);
			const other = await client.get(Notes, { session: "S2" }, context);
			await transported();
			expect([listed(), server.activity.value.references]).toEqual([2, 2]);
			a.release();
			await transported();
			expect([listed(), server.activity.value.references]).toEqual([2, 2]);
			b.release();
			other.release();
			await transported();
			expect([listed(), server.activity.value.references]).toEqual([0, 0]);
		});

		it("a commit in transit: a joiner first reads the replica, then gets the commit", async () => {
			const { client, peer } = await rawProvider();
			const a = client.hold(Notes, { session: "S1" }, context);
			const hold = await bindNext(peer, [{ text: "a" }]);
			await waitLive(a);
			peer.send({
				kind: "state",
				holds: [
					{
						hold,
						members: [{ member: EDITOR.state.count!, ops: jsonPart([["r", 2]]) }],
						failed: [],
						retired: [],
						fresh: [],
					},
				],
			});
			const b = client.hold(Notes, { session: "S1" }, context);
			expect(b.count.value).toBe(1);
			await delivered();
			expect(b.count.value).toBe(2);
		});

		it("part limits apply to received parts: a value grown past the limit by deltas does not fail a joiner; an oversized call result fails only its call", async () => {
			const { client, peer } = await rawProvider({ limits: { part: 64 } });
			const a = client.hold(Notes, { session: "S1" }, context) as unknown as Reference<typeof Notes>;
			const hold = await bindNext(peer);
			await waitLive(a);
			for (let n = 0; n < 6; n++) {
				const ops = jsonPart([["p", [], n, 0, [{ text: "0123456789" }]]]);
				peer.send({
					kind: "state",
					holds: [{ hold, members: [{ member: EDITOR.state.notes!, ops }], failed: [], retired: [], fresh: [] }],
				});
			}
			await delivered();
			expect(JSON.stringify(a.notes.value).length).toBeGreaterThan(64);
			const b = client.hold(Notes, { session: "S1" }, context) as unknown as Reference<typeof Notes>;
			expect(b.state.value).toEqual({ kind: "live" });
			const calling = rejection(b.add!({ text: "x" }, context));
			const { call } = await peer.next("call");
			peer.send({ kind: "result", call, value: jsonPart("y".repeat(100)) });
			expect(await calling).toMatchObject({ code: "too_large" });
			expect([a.state.value.kind, b.state.value.kind]).toEqual(["live", "live"]);
		});

		it("watch callbacks of one shared commit run in subscription order, not hold order (accepted difference 9)", async () => {
			const { client, peer } = await rawProvider();
			const a = client.hold(Notes, { session: "S1" }, context);
			const b = client.hold(Notes, { session: "S1" }, context);
			const hold = await bindNext(peer);
			await waitLive(b);
			const order: string[] = [];
			// B subscribes first, though A holds first.
			(await b.count.watch(context)).start(async () => void order.push("b"));
			(await a.count.watch(context)).start(async () => void order.push("a"));
			peer.send({
				kind: "state",
				holds: [
					{
						hold,
						members: [{ member: EDITOR.state.count!, ops: jsonPart([["r", 4]]) }],
						failed: [],
						retired: [],
						fresh: [],
					},
				],
			});
			await delivered();
			expect(order).toEqual(["b", "a"]);
		});

		it("a joining getter makes no hold and no window turn: it resolves with the replica at once", async () => {
			const { client, peer } = await rawProvider();
			const a = await (async () => {
				const getting = client.get(Notes, { session: "S1" }, context);
				await bindNext(peer, [{ text: "a" }]);
				return getting;
			})();
			const b = await client.get(Notes, { session: "S1" }, context);
			expect([b.count.value, taken(peer, "hold")]).toEqual([1, 0]);
			expect(a.notes.value).toBe(b.notes.value);
		});
	});

	describe("events", () => {
		const PLAYER = wireNames(Match, MATCH_PLAYER);

		/** An `event` message of `Match`'s paddle for `hold` with `y`. */
		const paddle = (peer: RawPeer, hold: number, ...ys: number[]): void =>
			peer.send({
				kind: "event",
				events: ys.map((y) => ({ hold, member: PLAYER.events.paddle!, at: 1, value: jsonPart({ y }) })),
			});

		/** `Match` bound as a player over a raw provider: two references to it. */
		const match = async () => {
			const { client, peer } = await rawProvider();
			const a = client.hold(Match, { id: 1 }, context) as unknown as Reference<typeof Match>;
			const { hold } = await peer.next("hold");
			const members = [{ member: PLAYER.state.score!, value: jsonPart(0) }];
			peer.send({ kind: "bound", holds: [{ hold, granted: PLAYER.granted, members, failed: [] }] });
			await waitLive(a);
			return { client, peer, hold, a };
		};

		it("a subscription survives its reference's retry alone after too_large/part: the private hold's events reach it", async () => {
			const { client, peer } = await rawProvider({ limits: { part: 64 } });
			const a1 = client.hold(Match, { id: 1 }, context) as unknown as Reference<typeof Match>;
			const a2 = client.hold(Match, { id: 1 }, context) as unknown as Reference<typeof Match>;
			const { hold } = await peer.next("hold");
			const bound = (id: number): void =>
				peer.send({
					kind: "bound",
					holds: [
						{
							hold: id,
							granted: PLAYER.granted,
							members: [{ member: PLAYER.state.score!, value: jsonPart(0) }],
							failed: [],
						},
					],
				});
			bound(hold);
			await waitLive(a1);
			const heard: string[] = [];
			await a1.paddle!.on(({ value }) => void heard.push(`a1:${value.y}`), context);
			await a2.paddle!.on(({ value }) => void heard.push(`a2:${value.y}`), context);
			const ops = jsonPart([["r", "x".repeat(100)]]);
			peer.send({
				kind: "state",
				holds: [{ hold, members: [{ member: PLAYER.state.score!, ops }], failed: [], retired: [], fresh: [] }],
			});
			await delivered();
			await peer.next("release");
			a1.retry();
			const { hold: own } = await peer.next("hold");
			bound(own);
			await waitLive(a1);
			paddle(peer, own, 1);
			paddle(peer, hold, 2);
			await delivered();
			expect([heard, a2.state.value.kind]).toEqual([["a1:1"], "failed"]);
		});

		for (const terminal of ["gone", "the host's close", "revocation"] as const) {
			it(`${terminal} ends every reference sharing the hold once: its watches, event subscriptions and running calls`, async () => {
				const client = createHost<TestPrincipal>({
					revokedBy: (principal) => (principal.kind === "guest" ? [principal.session] : []),
					onError: () => {},
				});
				await client.load([], context);
				const peer = await rawParent(client);
				// Two references of a guest's scope (revocation ends a revoked principal's, never the host's own).
				const refs: Reference<typeof Match>[] = [];
				const ready = Promise.withResolvers<void>();
				const scope = client
					.root(
						async (ctx) => {
							for (let n = 0; n < 2; n++)
								refs.push((await ctx.get(Match, { id: 1 })) as Reference<typeof Match>);
							ready.resolve();
							await new Promise(() => {});
						},
						context,
						{ principal: { kind: "guest", session: "S1" } },
					)
					.catch(() => {});
				const { hold } = await peer.next("hold");
				const members = [{ member: PLAYER.state.score!, value: jsonPart(0) }];
				peer.send({ kind: "bound", holds: [{ hold, granted: PLAYER.granted, members, failed: [] }] });
				await ready.promise;
				const states = await Promise.all(refs.map(async (ref) => statesOf(await ref.state.watch(context))));
				const watches = await Promise.all(refs.map((ref) => ref.score.watch(context)));
				const heard: string[] = [];
				const paddles = refs.map((ref) => ref.paddle!);
				for (const [index, member] of paddles.entries()) {
					await member.on(({ value }) => void heard.push(`${index}:${value.y}`), context);
				}
				const calls = refs.map((ref) => rejection(ref.bump!(context)));
				await peer.next("call");
				await peer.next("call");
				paddle(peer, hold, 1);
				await delivered();
				expect(heard).toEqual(["0:1", "1:1"]);
				if (terminal === "gone") {
					const error = { kind: "chord", error: { code: "released", reason: "ended", message: "ended" } } as const;
					peer.send({ kind: "gone", hold, error });
					await delivered();
				} else if (terminal === "revocation") {
					client.revoke("S1", context);
				} else {
					await client.close(context);
				}
				const code = terminal === "revocation" ? "forbidden" : "released";
				// Ended once each: no other state on the way, their state watches ended with it.
				expect([refs.map((ref) => ref.state.value.kind), states]).toEqual([
					["ended", "ended"],
					[[], []],
				]);
				expect(await Promise.all(watches.map((watch) => watch.closed))).toEqual([
					{ kind: "ended" },
					{ kind: "ended" },
				]);
				// The host's close closes its links first: running calls see the link drop.
				const called = terminal === "the host's close" ? "unavailable" : code;
				expect((await Promise.all(calls)).map((error) => (error as ChordError).code)).toEqual([called, called]);
				// Their last state stays readable: the replica's value, the last grant and its given member (the same one).
				expect(refs.map((ref) => [ref.score.value, ref.paddle === paddles[refs.indexOf(ref)]])).toEqual([
					[0, true],
					[0, true],
				]);
				// Their subscriptions ended: a new one is refused, and nothing more reaches the old listeners.
				expect(await rejection(paddles[0]!.on(() => {}, context))).toMatchObject({ code });
				if (!peer.closed) paddle(peer, hold, 2);
				await delivered();
				expect(heard).toEqual(["0:1", "1:1"]);
				await client.close(context);
				await scope;
			});
		}

		it("two references subscribed to one member each get every event once; stopping one leaves the other's", async () => {
			const { client, peer, hold, a } = await match();
			const b = client.hold(Match, { id: 1 }, context) as unknown as Reference<typeof Match>;
			const seen: string[] = [];
			const stopA = await a.paddle!.on(({ value }) => void seen.push(`a${value.y}`), context);
			await b.paddle!.on(({ value }) => void seen.push(`b${value.y}`), context);
			paddle(peer, hold, 1);
			await delivered();
			stopA.stop();
			paddle(peer, hold, 2);
			await delivered();
			expect(seen).toEqual(["a1", "b1", "b2"]);
		});

		it("an event in transit when a reference joins reaches it; one queued for the host's flush before it bound does not", async () => {
			const { client, peer, hold, a } = await match();
			const seen: string[] = [];
			// In transit: sent before B joins, delivered after.
			paddle(peer, hold, 1);
			const b = client.hold(Match, { id: 1 }, context) as unknown as Reference<typeof Match>;
			await b.paddle!.on(({ value }) => void seen.push(`b${value.y}`), context);
			await delivered();
			expect(seen).toEqual(["b1"]);
			// Queued for the flush: C joins in A's listener of the first of two entries; it gets neither.
			let c: Reference<typeof Match> | undefined;
			await a.paddle!.on(({ value }) => {
				if (value.y !== 2 || c !== undefined) return;
				c = client.hold(Match, { id: 1 }, context) as unknown as Reference<typeof Match>;
				void c.paddle!.on(({ value: later }) => void seen.push(`c${later.y}`), context);
			}, context);
			paddle(peer, hold, 2, 3);
			await delivered();
			paddle(peer, hold, 4);
			await delivered();
			expect(seen).toEqual(["b1", "b2", "b3", "b4", "c4"]);
		});

		it("a binding's event cutoff stays when another binding joins", async () => {
			const { client, peer, hold, a } = await match();
			const seen: number[] = [];
			await a.paddle!.on(({ value }) => void seen.push(value.y), context);
			paddle(peer, hold, 1);
			client.hold(Match, { id: 1 }, context);
			await delivered();
			expect(seen).toEqual([1]);
		});
	});

	describe("cancellation (accepted difference 4)", () => {
		it("a non-final release: the caller gets released, the provider's handler aborted, a sibling's call survives; the last release: released", async () => {
			let probe: ReturnType<typeof serveNotes> | undefined;
			const { client } = await linked((h) => {
				probe = serveNotes(h);
			});
			const a = (await client.get(Notes, { session: "S1" }, context)) as Reference<typeof Notes>;
			const b = (await client.get(Notes, { session: "S1" }, context)) as Reference<typeof Notes>;
			const aCall = rejection(a.wait(context));
			const bCall = rejection(b.wait(context));
			await transported();
			expect(probe!.waits).toHaveLength(2);
			a.release();
			expect(await aCall).toMatchObject({ code: "released" });
			await transported();
			expect(probe!.waits.map((ctx) => (ctx.abortSignal?.reason as ChordError | undefined)?.code)).toEqual([
				"aborted",
				undefined,
			]);
			b.release();
			expect(await bCall).toMatchObject({ code: "released" });
			await transported();
			expect((probe!.waits[1]!.abortSignal?.reason as ChordError).code).toBe("released");
		});

		/** A waiter placed on a session's worker: `wait(tag)` records its tag, resolves when its context aborts. */
		const Waiter = remote("app.waiter", {
			version: 1,
			params: { session: str() },
			hostAddress: ({ session }) => Session({ id: session }),
			state: { n: int() },
			methods: { wait: method(str()) },
		});

		/** Serves `Waiter`, recording each call's tag in `seen`. */
		const serveWaiter = (h: FacetHost<TestPrincipal>, seen: string[]): void =>
			h.serve(Waiter, () => ({
				n: constant(0),
				wait: async (tag, ctx) => {
					seen.push(tag);
					await new Promise((resolve) => ctx.abortSignal?.addEventListener("abort", resolve));
					return null;
				},
			}));

		it("through a relay with an upstream window of 1 (A1 running, A2 and B1 queued there): the worker sees A1 and B1, never A2", async () => {
			const seen: string[] = [];
			const { tab } = await relayed({ workerCallWindow: 1, worker: (h) => serveWaiter(h, seen) });
			const a = (await tab.get(Waiter, { session: "S1" }, context)) as Reference<typeof Waiter>;
			const b = (await tab.get(Waiter, { session: "S1" }, context)) as Reference<typeof Waiter>;
			const calls = [rejection(a.wait("A1", context)), rejection(a.wait("A2", context))];
			const sibling = rejection(b.wait("B1", context));
			await transported();
			expect(seen).toEqual(["A1"]);
			a.release();
			await Promise.all(calls);
			await transported();
			expect(seen).toEqual(["A1", "B1"]);
			b.release();
			expect(await sibling).toMatchObject({ code: "released" });
		});

		it("through two relays with upstream windows 2 and 1, owners interleaved: the provider never sees the released owner's queued call", async () => {
			const Deep = hostKind("deep");
			const DeepWaiter = remote("app.deep-waiter", {
				version: 1,
				params: {},
				hostAddress: () => Deep(),
				state: { n: int() },
				methods: { wait: method(str()) },
			});
			const seen: string[] = [];
			const provider = createHost<TestPrincipal>({
				address: Deep(),
				principal: { kind: "server" },
				callWindow: 1,
				onError: () => {},
			});
			await provider.load(
				[
					{
						name: "@test/deep",
						facet: defineFacet<TestPrincipal>((h) =>
							h.serve(DeepWaiter, () => ({
								n: constant(0),
								wait: async (tag, ctx) => {
									seen.push(tag);
									await new Promise((resolve) => ctx.abortSignal?.addEventListener("abort", resolve));
									return null;
								},
							})),
						),
					},
				],
				context,
			);
			/** A relay host routing `Deep` to `upstream`, with `callWindow` on the links it accepts. */
			const relay = async (upstream: Host<TestPrincipal>, callWindow: number) => {
				const host = createHost<TestPrincipal>({
					address: Server(),
					principal: { kind: "server" },
					callWindow,
					onError: () => {},
				});
				host.route(
					Deep,
					{
						authorize: () => true,
						resolve: async () => {
							const [near, far] = memoryLinkPair();
							// The upstream takes the relay as its parent: a child link carries no origins.
							upstream.connect(far, { principal: { kind: "server" }, codec: testCodec() }, context);
							return { link: near, principal: { kind: "server" } as const, codec: testCodec() };
						},
					},
					context,
				);
				await host.load([], context);
				return host;
			};
			const inner = await relay(provider, 2);
			const outer = await relay(inner, 2);
			const tab = createHost<TestPrincipal>({ onError: () => {} });
			await tab.load([], context);
			const [near, far] = memoryLinkPair();
			outer.accept(far, { principal: { kind: "owner" }, codec: testCodec() }, context);
			tab.connect(near, { principal: { kind: "server" }, codec: testCodec() }, context);
			const a = (await tab.get(DeepWaiter, {}, context)) as Reference<typeof DeepWaiter>;
			const b = (await tab.get(DeepWaiter, {}, context)) as Reference<typeof DeepWaiter>;
			// The tab's window (2) sends A1 and A2, the outer relay forwards both (2), the inner one runs A1 (1) and queues
			// A2; B1 and B2 wait in the tab.
			const calls = [
				rejection(a.wait("A1", context)),
				rejection(a.wait("A2", context)),
				rejection(b.wait("B1", context)),
				rejection(b.wait("B2", context)),
			];
			for (let i = 0; i < 6; i++) await transported();
			expect(seen).toEqual(["A1"]);
			// abort(A2) first drops A2 at the inner relay; abort(A1) then frees the provider's slot for B1. Oldest first,
			// that slot would send A2.
			a.release();
			for (let i = 0; i < 6; i++) await transported();
			expect(seen).toEqual(["A1", "B1"]);
			b.release();
			expect((await Promise.all(calls)).map((error) => (error as ChordError).code)).toEqual([
				"released",
				"released",
				"released",
				"released",
			]);
			for (let i = 0; i < 6; i++) await transported();
			expect(seen).toEqual(["A1", "B1"]);
			// Downstream first: a relay closing before its consumer would resolve its route again for it.
			for (const host of [tab, outer, inner, provider]) await host.close(context);
		});
	});

	describe("admission (accepted difference 2)", () => {
		it("a relay's authorize turned false after A is held: B joins with no hold upstream and no authorization", async () => {
			let allowed = true;
			let asked = 0;
			const { tab, server } = await relayed({
				authorize: () => {
					asked++;
					return allowed;
				},
			});
			const a = await tab.get(PlacedNotes, { session: "S1" }, context);
			await transported();
			const holds = server.activity.value.references;
			allowed = false;
			const before = asked;
			const b = await tab.get(PlacedNotes, { session: "S1" }, context);
			await transported();
			expect([asked - before, b.state.value.kind, server.activity.value.references]).toEqual([0, "live", holds]);
			expect(a.state.value.kind).toBe("live");
		});
	});

	describe("cost", () => {
		it("two references, one hold: one encode per commit", async () => {
			const telemetry = new InMemoryTelemetryContext();
			const { client } = await linked((h) => void serveNotes(h), { telemetry });
			const a = (await client.get(Notes, { session: "S1" }, context)) as Reference<typeof Notes>;
			const b = (await client.get(Notes, { session: "S1" }, context)) as Reference<typeof Notes>;
			await transported();
			const encodes = () =>
				telemetry
					.getMetrics()
					.filter(({ name }) => name === "chord.link.encodes")
					.reduce((sum, { value }) => sum + (value as number), 0);
			const before = encodes();
			await a.add!({ text: "x" }, context);
			await b.add!({ text: "y" }, context);
			await transported();
			expect(encodes() - before).toBe(2);
			expect([a.count.value, b.count.value]).toEqual([2, 2]);
		});
	});

	describe("telemetry", () => {
		it("the shared hold is a root linked to its first getter; a joining getter links to it while open; an untraced first getter gives a root without a link", async () => {
			const telemetry = new InMemoryTelemetryContext();
			const { client, peer } = await rawProvider({ telemetry });
			await telemetry.startSpan({ name: "first" }, async (span) => {
				client.hold(Notes, { session: "S1" }, withTelemetry(span, context));
			});
			await telemetry.startSpan({ name: "second" }, async (span) => {
				client.hold(Notes, { session: "S1" }, withTelemetry(span, context));
			});
			client.hold(Notes, { session: "S2" }, context);
			await telemetry.startSpan({ name: "third" }, async (span) => {
				client.hold(Notes, { session: "S2" }, withTelemetry(span, context));
			});
			await bindNext(peer);
			await bindNext(peer);
			await delivered();
			const spans = telemetry.getSpans();
			const named = (name: string) => spans.filter((span) => span.name === name);
			const [s1, s2] = named("chord.hold");
			const [first, second, third] = ["first", "second", "third"].map((name) => named(name)[0]!);
			expect([s1!.parentId, s2!.parentId]).toEqual([null, null]);
			expect(s1!.links.map(({ context: carrier }) => carrier)).toEqual([first!.context]);
			expect(s2!.links).toEqual([]);
			expect(second!.links.map(({ context: carrier }) => carrier)).toEqual([s1!.context]);
			expect(third!.links.map(({ context: carrier }) => carrier)).toEqual([s2!.context]);
		});

		it("a re-hold is a fresh root linked to the first hold's, also when the first getter was untraced; the NOOP adapter records none", async () => {
			const telemetry = new InMemoryTelemetryContext();
			const { client, peer } = await rawProvider({ telemetry });
			const held = client.hold(Notes, { session: "S1" }, context);
			await bindNext(peer);
			await waitLive(held);
			peer.close();
			await transported();
			await bindNext(await rawParent(client));
			await delivered();
			const [first, again] = telemetry.getSpans().filter((span) => span.name === "chord.hold");
			expect([first!.parentId, again!.parentId, again!.links.map(({ context: carrier }) => carrier)]).toEqual([
				null,
				null,
				[first!.context],
			]);
			// Without an adapter (NOOP) no hold span is made, whatever the getter's context: its hold carries no carrier.
			const untraced = await rawProvider();
			await telemetry.startSpan({ name: "getter" }, async (span) => {
				untraced.client.hold(Notes, { session: "S1" }, withTelemetry(span, context));
			});
			expect((await untraced.peer.next("hold")).trace).toBeUndefined();
		});
	});

	describe("GC", () => {
		const objects = instancesOf(RemoteObject, "attach");
		const paths = instancesOf(Path, "attach");

		it("no remote object stays after its last release while the path lives; a released reference kept by the app keeps none", async () => {
			const { server, client } = await linked((h) => void serveNotes(h));
			const { kept, refs } = await (async () => {
				const made = objects.length;
				const a = await client.get(Notes, { session: "S1" }, context);
				const b = await client.get(Notes, { session: "S1" }, context);
				const refs = objects.slice(made);
				expect(refs).toHaveLength(1);
				a.release();
				b.release();
				await transported();
				return { kept: [a, b], refs };
			})();
			await expectCollected(...refs);
			expect([kept, server, client]).toBeDefined();
		});

		it("a released reference (its calls cancelled, its watches) is not kept by a live sibling, its object or its link", async () => {
			let probe: ReturnType<typeof serveNotes> | undefined;
			const { server, client } = await linked((h) => {
				probe = serveNotes(h);
			});
			const b = (await client.get(Notes, { session: "S1" }, context)) as Reference<typeof Notes>;
			const refs = await (async () => {
				const a = (await client.get(Notes, { session: "S1" }, context)) as Reference<typeof Notes>;
				const call = rejection(a.wait(context));
				(await a.count.watch(context)).start(async () => {});
				await transported();
				const refs = [new WeakRef(a), new WeakRef(resolveWatchable(a.count)!)];
				a.release();
				await call;
				return refs;
			})();
			await transported();
			await expectCollected(...refs);
			expect([b.state.value.kind, probe, server]).toEqual(["live", probe, server]);
		});

		it("a released joiner with queued calls and unseen members is kept by no queue, call record or sibling", async () => {
			const client = createHost<TestPrincipal>({ onError: () => {} });
			await client.load([], context);
			const [near, far] = memoryLinkPair();
			client.connect(near, { principal: { kind: "server" }, codec: testCodec() }, context);
			const peer = new RawPeer(far, { calls: 1 });
			await peer.next("hello");
			const b = client.hold(Panel, {}, context) as unknown as Reference<typeof Panel>;
			const { hold } = await peer.next("hold");
			bindPanel(peer, hold, "wide", { x: 7, y: 1 });
			await waitLive(b);
			setX(peer, hold, undefined);
			await delivered();
			// B's call takes the window's one slot: A's calls wait in its queue.
			const sibling = b.poke!("B1", context);
			const refs = await (async () => {
				const a = client.hold(Panel, {}, context) as unknown as Reference<typeof Panel>;
				expect(await opened(a.x)).toEqual({ waiting: "x threw" });
				const queued = [rejection(a.poke!("A1", context)), rejection(a.poke!("A2", context))];
				const refs = [new WeakRef(a), new WeakRef(resolveWatchable(a.x)!)];
				a.release();
				await Promise.all(queued);
				return refs;
			})();
			await transported();
			await expectCollected(...refs);
			const { call } = await peer.next("call");
			peer.send({ kind: "result", call, value: jsonPart(1) });
			expect([await sibling, b.state.value.kind, taken(peer, "call")]).toEqual([1, "live", 0]);
		});

		it("after a retry alone, the old object keeps neither the moved binding nor the private object's forked replicas", async () => {
			const { client, peer } = await rawProvider({ limits: { part: 64 } });
			const kept = client.hold(Notes, { session: "S1" }, context);
			const refs = await (async () => {
				const moved = client.hold(Notes, { session: "S1" }, context);
				const hold = await bindNext(peer);
				await waitLive(moved);
				const ops = jsonPart([["r", [{ text: "x".repeat(100) }]]]);
				peer.send({
					kind: "state",
					holds: [{ hold, members: [{ member: EDITOR.state.notes!, ops }], failed: [], retired: [], fresh: [] }],
				});
				await delivered();
				await peer.next("release");
				moved.retry();
				bindHold(peer, (await peer.next("hold")).hold);
				await waitLive(moved);
				const own = objects.at(-1)!.deref()!;
				const refs = [new WeakRef(moved), new WeakRef(own), new WeakRef(own.member("count"))];
				moved.release();
				return refs;
			})();
			await transported();
			await expectCollected(...refs);
			expect(kept.state.value).toMatchObject({ kind: "failed", cause: { kind: "broken" } });
		});

		it("a route path dropped after its last holder takes its sharing table", async () => {
			const { server, routeLinks } = await relayed();
			const refs = await (async () => {
				const made = paths.length;
				const notes = await server.get(PlacedNotes, { session: "S1" }, context);
				const refs = paths.slice(made);
				notes.release();
				await transported();
				return refs;
			})();
			for (const link of routeLinks) link.close();
			await transported();
			await expectCollected(...refs);
			expect(server).toBeDefined();
		});
	});
});

describe("a flag-only regrant (ERNDL-1131)", () => {
	/** The names an admission grants, changed by `set`: the source of `Tools`' admission. */
	const Grants = local("app.grants", {
		version: 1,
		params: {},
		members: { names: arr(str()), set: method(arr(str())) },
	});

	const GrantsDoc = defineDocument("grants", {
		schema: obj({ names: arr(str()) }),
		version: 1,
		initial: () => ({ names: ["bash", "read"] }),
	});

	/** A contract whose grants are flags only: a regrant between them changes no member. */
	const Tools = remote("app.tools", {
		version: 1,
		params: { session: str() },
		hostAddress: ({ session }) => Session({ id: session }),
		state: { label: str() },
		ticks: { bash: { label: tickLabel("bash") }, read: { label: tickLabel("read") } },
	});

	/** Serves `Grants` and `Tools`, admitted with the flags `Grants` names. */
	function serveTools(h: FacetHost<TestPrincipal>): void {
		h.serve(Grants, (_, self) => {
			const doc = self.document(GrantsDoc);
			return {
				names: self.derive([doc], ([d]) => d.names),
				set: async (names, ctx) => {
					await doc.change((draft) => {
						draft.names = names;
					}, ctx);
					return null;
				},
			};
		});
		h.serve(Tools, () => ({ label: constant("tools") }), {
			admit: (_params, _principal, self) =>
				self.derive([self.get(Grants, {}).names], ([names]) =>
					allow({ granted: names.filter((name) => name === "bash" || name === "read") }),
				),
		});
	}

	/** Regrants `tools` from bash and read to read alone through `grants`: its state watcher and its `granted`. */
	async function regrant(
		tools: Reference<typeof Tools>,
		grants: Reference<typeof Grants>,
		settle: () => Promise<void>,
	): Promise<void> {
		const states = statesOf(await tools.state.watch(context));
		const before = tools.granted;
		expect(grantOf(tools)).toEqual(["bash", "read"]);
		await grants.set(["read"], context);
		await settle();
		// Slice 5's holder relies on it: a watcher of `ref.state` sees the regrant, `granted` is a new set.
		expect(states).toEqual(["loading", "live"]);
		expect(grantOf(tools)).toEqual(["read"]);
		expect(tools.granted).not.toBe(before);
	}

	it("on one host: the watcher of ref.state sees loading then live, granted is the new set", async () => {
		const host = createHost<TestPrincipal>({
			address: Session({ id: "S1" }),
			principal: { kind: "worker", session: "S1" },
			onError: () => {},
		});
		await host.load([{ name: "@test/app", facet: defineFacet<TestPrincipal>(serveTools) }], context);
		const tools = await host.get(Tools, { session: "S1" }, context);
		await regrant(tools, await host.get(Grants, {}, context), delivered);
		await host.close(context);
	});

	it("over a link: the same", async () => {
		const host = createHost<TestPrincipal>({
			address: Session({ id: "S1" }),
			principal: { kind: "worker", session: "S1" },
			onError: () => {},
		});
		await host.load([{ name: "@test/app", facet: defineFacet<TestPrincipal>(serveTools) }], context);
		const client = createHost<TestPrincipal>({ onError: () => {} });
		await client.load([], context);
		const [a, b] = memoryLinkPair();
		host.accept(a, { principal: { kind: "owner" }, codec: testCodec() }, context);
		client.connect(b, { principal: { kind: "server" }, codec: testCodec() }, context);
		const tools = await client.get(Tools, { session: "S1" }, context);
		await regrant(tools, await host.get(Grants, {}, context), transported);
		await client.close(context);
		await host.close(context);
	});

	it("over a relay: the same", async () => {
		const relay = await relayed({ worker: serveTools });
		const tools = await relay.tab.get(Tools, { session: "S1" }, context);
		const worker = relay.workers.get(Session({ id: "S1" }).key)!;
		const settle = async () => {
			for (let hop = 0; hop < 3; hop++) await transported();
		};
		await regrant(tools, await worker.get(Grants, {}, context), settle);
	});
});

// Found by the review of round 1 (Opus S2): only the randomized model covered an older consumer's ticks over a link.
describe("an older consumer's ticks over a link (D153 Q1)", () => {
	const DocsV1 = remote("test.docs", {
		version: 1,
		params: {},
		hostAddress: () => Server(),
		state: { list: arr(str()) },
		methods: { add: method(str()), edit: method(str()), remove: method(str()), purge: method() },
		ticks: { read: { gives: ["list", "purge"] }, write: { gives: ["add", "edit", "remove"] }, export: {}, old: {} },
	});
	// Renamed, split and removed ticks, and `purge` moved from `read` to a new tick (still given, D153 Q2).
	const DocsV2 = evolve(DocsV1, (e) =>
		e
			.renameTick("export", "download")
			.splitTick("write", { compose: { gives: ["add", "edit"] }, prune: { gives: ["remove"] } })
			.removeTick("old")
			.changeTick("read", { gives: ["list"] })
			.addTick("admin", { gives: ["purge"] }),
	);

	it("are the same-host older consumer's, and withhold a member moved under a tick not granted, and that tick", async () => {
		const { server, client } = await linked((h) =>
			h.serve(
				DocsV2,
				() => ({
					list: () => constant(["a"]),
					add: async () => null,
					edit: async () => null,
					remove: async () => null,
					purge: async () => null,
				}),
				{ admit: () => constant(allow({ granted: ["read", "compose", "prune", "download"] })), accepts: { 1: {} } },
			),
		);
		const local = await server.get(DocsV1, {}, context);
		const held = client.hold(DocsV1, {}, context);
		await waitLive(held);
		// `read` gave `purge` at v1, which `admin` gives now: not granted, so v1's `read` is not either (ERNDL-1358).
		const older = ["add", "edit", "export", "list", "remove", "write"];
		expect([[...local.granted].sort(), [...held.granted].sort()]).toEqual([older, older]);
		expect([local.purge, held.purge]).toEqual([undefined, undefined]);
		local.release();
		held.release();
		await client.close(context);
		await server.close(context);
	});
});

describe("a followed member's replica (ERNDL-1242)", () => {
	/** A feed whose `items` are followed only while watched; `title` is plain. Sorted state: items 0, title 1. */
	const Feed = remote("app.feed", {
		version: 1,
		params: {},
		hostAddress: () => Server(),
		state: { items: whileFollowed(arr(str())), title: str() },
	});
	const ITEMS = 0;
	const TITLE = 1;

	/** A client holding the feed from a raw provider that bound it without `items`; the hold it got. */
	async function feed(options: Parameters<typeof rawProvider>[0] = {}) {
		const { client, peer, errors } = await rawProvider(options);
		const got = client.get(Feed, {}, context);
		const { hold, follows } = await peer.next("hold");
		expect(follows).toBeUndefined();
		peer.send({
			kind: "bound",
			holds: [{ hold, granted: [], members: [{ member: TITLE, value: jsonPart("t") }], failed: [] }],
		});
		return { client, peer, errors, hold, feed: await got };
	}

	/** A `state` message of hold `hold` with `ops` for `items`, a fresh start for follow set `fresh` when given. */
	const items = (hold: number, ops: unknown, fresh?: number): Parameters<RawPeer["send"]>[0] => ({
		kind: "state",
		holds: [
			{
				hold,
				members: [{ member: ITEMS, ops: jsonPart(ops) }],
				failed: [],
				retired: [],
				fresh: fresh === undefined ? [] : [{ member: ITEMS, n: fresh }],
			},
		],
	});

	/** A `bound` of hold `hold` with `items` (and `title`), made after follow set `follows`. */
	const boundWith = (hold: number, value: unknown, follows: number): Parameters<RawPeer["send"]>[0] => ({
		kind: "bound",
		holds: [
			{
				hold,
				granted: [],
				members: [
					{ member: ITEMS, value: jsonPart(value) },
					{ member: TITLE, value: jsonPart("t") },
				],
				failed: [],
				follows,
			},
		],
	});

	it("binds without the member, reads not_ready, asks for it when watched and starts at its fresh value", async () => {
		const { peer, hold, feed: f } = await feed();
		expect(f.title.value).toBe("t");
		expect(() => f.items.value).toThrow("a followed member has a value only while something follows it");
		const watching = f.items.watch(context);
		expect(await peer.next("follow")).toEqual({ kind: "follow", hold, members: [ITEMS], n: 1 });
		peer.send(items(hold, [["r", ["a"]]], 1));
		const watch = await watching;
		expect(watch.value).toEqual(["a"]);
		peer.send(items(hold, [["p", [], 1, 0, ["b"]]]));
		await delivered();
		expect(f.items.value).toEqual(["a", "b"]);
	});

	it("drops what arrives after its unfollow went, and what arrives before its next fresh start: no stale value, the link stays", async () => {
		const { peer, hold, errors, feed: f } = await feed();
		const watching = f.items.watch(context);
		await peer.next("follow");
		peer.send(items(hold, [["r", ["a"]]], 1));
		await (await watching).stop();
		expect(await peer.next("follow")).toEqual({ kind: "follow", hold, members: [], n: 2 });
		// Sent before the provider learnt of the unfollow: dropped, unopened.
		peer.send(items(hold, [["p", [], 1, 0, ["stale"]]]));
		await delivered();
		const again = f.items.watch(context);
		expect((await peer.next("follow")).n).toBe(3);
		// Still in flight from before the provider's fresh start: dropped too (it would not even decode).
		peer.send(items(hold, [["p", [], 1, 0, ["older"]]]));
		peer.send(items(hold, [["r", ["x"]]], 3));
		expect((await again).value).toEqual(["x"]);
		expect(peer.closed).toBe(false);
		expect(failures(errors)).toEqual([]);
	});

	it("keeps none of a value its bound made before it followed the member", async () => {
		const { client, peer } = await rawProvider();
		const got = client.get(Feed, {}, context);
		const { hold } = await peer.next("hold");
		peer.send(boundWith(hold, ["unasked"], 0));
		const f = await got;
		// Watched now, it waits for its fresh start: the value sent unasked is not shown.
		const watching = f.items.watch(context);
		expect(await peer.next("follow")).toEqual({ kind: "follow", hold, members: [ITEMS], n: 1 });
		peer.send(items(hold, [["r", ["asked"]]], 1));
		expect((await watching).value).toEqual(["asked"]);
	});

	describe("the fence: what was made for an earlier follow is never another's start", () => {
		/** Watched, unfollowed before its first value arrived, and watched again: follow sets 1, 2 and 3. */
		async function refollowed() {
			const fed = await feed();
			const { peer, feed: f } = fed;
			const first = withCancel(context);
			const ended = f.items.watch(first.context).catch(() => undefined);
			expect((await peer.next("follow")).n).toBe(1);
			first.cancel();
			await ended;
			expect(await peer.next("follow")).toMatchObject({ members: [], n: 2 });
			const again = f.items.watch(context);
			expect(await peer.next("follow")).toMatchObject({ members: [ITEMS], n: 3 });
			return { ...fed, again };
		}

		it("drops the first follow's fresh start that arrives after the third follow went", async () => {
			const { peer, hold, again } = await refollowed();
			// Each direction is FIFO: the provider sent this before it saw the unfollow.
			peer.send(items(hold, [["r", ["first"]]], 1));
			await delivered();
			peer.send(items(hold, [["r", ["third"]]], 3));
			expect((await again).value).toEqual(["third"]);
		});

		it("drops a bound snapshot made after the first follow only", async () => {
			const { peer, hold, again } = await refollowed();
			peer.send(boundWith(hold, ["first"], 1));
			await delivered();
			peer.send(items(hold, [["r", ["third"]]], 3));
			expect((await again).value).toEqual(["third"]);
		});

		it("drops the first follow's fresh failure: the member still has no outcome, and the later watch opens", async () => {
			const { peer, hold, again, feed: f } = await refollowed();
			const error = wireError(new ChordError({ code: "unavailable", message: "old failure" }));
			peer.send({
				kind: "state",
				holds: [
					{ hold, members: [], failed: [{ member: ITEMS, error }], retired: [], fresh: [{ member: ITEMS, n: 1 }] },
				],
			});
			await delivered();
			// Dropped (Astra, ERNDL-1797 review round 1: the waiting watch no longer rejects on a failure, so only the
			// read tells that the stale failure was not taken).
			expect(() => f.items.value).toThrow(expect.objectContaining({ code: "not_ready" }));
			peer.send(items(hold, [["r", ["third"]]], 3));
			expect((await again).value).toEqual(["third"]);
		});

		it("never shows a root replacement of the old stream still in flight when the member is followed again", async () => {
			const { peer, hold, feed: f } = await feed();
			const first = f.items.watch(context);
			await peer.next("follow");
			peer.send(items(hold, [["r", ["a"]]], 1));
			await (await first).stop();
			await peer.next("follow");
			const again = f.items.watch(context);
			await peer.next("follow");
			// The old stream's root replacement (a recovery, a retirement), sent before the provider saw the unfollow.
			peer.send(items(hold, [["r", ["stale"]]]));
			await delivered();
			expect(() => f.items.value).toThrow("a followed member has a value only while something follows it");
			peer.send(items(hold, [["r", ["x"]]], 3));
			expect((await again).value).toEqual(["x"]);
		});
	});

	describe("an empty replica (none) is unseen, not an error", () => {
		it("a second reference sharing the hold before any value keeps it held: releasing the first sends no release", async () => {
			const { client, peer, feed: first } = await feed();
			const second = await client.get(Feed, {}, context);
			expect(second.state.value.kind).toBe("live");
			first.release();
			await delivered();
			expect(peer.kinds()).not.toContain("release");
			expect(second.title.value).toBe("t");
		});

		it("a loading while the first watch waits detaches and rebinds it: the next bound's value starts it", async () => {
			const { peer, hold, errors, feed: f } = await feed();
			const waiting = f.items.watch(context);
			expect((await peer.next("follow")).n).toBe(1);
			peer.send({ kind: "loading", hold });
			await delivered();
			expect(peer.closed).toBe(false);
			peer.send(boundWith(hold, ["five"], 1));
			expect((await waiting).value).toEqual(["five"]);
			expect(failures(errors)).toEqual([]);
		});

		it("a loading while the first watch waits, then a bound that has the member failed: the watch waits through the failure and opens at the next value", async () => {
			const { peer, hold, feed: f } = await feed();
			let opened = false;
			const waiting = f.items.watch(context).then((watch) => {
				opened = true;
				return watch;
			});
			await peer.next("follow");
			peer.send({ kind: "loading", hold });
			await delivered();
			const error = wireError(new ChordError({ code: "unavailable", message: "items failed" }));
			peer.send({
				kind: "bound",
				holds: [
					{
						hold,
						granted: [],
						members: [{ member: TITLE, value: jsonPart("t") }],
						failed: [{ member: ITEMS, error }],
						follows: 1,
					},
				],
			});
			await delivered();
			expect(opened).toBe(false);
			expect(() => f.items.value).toThrow("items failed");
			peer.send(items(hold, [["r", ["six"]]]));
			expect((await waiting).value).toEqual(["six"]);
		});
	});

	it("keeps no last value of a failed member once nothing follows it: its next watch waits for the next value", async () => {
		const { peer, hold, feed: f } = await feed();
		const watching = f.items.watch(context);
		await peer.next("follow");
		peer.send(items(hold, [["r", ["a"]]], 1));
		const watch = await watching;
		const error = wireError(new ChordError({ code: "unavailable", message: "items failed" }));
		peer.send({
			kind: "state",
			holds: [{ hold, members: [], failed: [{ member: ITEMS, error }], retired: [], fresh: [] }],
		});
		await delivered();
		// Its provider's object loads again: the reference keeps the failed member with its last good value...
		peer.send({ kind: "loading", hold });
		await delivered();
		await watch.stop();
		await peer.next("follow");
		// ...until nothing follows it: followed again, it has no last value to open a watch at, and waits for one.
		let opened = false;
		const again = f.items.watch(context).then((next) => {
			opened = true;
			return next;
		});
		const { n } = await peer.next("follow");
		await delivered();
		expect(opened).toBe(false);
		expect(() => f.items.value).toThrow("items failed");
		// Its object live again: the bound brings the member's value, and the watch opens at it.
		peer.send(boundWith(hold, ["b"], n));
		expect((await again).value).toEqual(["b"]);
	});

	it("a released reference that watched drops its follows: the other reference's hold sends follow []", async () => {
		const { client, peer, feed: watching } = await feed();
		const other = await client.get(Feed, {}, context);
		const watch = watching.items.watch(context);
		await peer.next("follow");
		watching.release();
		expect(await peer.next("follow")).toMatchObject({ members: [], n: 2 });
		void watch.catch(() => undefined);
		expect(other.state.value.kind).toBe("live");
	});

	it("inflates no deflated part of a member it does not follow: neither a late state nor a late bound", async () => {
		const { telemetry, counts } = await metered();
		// No compression of its own: a deflated part would be inflated asynchronously, before its entry is prepared.
		const { peer, hold, feed: f } = await feed({ telemetry });
		const watching = f.items.watch(context);
		await peer.next("follow");
		peer.send(items(hold, [["r", ["a"]]], 1));
		await (await watching).stop();
		await peer.next("follow");
		const deflated = (value: unknown) =>
			new DeflatedPart(nodeCompression.deflate(new TextEncoder().encode(JSON.stringify(value))));
		// Both made before the provider saw the unfollow: validated and acknowledged, never opened.
		peer.send({
			kind: "state",
			holds: [
				{
					hold,
					members: [{ member: ITEMS, ops: deflated([["r", ["late"]]]) }],
					failed: [],
					retired: [],
					fresh: [],
				},
			],
		});
		peer.send({
			kind: "bound",
			holds: [
				{
					hold,
					granted: [],
					members: [
						{ member: ITEMS, value: deflated(["late"]) },
						{ member: TITLE, value: jsonPart("t") },
					],
					failed: [],
					follows: 1,
				},
			],
		});
		await peer.next("ack");
		await peer.next("ack");
		expect(counts()["chord.link.inflates"] ?? 0).toBe(0);
		expect(() => f.items.value).toThrow("a followed member has a value only while something follows it");
	});

	it("costs O(members) to take a wide entry of fresh starts: its inspections grow with the members, not their square", async () => {
		/** How often taking one entry that starts `width` followed members fresh reads a fresh start's member. */
		const inspections = async (width: number): Promise<number> => {
			const names = Array.from({ length: width }, (_, at) => `m${String(at).padStart(3, "0")}`);
			const Wide = remote(`app.wide${width}`, {
				version: 1,
				params: {},
				hostAddress: () => Server(),
				state: Object.fromEntries(names.map((name) => [name, whileFollowed(int())])),
			});
			const { client, peer } = await rawProvider();
			const got = client.get(Wide, {}, context);
			const { hold } = await peer.next("hold");
			peer.send({ kind: "bound", holds: [{ hold, granted: [], members: [], failed: [] }] });
			const wide = await got;
			const watching = Promise.all(
				names.map((name) => (wide as Record<string, Watchable<number>>)[name]!.watch(context)),
			);
			const { members, n } = await peer.next("follow");
			// Each fresh start's member read counted where the entry is taken (after the codec decoded it).
			let reads = 0;
			const prepare = RemoteObject.prototype.prepare;
			RemoteObject.prototype.prepare = function (entry, link) {
				const fresh = entry.fresh.map(({ member, n: number }) => ({
					n: number,
					get member() {
						reads++;
						return member;
					},
				}));
				return prepare.call(this, { ...entry, fresh }, link);
			};
			try {
				peer.send({
					kind: "state",
					holds: [
						{
							hold,
							members: members.map((member) => ({ member, ops: jsonPart([["r", member]]) })),
							failed: [],
							retired: [],
							fresh: members.map((member) => ({ member, n })),
						},
					],
				});
				await delivered();
			} finally {
				RemoteObject.prototype.prepare = prepare;
			}
			expect((await watching).map((watch) => watch.value)).toEqual(members);
			await client.close(context);
			return reads;
		};
		const narrow = await inspections(48);
		const wide = await inspections(96);
		expect(wide, `${narrow} inspections at 48 members, ${wide} at 96`).toBeLessThanOrEqual(2 * narrow);
	});

	it("names what its references follow in each hold: a re-hold on a new link asks for it again", async () => {
		const { client, peer, hold, feed: f } = await feed();
		const watching = f.items.watch(context);
		await peer.next("follow");
		peer.send(items(hold, [["r", ["a"]]], 1));
		await watching;
		peer.close();
		await transported();
		const again = await rawParent(client);
		const rehold = await again.next("hold");
		expect(rehold.follows).toEqual({ members: [ITEMS], n: 1 });
	});
});
