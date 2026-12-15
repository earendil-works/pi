import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { bool, int, local, method, obj } from "../../src/contracts/index.ts";
import { defineDocument } from "../../src/documents/index.ts";
import { createHost, defineFacet, type HostError } from "../../src/host/index.ts";
import type { ChordHost } from "../../src/host/internal.ts";
import { ChordObject } from "../../src/host/object.ts";
import { watchStore } from "../../src/react/stores.ts";
import {
	defineRegistry,
	keyedEntries,
	type Registry,
	type RegistryTable,
	type TableItem,
} from "../../src/registries/index.ts";
import { constant, type Writable } from "../../src/state/index.ts";
import type { NativeWatchCall } from "../../src/watch.ts";
import {
	changesOf,
	delivered,
	expectCollected,
	failures,
	flushed,
	instancesOf,
	loadedPlugins,
	metered,
	settledHeap,
	storeRestartable,
} from "../support.ts";

const objects = instancesOf(ChordObject, "attempt");

/** A registry whose composition is its table as `plugin:type=value` strings. */
const Names = defineRegistry<string, readonly string[]>("app.names", { version: 1 });

const listed = (table: RegistryTable<string>): readonly string[] =>
	table.map(({ plugin, type, value }) => `${plugin}:${type ?? ""}=${value}`);

/** A host-lifetime object contributing a writable it sets with `set`. */
const Setter = local("app.setter", { version: 1, params: {}, members: { set: method(int()) } });

/** Serves `Setter` contributing a writable of `R`'s contribution type, `initial` first, `set(n)` makes `of(n)`. */
function setter<C>(R: Registry<C, unknown>, initial: C, of: (n: number) => C) {
	return (host: Parameters<Parameters<typeof loadedPlugins>[0][string]>[0]) =>
		host.serve(Setter, (_, self) => {
			const value = self.writable(initial);
			self.contribute(R, value);
			return {
				set: async (n: number) => {
					value.set(of(n));
					return null;
				},
			};
		});
}

function kinds(errors: readonly HostError[]): string[] {
	return errors.map((error) => error.kind);
}

describe("the table", () => {
	it("is sorted by plugin name, then type, a facet first: never load order", async () => {
		const { host } = await loadedPlugins({
			"@z/late": (_, self) => self.contribute(Names, "z"),
			"@a/early": (host, self) => {
				self.contribute(Names, "a");
				setter(Names, "store", String)(host);
			},
			"@m/provider": (host) => host.serve(Names, { compose: listed }),
		});
		const value = await host.registry(Names, context);
		expect(value.value).toEqual(["@a/early:=a", "@a/early:app.setter=store", "@z/late:=z"]);
		await host.close(context);
	});

	it("adapts an older contribution once per value; a newer one, or an older one without an adapter, is left out and reported once", async () => {
		const V3 = defineRegistry<string, readonly string[]>("app.versions", { version: 3 });
		const V2 = defineRegistry<{ old: string }, unknown>("app.versions", { version: 2 });
		const V1 = defineRegistry<string, unknown>("app.versions", { version: 1 });
		const V4 = defineRegistry<string, unknown>("app.versions", { version: 4 });
		const adapted: string[] = [];
		const { host, errors } = await loadedPlugins({
			"@app/provider": (host) =>
				host.serve(V3, {
					compose: listed,
					accepts: {
						2: {
							contribution: (old: { old: string }) => {
								adapted.push(old.old);
								return `adapted ${old.old}`;
							},
						},
					},
				}),
			"@app/one": (_, self) => self.contribute(V1, "one"),
			"@app/two": setter(V2, { old: "first" }, (n) => ({ old: `${n}` })),
			"@app/three": (_, self) => self.contribute(V3, "three"),
			"@app/four": (_, self) => self.contribute(V4, "four"),
		});
		const value = await host.registry(V3, context);
		expect(value.value).toEqual(["@app/three:=three", "@app/two:app.setter=adapted first"]);
		expect(errors).toEqual([
			{ kind: "contribution_refused", registry: "app.versions", plugin: "@app/four", version: 4 },
			{ kind: "contribution_refused", registry: "app.versions", plugin: "@app/one", version: 1 },
		]);
		const setters = await host.get(Setter, {}, context);
		await setters.set(5, context);
		expect(value.value).toEqual(["@app/three:=three", "@app/two:app.setter=adapted 5"]);
		// Each value adapted once, though the table was built again; no refusal reported twice.
		expect(adapted).toEqual(["first", "5"]);
		expect(kinds(errors)).toEqual(["contribution_refused", "contribution_refused"]);
		await host.close(context);
	});

	it("takes a contribution declared before its provider's setup into the first composition", async () => {
		let composed: readonly string[] | undefined;
		const { host } = await loadedPlugins({
			"@app/a": (_, self) => self.contribute(Names, "first"),
			"@app/provider": (host) =>
				host.serve(Names, {
					compose: (table) => {
						composed = listed(table);
						return composed;
					},
				}),
		});
		expect(composed).toEqual(["@app/a:=first"]);
		await host.close(context);
	});
});

describe("compose", () => {
	it("composes every served registry once at the end of load's setups, an empty table too, before any object activates", async () => {
		const { telemetry, counts } = await metered();
		const Other = defineRegistry<string, number>("app.other", { version: 1 });
		const Reader = local("app.reader", { version: 1, params: {}, members: { seen: int() } });
		let seen: readonly string[] | undefined;
		const { host } = await loadedPlugins(
			{
				"@app/provider": (host, self) => {
					host.serve(Names, { compose: listed });
					host.serve(Other, { compose: (table) => table.length });
					self.contribute(Names, "a");
					host.serve(Reader, (_, self) => {
						const names = self.registry(Names);
						self.open(
							async () => {
								seen = names.value;
							},
							() => {},
						);
						return { seen: self.derive([self.registry(Other)], ([n]) => n) };
					});
				},
			},
			{ telemetry },
		);
		expect(seen).toEqual(["@app/provider:=a"]);
		expect((await host.get(Reader, {}, context)).seen.value).toBe(0);
		expect(counts()["chord.registry.composes"]).toBe(2);
		await host.close(context);
	});

	it("is lazy: a change marks the table, a read composes it once; no compose for an unchanged table", async () => {
		const { telemetry, counts } = await metered();
		const Flags = defineRegistry<boolean, number>("app.flags", { version: 1 });
		const Doc = defineDocument("app.flag", { schema: obj({ n: int() }), version: 1, initial: () => ({ n: 1 }) });
		const Flagger = local("app.flagger", { version: 1, params: {}, members: { set: method(int()) } });
		const { host } = await loadedPlugins(
			{
				"@app/flags": (host) => {
					host.serve(Flags, { compose: (table) => table.filter(({ value }) => value).length });
					host.serve(Flagger, (_, self) => {
						const doc = self.document(Doc);
						self.contribute(
							Flags,
							self.derive([doc], ([d]) => d.n > 0),
						);
						return {
							set: async (n: number, ctx) => {
								await doc.change((d) => {
									d.n = n;
								}, ctx);
								return null;
							},
						};
					});
				},
			},
			{ telemetry },
		);
		const flags = await host.registry(Flags, context);
		const flagger = await host.get(Flagger, {}, context);
		expect(flags.value).toBe(1);
		const base = counts()["chord.registry.composes"]!;
		expect(flags.value).toBe(1);
		expect(counts()["chord.registry.composes"]).toBe(base);
		// The derive changes, its value does not: the table stays, nothing composes.
		await flagger.set(2, context);
		await flagger.set(3, context);
		expect(flags.value).toBe(1);
		expect(counts()["chord.registry.composes"]).toBe(base);
		// Nobody reads it: nothing composes until a read.
		await flagger.set(-1, context);
		await flagger.set(-2, context);
		expect(counts()["chord.registry.composes"]).toBe(base);
		expect(flags.value).toBe(0);
		expect(counts()["chord.registry.composes"]).toBe(base + 1);
		await host.close(context);
	});

	it("composes a watched registry in the batch of the commit that changed a contribution, once per batch", async () => {
		const { telemetry, counts } = await metered();
		const Doc = defineDocument("app.names", {
			schema: obj({ a: int(), b: int() }),
			version: 1,
			initial: () => ({ a: 0, b: 0 }),
		});
		const Two = local("app.two", { version: 1, params: {}, members: { both: method(int()), sum: int() } });
		const Sum = defineRegistry<{ readonly a: number; readonly b: number }, number>("app.sum", { version: 1 });
		const { host } = await loadedPlugins(
			{
				"@app/sum": (host) => {
					host.serve(Sum, { compose: (table) => table.reduce((n, { value }) => n + value.a + value.b, 0) });
					host.serve(Two, (_, self) => {
						const doc = self.document(Doc);
						self.contribute(Sum, doc);
						return {
							sum: self.derive([self.registry(Sum)], ([n]) => n),
							both: async (n: number, ctx) => {
								await self.tx(async (tx) => {
									const d = await tx.draft(doc);
									d.a = n;
									d.b = n;
								}, ctx);
								return null;
							},
						};
					});
				},
			},
			{ telemetry },
		);
		const two = await host.get(Two, {}, context);
		const sums: number[] = [];
		const watch = await two.sum.watch(context);
		watch.start(async (call) => {
			if (call.kind === "value") sums.push(call.value);
		});
		const base = counts()["chord.registry.composes"]!;
		await two.both(2, context);
		await delivered();
		// One commit, both fields: one compose in its batch, one frame of the derive over it.
		expect(sums).toEqual([4]);
		expect(counts()["chord.registry.composes"]).toBe(base + 1);
		await host.close(context);
	});

	it("reports a conflict once per episode", async () => {
		const Routes = defineRegistry<Readonly<Record<string, string>>, ReadonlyMap<string, TableItem<string>>>(
			"app.routes",
			{ version: 1 },
		);
		const { host, errors } = await loadedPlugins({
			"@app/a": (_, self) => self.contribute(Routes, { "/x": "a" }),
			"@app/b": setter(Routes, { "/x": "b" } as Readonly<Record<string, string>>, (n) => ({
				"/x": "b",
				[`/${n}`]: "b",
			})),
			"@app/http": (host) =>
				host.serve(Routes, { compose: (table, { report }) => keyedEntries(table, (c) => c, report) }),
		});
		const routes = await host.registry(Routes, context);
		expect(routes.value.get("/x")).toEqual({ value: "a", plugin: "@app/a" });
		const setters = await host.get(Setter, {}, context);
		await setters.set(1, context);
		void routes.value;
		await setters.set(2, context);
		void routes.value;
		expect(errors).toEqual([
			{
				kind: "registry_conflict",
				registry: "app.routes",
				message: '"/x" is contributed twice',
				plugins: ["@app/a", "@app/b"],
			},
		]);
		await host.close(context);
	});

	it("a throwing compose: reported once, a failed call, `.value` keeps the last good composition; the next good one heals", async () => {
		const Count = defineRegistry<number, number>("app.count", { version: 1 });
		const { host, errors } = await loadedPlugins({
			"@app/count": (host) => {
				host.serve(Count, {
					compose: (table) => {
						const sum = table.reduce((n, { value }) => n + value, 0);
						if (sum < 0) throw new Error(`negative: ${sum}`);
						return sum;
					},
				});
				setter(Count, 1, (n) => n)(host);
			},
		});
		const count = await host.registry(Count, context);
		const calls: NativeWatchCall<number>[] = [];
		const watch = await count.watch(context);
		watch.start(async (call) => void calls.push(call));
		const setters = await host.get(Setter, {}, context);
		await setters.set(-1, context);
		await setters.set(-2, context);
		await delivered();
		expect(count.value).toBe(1);
		expect(errors).toEqual([{ kind: "registry_failed", registry: "app.count", error: new Error("negative: -1") }]);
		await setters.set(1, context);
		await delivered();
		// The heal is a value call, also when its value is the last good one.
		expect(calls).toEqual([
			{ kind: "failed", error: new Error("negative: -1") },
			{ kind: "value", value: 1 },
		]);
		await setters.set(3, context);
		await delivered();
		expect(calls.at(-1)).toEqual({ kind: "value", value: 3 });
		await host.close(context);
	});

	it("before any good composition, `.value` throws the error and `host.registry` rejects with it at its readyTimeout", async () => {
		const Broken = defineRegistry<number, number>("app.broken", { version: 1 });
		const { host, errors } = await loadedPlugins({
			"@app/broken": (host) =>
				host.serve(Broken, {
					compose: () => {
						throw new Error("bug");
					},
				}),
		});
		await expect(host.registry(Broken, context, { readyTimeout: 5 })).rejects.toThrow("bug");
		expect(kinds(errors)).toEqual(["registry_failed"]);
		await host.close(context);
	});
});

describe("contributions", () => {
	it("a watchable contribution that fails is left out and reported once, and is back once it heals", async () => {
		const Doc = defineDocument("app.n", { schema: obj({ n: int() }), version: 1, initial: () => ({ n: 1 }) });
		const Failing = local("app.failing", { version: 1, params: {}, members: { set: method(int()) } });
		const { host, errors } = await loadedPlugins({
			"@app/names": (host, self) => {
				host.serve(Names, { compose: listed });
				self.contribute(Names, "facet");
				host.serve(Failing, (_, self) => {
					const doc = self.document(Doc);
					self.contribute(
						Names,
						self.derive([doc], ([d]) => {
							if (d.n < 0) throw new Error("negative");
							return `n${d.n}`;
						}),
					);
					return {
						set: async (n: number, ctx) => {
							await doc.change((d) => {
								d.n = n;
							}, ctx);
							return null;
						},
					};
				});
			},
		});
		const names = await host.registry(Names, context);
		const failing = await host.get(Failing, {}, context);
		expect(names.value).toEqual(["@app/names:=facet", "@app/names:app.failing=n1"]);
		await failing.set(-1, context);
		expect(names.value).toEqual(["@app/names:=facet"]);
		await failing.set(-2, context);
		expect(names.value).toEqual(["@app/names:=facet"]);
		await failing.set(2, context);
		expect(names.value).toEqual(["@app/names:=facet", "@app/names:app.failing=n2"]);
		expect(errors.filter(({ kind }) => kind === "contribution_failed")).toEqual([
			{
				kind: "contribution_failed",
				registry: "app.names",
				plugin: "@app/names",
				type: "app.failing",
				error: new Error("negative"),
			},
		]);
		await host.close(context);
	});

	it("a contribution adapter that throws leaves that contribution out (`contribution_failed`)", async () => {
		const V2 = defineRegistry<string, readonly string[]>("app.adapted", { version: 2 });
		const V1 = defineRegistry<string, unknown>("app.adapted", { version: 1 });
		const { host, errors } = await loadedPlugins({
			"@app/provider": (host, self) => {
				host.serve(V2, {
					compose: listed,
					accepts: {
						1: {
							contribution: () => {
								throw new Error("cannot adapt");
							},
						},
					},
				});
				self.contribute(V2, "current");
			},
			"@app/old": (_, self) => self.contribute(V1, "old"),
		});
		expect((await host.registry(V2, context)).value).toEqual(["@app/provider:=current"]);
		expect(errors).toEqual([
			{ kind: "contribution_failed", registry: "app.adapted", plugin: "@app/old", error: new Error("cannot adapt") },
		]);
		await host.close(context);
	});

	it("catches a ring of registries at its first composition: the contributors go live, the rest works (audit A2)", async () => {
		const A = defineRegistry<unknown, number>("app.ring-a", { version: 1 });
		const B = defineRegistry<unknown, number>("app.ring-b", { version: 1 });
		const ToA = local("app.to-a", { version: 1, params: {}, members: {} });
		const ToB = local("app.to-b", { version: 1, params: {}, members: {} });
		const { host, errors } = await loadedPlugins({
			"@app/ring": (h, self) => {
				h.serve(A, { compose: (table) => table.length });
				h.serve(B, { compose: (table) => table.length });
				h.serve(ToA, (_, self) => {
					self.contribute(A, self.registry(B));
					return {};
				});
				h.serve(ToB, (_, self) => {
					self.contribute(B, self.registry(A));
					return {};
				});
				self.contribute(A, "plain");
				self.contribute(B, "plain");
			},
		});
		const live = [await host.get(ToA, {}, context), await host.get(ToB, {}, context)];
		expect(live.map((reference) => reference.state.value)).toEqual([{ kind: "live" }, { kind: "live" }]);
		// A composes first: B composes for it and its contribution of A, read while A composes, is left out. A has its
		// plain entry and B's value, B its plain entry.
		expect([(await host.registry(A, context)).value, (await host.registry(B, context)).value]).toEqual([2, 1]);
		expect(errors).toEqual([
			{
				kind: "contribution_failed",
				registry: "app.ring-b",
				plugin: "@app/ring",
				type: "app.to-b",
				error: expect.objectContaining({ code: "invalid", reason: "cycle" }),
			},
		]);
		await host.close(context);
	});

	it("keeps a ring's later recompositions bounded: a change composes each registry once, then nothing (audit A2)", async () => {
		const A = defineRegistry<unknown, number>("app.later-a", { version: 1 });
		const B = defineRegistry<unknown, number>("app.later-b", { version: 1 });
		const Ring = local("app.later-ring", { version: 1, params: {}, members: {} });
		const Back = local("app.later-back", { version: 1, params: {}, members: {} });
		const Extra = local("app.later-extra", { version: 1, params: {}, members: {} });
		let composes = 0;
		let extra: Writable<number> | undefined;
		const sum = (table: RegistryTable<unknown>): number => {
			composes++;
			return table.reduce((total, { value }) => total + (typeof value === "number" ? value : 0), 0);
		};
		const { host, errors } = await loadedPlugins({
			"@app/later": (h) => {
				h.serve(A, { compose: sum });
				h.serve(B, { compose: sum });
				h.serve(Ring, (_, self) => {
					self.contribute(A, self.registry(B));
					return {};
				});
				h.serve(Back, (_, self) => {
					self.contribute(B, self.registry(A));
					return {};
				});
				h.serve(Extra, (_, self) => {
					extra = self.writable(1);
					self.contribute(B, extra);
					return {};
				});
			},
		});
		await host.get(Ring, {}, context);
		await host.get(Back, {}, context);
		await host.get(Extra, {}, context);
		const a = await host.registry(A, context);
		const b = await host.registry(B, context);
		const watches = [await a.watch(context), await b.watch(context)];
		await flushed();
		const before = composes;
		extra!.set(5);
		await flushed();
		// B changed and composes first now: it reads A, whose contribution of B, read while B composes, is cut instead.
		expect(composes - before).toBe(2);
		expect([a.value, b.value]).toEqual([0, 5]);
		expect(errors.map((error) => (error.kind === "contribution_failed" ? error.registry : error.kind))).toEqual([
			"app.later-b",
			"app.later-a",
		]);
		// Nothing composes on by itself.
		await flushed();
		expect(composes - before).toBe(2);
		for (const watch of watches) await watch.stop();
		await host.close(context);
	});

	it("catches a ring through a derive, and one declared within one factory, the same way (audit A2)", async () => {
		const A = defineRegistry<unknown, number>("app.both-a", { version: 1 });
		const B = defineRegistry<unknown, number>("app.both-b", { version: 1 });
		const Both = local("app.both", { version: 1, params: {}, members: {} });
		const { host, errors } = await loadedPlugins({
			"@app/both": (h) => {
				h.serve(A, { compose: (table) => table.length });
				h.serve(B, { compose: (table) => table.length });
				h.serve(Both, (_, self) => {
					self.contribute(A, self.registry(B));
					self.contribute(
						B,
						self.derive([self.registry(A)], ([n]) => n as number),
					);
					return {};
				});
			},
		});
		expect((await host.get(Both, {}, context)).state.value).toEqual({ kind: "live" });
		await host.registry(A, context);
		await host.registry(B, context);
		const cut = errors.filter((error) => error.kind === "contribution_failed");
		expect(cut.length).toBeGreaterThan(0);
		for (const error of cut) expect(error).toMatchObject({ error: { code: "invalid", reason: "cycle" } });
		expect(failures(errors)).toEqual([]);
		await host.close(context);
	});

	it("follows only Chord watchables: anything else is a plain value, whatever methods it has (Sol)", async () => {
		const Natives = defineRegistry<{ watch(): string; readonly value: string }, readonly string[]>("app.natives", {
			version: 1,
		});
		const native = { value: "a handle", watch: () => "a native operation" };
		const { host } = await loadedPlugins({
			"@app/x": (h, self) => {
				h.serve(Natives, { compose: (table) => table.map(({ value }) => value.watch()) });
				self.contribute(Natives, native);
			},
		});
		expect((await host.registry(Natives, context)).value).toEqual(["a native operation"]);
		await host.close(context);
	});

	it("keeps an `undefined` contribution in the table (Sol, Astra)", async () => {
		const Nothing = defineRegistry<undefined, number>("app.undefined", { version: 1 });
		const { host } = await loadedPlugins({
			"@app/a": (h, self) => {
				h.serve(Nothing, { compose: (table) => table.length });
				self.contribute(Nothing, undefined);
			},
		});
		expect((await host.registry(Nothing, context)).value).toBe(1);
		await host.close(context);
	});

	it("leaves out a registry's value contributed to another while that registry's compose throws (Sol, Astra)", async () => {
		const Source = defineRegistry<number, number>("app.source", { version: 1 });
		const Target = defineRegistry<number, readonly number[]>("app.target", { version: 1 });
		const Bridge = local("app.bridge", { version: 1, params: {}, members: {} });
		const { host, errors } = await loadedPlugins({
			"@app/a": (h) => {
				h.serve(Source, {
					compose: (table) => {
						const n = table.reduce((sum, { value }) => sum + value, 0);
						if (n < 0) throw new Error("negative");
						return n;
					},
				});
				h.serve(Target, { compose: (table) => table.map(({ value }) => value) });
				setter(Source, 1, (n) => n)(h);
				h.serve(Bridge, (_, self) => {
					self.contribute(Target, self.registry(Source));
					return {};
				});
			},
		});
		const target = await host.registry(Target, context);
		expect(target.value).toEqual([1]);
		const setters = await host.get(Setter, {}, context);
		await setters.set(-1, context);
		// The source's readers keep its last good value; as a contribution it is failed: left out, reported.
		expect((await host.registry(Source, context)).value).toBe(1);
		expect(target.value).toEqual([]);
		expect(errors.find((error) => error.kind === "contribution_failed")).toMatchObject({
			registry: "app.target",
			plugin: "@app/a",
			type: "app.bridge",
			error: new Error("negative"),
		});
		await setters.set(3, context);
		expect(target.value).toEqual([3]);
		await host.close(context);
	});

	it("a followed contribution whose runtime ended its observer stays with its last value (R4: the source keeps it)", async () => {
		let end: (() => void) | undefined;
		const Follower = local("app.follower", { version: 1, params: {}, members: {} });
		const { host, errors } = await loadedPlugins({
			"@app/a": (h) => {
				h.serve(Names, { compose: listed });
				h.serve(Follower, (_, self) => {
					self.contribute(
						Names,
						self.follow(async (observer) => {
							end = () => observer.end({ kind: "ended" });
							return { value: "followed", detach: () => {} };
						}),
					);
					return {};
				});
			},
		});
		const names = await host.registry(Names, context);
		expect(names.value).toEqual(["@app/a:app.follower=followed"]);
		end!();
		await flushed();
		expect(names.value).toEqual(["@app/a:app.follower=followed"]);
		expect(errors.filter(({ kind }) => kind === "contribution_failed")).toEqual([]);
		await host.close(context);
	});

	it("an object's contribution is in the table from live until it fails, again once retried, until it ends", async () => {
		const { host, fail, retry } = await storeRestartable(
			objects,
			(attempt, self) => self.contribute(Names, `attempt ${attempt}`),
			{ serve: (host) => host.serve(Names, { compose: listed }) },
		);
		const names = await host.registry(Names, context);
		expect(names.value).toEqual(["@test/app:app.store=attempt 1"]);
		fail();
		expect(names.value).toEqual([]);
		await retry();
		expect(names.value).toEqual(["@test/app:app.store=attempt 2"]);
		await host.close(context);
		// Closed: nothing composes any more. The object ended before the registries closed, so its entry and the
		// composition built from it are gone: a value a reader keeps says the host closed.
		expect(() => names.value).toThrow("registry app.names: closed");
	});
});

describe("the last good composition (decision 5)", () => {
	it("is dropped when a contribution it was built from leaves: `.value` throws until `compose` succeeds", async () => {
		const Count = defineRegistry<number, number>("app.count", { version: 1 });
		const compose = (table: RegistryTable<number>): number => {
			if (table.length === 0) throw new Error("no contributor");
			return table[0]!.value;
		};
		const { host, fail, retry } = await storeRestartable(
			objects,
			(attempt, self) => self.contribute(Count, attempt),
			{
				serve: (host) => host.serve(Count, { compose }),
			},
		);
		const count = await host.registry(Count, context);
		expect(count.value).toBe(1);
		// Its contributor failed: the last good value was built from its contribution (a native may have closed with it).
		fail();
		expect(() => count.value).toThrow("no contributor");
		await retry();
		expect(count.value).toBe(2);
		await host.close(context);
	});
});

describe("the table's memory", () => {
	it("keeps nothing of a closed host: records, tables and followed contributions go with it", async () => {
		const Doc = defineDocument("app.kept", {
			schema: obj({ on: bool() }),
			version: 1,
			initial: () => ({ on: true }),
		});
		const Kept = local("app.kept", { version: 1, params: {}, members: {} });
		const refs = await (async () => {
			const { host } = await loadedPlugins({
				"@app/kept": (host) => {
					host.serve(Names, { compose: listed });
					host.serve(Kept, (_, self) => {
						self.contribute(
							Names,
							self.derive([self.document(Doc)], ([d]) => `${d.on}`),
						);
						return {};
					});
				},
			});
			const names = new WeakRef(await host.registry(Names, context));
			await host.close(context);
			return [names, new WeakRef(host)];
		})();
		await expectCollected(...refs);
	});
});

describe("a reload's new contribution adapter (fix round 1)", () => {
	it("remaps an unchanged contributor with the new provider's adapter", async () => {
		const R = defineRegistry<number, number>("astra.contrib", { version: 2 });
		const Old = defineRegistry<number, number>("astra.contrib", { version: 1 });
		const contribution = defineFacet((_, self) => self.contribute(Old, 7));
		const provider = (factor: number) =>
			defineFacet((h) =>
				h.serve(R, {
					compose: (entries) => entries.reduce((n, e) => n + e.value, 0),
					accepts: { 1: { contribution: (n) => n * factor, value: (n) => n } },
				}),
			);
		const host = createHost({ onError: () => {} });
		await host.load(
			[
				{ name: "@astra/provider", facet: provider(2) },
				{ name: "@astra/contribution", facet: contribution },
			],
			context,
		);
		const value = await host.registry(R, context);
		expect(value.value).toBe(14);
		await host.reload(
			[
				{ name: "@astra/provider", facet: provider(3) },
				{ name: "@astra/contribution", facet: contribution },
			],
			context,
		);
		const actual = value.value;
		await host.close(context);
		expect(actual).toBe(21);
	});
});

/** A registry its plugin serves: never listed as undeclared. */
const Served = defineRegistry<string, readonly string[]>("app.served", { version: 1 });

describe("registries without a provider (slice 12 §6, testPlugin)", () => {
	it("lists a registry with contributions and no provider, with the newest version contributed", async () => {
		const Older = defineRegistry<string, readonly string[]>("app.names", { version: 1 });
		const Newer = defineRegistry<string, readonly string[]>("app.names", { version: 3 });
		const host = createHost({ onError: () => {} });
		await host.load(
			[
				{ name: "a", facet: defineFacet((_host, self) => self.contribute(Older, "a")) },
				{ name: "b", facet: defineFacet((_host, self) => self.contribute(Newer, "b")) },
				{ name: "c", facet: defineFacet((h) => h.serve(Served, { compose: () => [] })) },
			],
			context,
		);
		expect((host as unknown as ChordHost).undeclaredRegistries()).toEqual([{ name: "app.names", version: 3 }]);
		await host.close(context);
	});
});

describe('registry_undeclared (decision "Mistakes that wait are reported at once" (b))', () => {
	const undeclared = (errors: readonly HostError[]) => errors.filter(({ kind }) => kind === "registry_undeclared");
	const contributing = (plugin: string) => ({
		name: plugin,
		facet: defineFacet((_host, self) => self.contribute(Names, plugin)),
	});
	const serving = { name: "serving", facet: defineFacet((h) => h.serve(Names, { compose: listed })) };

	it("reports at load's publication a registry with contributions and no provider, naming its contributors", async () => {
		const errors: HostError[] = [];
		const host = createHost({ onError: (error) => errors.push(error) });
		const loading = host.load([contributing("b"), contributing("a")], context);
		// At once: before the start barrier, before any reader waits.
		expect(undeclared(errors)).toEqual([{ kind: "registry_undeclared", registry: "app.names", plugins: ["a", "b"] }]);
		await loading;
		await host.close(context);
	});

	it("reports again at a reload only when the contributors change; a provider ends the episode", async () => {
		const errors: HostError[] = [];
		const host = createHost({ onError: (error) => errors.push(error) });
		const a = contributing("a");
		await host.load([a], context);
		// Unchanged contributors: no repeat per reload.
		await host.reload([a, { name: "other", facet: defineFacet(() => {}) }], context);
		expect(undeclared(errors)).toHaveLength(1);
		const b = contributing("b");
		await host.reload([a, b], context);
		expect(undeclared(errors)[1]).toEqual({
			kind: "registry_undeclared",
			registry: "app.names",
			plugins: ["a", "b"],
		});
		// Served: nothing reported; removed again: a new episode, reported again.
		await host.reload([a, b, serving], context);
		expect(undeclared(errors)).toHaveLength(2);
		await host.reload([a, b], context);
		expect(undeclared(errors)[2]).toEqual({
			kind: "registry_undeclared",
			registry: "app.names",
			plugins: ["a", "b"],
		});
		await host.close(context);
	});

	it("reports a host-lifetime object's contribution entering a registry nobody serves, once across its restarts", async () => {
		const { host, errors } = await loadedPlugins({ "@app/setter": setter(Names, "x", String) });
		expect(undeclared(errors)).toEqual([
			{ kind: "registry_undeclared", registry: "app.names", plugins: ["@app/setter"] },
		]);
		await host.reload([{ name: "@app/setter", facet: defineFacet(setter(Names, "y", String)) }], context);
		await flushed();
		expect(undeclared(errors)).toHaveLength(1);
		await host.close(context);
	});

	it("reports nothing for a served registry or one without contributions", async () => {
		const errors: HostError[] = [];
		const host = createHost({ onError: (error) => errors.push(error) });
		await host.load([contributing("a"), serving], context);
		await host.reload([serving], context);
		expect(undeclared(errors)).toEqual([]);
		await host.close(context);
	});
});

/** A registry whose value is its contributions summed with its provider's bonus (ERNDL-1191, round 4 probes). */
const Sum = defineRegistry<number, number>("app.sum", { version: 1 });
const SumReader = local("app.reader", { version: 1, params: {}, members: { doubled: int() } });

const provider = (bonus: number) => ({
	name: "@test/provider",
	facet: defineFacet((h) =>
		h.serve(Sum, { compose: (table) => table.reduce((sum, entry) => sum + entry.value, bonus) }),
	),
});
/** One giver type per value (each plugin serves its own): a host-lifetime object contributing `value`. */
const GIVERS = {
	1: local("app.giver1", { version: 1, params: {}, members: {} }),
	5: local("app.giver5", { version: 1, params: {}, members: {} }),
} as const;
const giver = (value: 1 | 5) => ({
	name: `@test/giver${value}`,
	facet: defineFacet((h) =>
		h.serve(GIVERS[value], (_, self) => {
			self.contribute(Sum, constant(value));
			return {};
		}),
	),
});

/** A derive of the reader nobody holds or watches: read lazily. */
let lazy: { value: number } | undefined;

const reader = {
	name: "@test/reader",
	facet: defineFacet((h) =>
		h.serve(SumReader, (_, self) => {
			const sum = self.registry(Sum);
			lazy = self.derive([sum], ([value]) => value * 3) as { value: number };
			return { doubled: self.derive([sum], ([value]) => value * 2) };
		}),
	),
};

/** What reading the derive gives: its value, or its failure's message. */
const read = (ref: { doubled: { value: number } }): number | string => {
	try {
		return ref.doubled.value;
	} catch (error) {
		return (error as Error).message;
	}
};

// Fable and Opus, round 4 of ERNDL-1191: a provider coming, going or changing its version marks every reader.
describe("a provider served again", () => {
	it("a derive over it computes again when a provider serves it again", async () => {
		const host = createHost({ onError() {} });
		try {
			// No contributions: the provider's coming and going is the only change of the registry.
			await host.load([provider(1), reader], context);
			const ref = await host.get(SumReader, {}, context);
			const calls = changesOf(await ref.doubled.watch(context));
			await host.reload([reader], context);
			await delivered();
			await host.reload([provider(100), reader], context);
			await delivered();
			// Watched, never read by the test: only a mark from the registry makes it compute again.
			expect(calls.map((call) => (call.kind === "value" ? call.value : "failed"))).toEqual(["failed", 200]);
		} finally {
			await host.close(context);
		}
	});

	it("hides no change made while none served it: contributions that came and went are composed", async () => {
		const host = createHost({ onError() {} });
		try {
			await host.load([provider(0), giver(1), reader], context);
			const ref = await host.get(SumReader, {}, context);
			const registry = await host.registry(Sum, context);
			await host.reload([giver(1), reader], context);
			await delivered();
			// Read while none serves it, then the table changes twice, read in between.
			expect(() => registry.value).toThrow("no plugin serves");
			await host.reload([giver(1), giver(5), reader], context);
			await delivered();
			expect(() => registry.value).toThrow("no plugin serves");
			await host.reload([giver(5), reader], context);
			await delivered();
			await host.reload([provider(10), giver(5), reader], context);
			await delivered();
			expect([registry.value, read(ref)]).toEqual([15, 30]);
			// And a change after it is served again still reaches the readers.
			await host.reload([provider(10), giver(5), giver(1), reader], context);
			await delivered();
			expect([registry.value, read(ref)]).toEqual([16, 32]);
		} finally {
			await host.close(context);
		}
	});

	it("a derive nobody holds computes again too", async () => {
		const host = createHost({ onError() {} });
		try {
			await host.load([provider(0), giver(1), reader], context);
			await host.get(SumReader, {}, context);
			expect(lazy!.value).toBe(3);
			await host.reload([giver(1), reader], context);
			await delivered();
			expect(() => lazy!.value).toThrow("no plugin serves");
			await host.reload([provider(100), giver(1), reader], context);
			await delivered();
			expect(lazy!.value).toBe(303);
		} finally {
			await host.close(context);
		}
	});

	it("a provider leaving and served again marks the value's dependents each time, read meanwhile or not", async () => {
		const host = createHost({ onError() {} });
		try {
			// No contributions: the provider's coming and going is the only change of the registry.
			await host.load([provider(7), reader], context);
			const source = (host as unknown as ChordHost).registryRecord(Sum.name).value(Sum.version);
			let marks = 0;
			const dependent = { invalidate: () => void marks++, sourceRetired() {} };
			source.dependents.add(dependent);
			expect(source.value).toBe(7);
			await host.reload([reader], context);
			expect(marks).toBe(1);
			// The dependent reads it while none serves it.
			expect(() => source.value).toThrow("no plugin serves");
			await host.reload([provider(100), reader], context);
			expect([marks, source.value]).toEqual([2, 100]);
			source.dependents.delete(dependent);
		} finally {
			await host.close(context);
		}
	});
	// Opus, round 4 of ERNDL-1191: a change of a contribution while no provider served it, read in between or not.
	it.each([false, true])(
		"a derive shows a change made while no provider served it (read meanwhile: %s)",
		async (readMeanwhile) => {
			const host = createHost({ onError() {} });
			try {
				let setValue = (_n: number) => {};
				const changing = defineFacet((h) =>
					h.serve(GIVERS[1], (_, self) => {
						const value = self.writable(1);
						self.contribute(Sum, value);
						setValue = (n) => value.set(n);
						return {};
					}),
				);
				const giving = { name: "@test/giver1", facet: changing };
				await host.load([provider(0), giving, reader], context);
				const ref = await host.get(SumReader, {}, context);
				await host.reload([giving, reader], context);
				await delivered();
				if (readMeanwhile) expect(() => ref.doubled.value).toThrow("no plugin serves");
				setValue(2);
				await delivered();
				await host.reload([provider(0), giving, reader], context);
				await delivered();
				expect(ref.doubled.value).toBe(4);
			} finally {
				await host.close(context);
			}
		},
	);

	// Astra, round 4 of ERNDL-1191: a reader's version not served, its table changed meanwhile, then served again.
	it("a reader of a version that comes back is marked, its table changed while it was not served", async () => {
		const host = createHost({ onError() {} });
		try {
			const Sum2 = defineRegistry<number, string>(Sum.name, { version: 2 });
			const v2 = { name: "@test/provider", facet: defineFacet((h) => h.serve(Sum2, { compose: () => "v2" })) };
			await host.load([provider(0), giver(1), reader], context);
			const ref = await host.get(SumReader, {}, context);
			const calls = changesOf(await ref.doubled.watch(context));
			await host.reload([v2, giver(1), reader], context);
			await delivered();
			await host.reload([v2, giver(1), giver(5), reader], context);
			await delivered();
			await host.reload([provider(0), giver(1), giver(5), reader], context);
			await delivered();
			expect([read(ref), calls.at(-1)?.kind === "value" ? calls.at(-1) : undefined]).toMatchObject([
				12,
				{ value: 12 },
			]);
		} finally {
			await host.close(context);
		}
	});
});

// Astra, round 5 of ERNDL-1191: a version switch whose first compose threw handed out the old version's value.
describe("a provider of another version", () => {
	it("a version-2 reader cannot be handed a last good v1 composition that has the wrong shape", async () => {
		const v1 = defineRegistry<number, number>("app.switch", { version: 1 });
		const v2 = defineRegistry<number, string>("app.switch", { version: 2 });
		const host = createHost({ onError() {} }),
			name = "@test/provider";
		const first = { name, facet: defineFacet((h) => h.serve(v1, { compose: () => 42 })) };
		const failed = {
			name,
			facet: defineFacet((h) =>
				h.serve(v2, {
					compose: () => {
						throw new Error("no version-2 value yet");
					},
				}),
			),
		};
		const healthy = { name, facet: defineFacet((h) => h.serve(v2, { compose: () => "ready" })) };
		try {
			await host.load([first], context);
			expect((await host.registry(v1, context)).value).toBe(42);
			await host.reload([failed], context);
			// First compose for the new version failed; no fallback value was produced at that version.
			await expect(
				host.registry(v2, context, { readyTimeout: 10 }).then((registry) => registry.value),
			).rejects.toThrow("no version-2 value yet");
			await host.reload([healthy], context);
			expect((await host.registry(v2, context)).value).toBe("ready");
		} finally {
			await host.close(context);
		}
	});
});

// Astra, round 6 of ERNDL-1191; changed by the hot-swap fix: a newly installed provider retires the old one's
// composition at any version, so its first failure has no fallback to retired code.
describe("a provider of the same version", () => {
	it("keeps no composition of the code it replaced: a first failing compose of the new code fails its readers", async () => {
		const R = defineRegistry<number, () => string>("app.keep", { version: 1 }),
			name = "@test/keep";
		const host = createHost({ onError() {} });
		try {
			const ref = await (async () => {
				const token = { text: "first" };
				const facet = defineFacet((h) => h.serve(R, { compose: () => () => token.text }));
				await host.load([{ name, facet }], context);
				return new WeakRef(token);
			})();
			const current = await host.registry(R, context);
			expect(current.value()).toBe("first");
			await host.reload(
				[
					{
						name,
						facet: defineFacet((h) =>
							h.serve(R, {
								compose: () => {
									throw new Error("failed on same version");
								},
							}),
						),
					},
				],
				context,
			);
			expect(() => current.value).toThrow("failed on same version");
			expect(host.usableRegistry(R)).toBeUndefined();
			await expectCollected(ref);
		} finally {
			await host.close(context);
		}
	});
});

/** A registry of functions: its composition calls each entry, so a composition keeps its contributors' code. */
const Fns = defineRegistry<() => number, readonly (() => number)[]>("app.fns", { version: 1 });

/** Serves `Fns`; its compose throws once an entry gives a negative number. */
const fnsProvider = {
	name: "@test/fns",
	facet: defineFacet((h) =>
		h.serve(Fns, {
			compose: (table) => {
				const fns = table.map(({ value }) => value);
				if (fns.some((fn) => fn() < 0)) throw new Error("negative");
				return fns;
			},
		}),
	),
};

/**
 * One generation of plugin `@test/source` contributing a function of a token of its own, and a weak reference to
 * that token: it is collected once nothing keeps the generation's code. Made apart, so the caller keeps no facet.
 */
function generation(n: number) {
	const token = { n };
	const facet = defineFacet((_h, self) => self.contribute(Fns, () => token.n));
	return { ref: new WeakRef(token), plugin: { name: "@test/source", facet } };
}

/** Loads `plugins` and generation 0 of `@test/source` on `host`, returning only the weak reference to its token. */
async function loadedGeneration(
	host: ReturnType<typeof createHost>,
	plugins: readonly { name: string; facet: ReturnType<typeof defineFacet> }[],
): Promise<WeakRef<object>> {
	const { ref, plugin } = generation(0);
	const report = await host.load([...plugins, plugin], context);
	expect(report.failed).toEqual([]);
	return ref;
}

/** Reloads `plugins` with generation `n` of `@test/source`, keeping nothing of it. */
async function reloadedGeneration(
	host: ReturnType<typeof createHost>,
	plugins: readonly { name: string; facet: ReturnType<typeof defineFacet> }[],
	n: number,
): Promise<void> {
	const report = await host.reload([...plugins, generation(n).plugin], context);
	expect(report.failed).toEqual([]);
}

// Hot swap: what a registry derived from a contribution or its provider goes in the batch where that input leaves, so
// a reloaded plugin's code is collected though nobody reads the registry again (decision "Registries drop what a
// reload retired").
describe("retirement", () => {
	it("drops the table and composition built from a contribution that left, unread", async () => {
		const host = createHost({ onError() {} });
		const ref = await loadedGeneration(host, [fnsProvider]);
		expect((await host.registry(Fns, context)).value.map((fn) => fn())).toEqual([0]);
		await reloadedGeneration(host, [fnsProvider], 1);
		await expectCollected(ref);
		expect((await host.registry(Fns, context)).value.map((fn) => fn())).toEqual([1]);
		await host.close(context);
	});

	it("has no fallback to a retired composition: the new table's compose throwing fails its readers, its failure kept as text", async () => {
		const errors: HostError[] = [];
		const host = createHost({ onError: (error) => errors.push(error) });
		const ref = await loadedGeneration(host, [fnsProvider]);
		const fns = await host.registry(Fns, context);
		const calls: string[] = [];
		// The watch keeps the value it was given, as its contract says: it is dropped with the watch.
		await (async () => {
			const watch = await fns.watch(context);
			watch.start(async (call) => void calls.push(call.kind));
			await reloadedGeneration(host, [fnsProvider], -1);
			await delivered();
			await watch.stop();
		})();
		expect(() => fns.value).toThrow("negative");
		// The loss reached the watch (design §11).
		expect(calls).toEqual(["failed"]);
		await expectCollected(ref);
		expect(kinds(errors)).toEqual(["registry_failed"]);
		await host.close(context);
	});

	it("keeps the value and a kept last good one when a contribution left out of the table leaves: nothing composes", async () => {
		const { telemetry, counts } = await metered();
		const Newer = defineRegistry<() => number, unknown>(Fns.name, { version: 2 });
		const refused = { name: "@test/newer", facet: defineFacet((_h, self) => self.contribute(Newer, () => 9)) };
		const setting = {
			name: "@test/setter",
			facet: defineFacet(
				setter(
					Fns,
					() => 1,
					(n) => () => n,
				),
			),
		};
		const host = createHost({ onError() {}, telemetry });
		await host.load([fnsProvider, refused, setting], context);
		const fns = await host.registry(Fns, context);
		const good = fns.value;
		await (await host.get(Setter, {}, context)).set(-1, context);
		// `compose` throws now: the last good composition stays.
		expect(fns.value).toBe(good);
		const composes = counts()["chord.registry.composes"]!;
		await host.reload([fnsProvider, setting], context);
		expect(fns.value).toBe(good);
		expect(counts()["chord.registry.composes"]).toBe(composes);
		await host.close(context);
	});

	it("drops what another registry built from a retired composition, transitively, unread (B built from A)", async () => {
		const Sink = defineRegistry<readonly (() => number)[], readonly (() => number)[]>("app.sink", { version: 1 });
		const Bridge = local("app.bridge", { version: 1, params: {}, members: {} });
		for (const broken of [false, true]) {
			const bridge = {
				name: "@test/bridge",
				facet: defineFacet((h) => {
					h.serve(Sink, {
						compose: (table) => {
							const fns = table.flatMap(({ value }) => value);
							if (broken && fns.some((fn) => fn() === 1)) throw new Error("sink broke");
							return fns;
						},
					});
					h.serve(Bridge, (_, self) => {
						self.contribute(Sink, self.registry(Fns));
						return {};
					});
				}),
			};
			const host = createHost({ onError() {} });
			const ref = await loadedGeneration(host, [fnsProvider, bridge]);
			expect((await host.registry(Sink, context)).value.map((fn) => fn())).toEqual([0]);
			await reloadedGeneration(host, [fnsProvider, bridge], 1);
			// Neither registry read since: the sink's table, entry and composition held generation 0's function.
			await expectCollected(ref);
			// The sink composes generation 1; broken, it has no fallback to what it built from generation 0.
			if (broken) expect(host.usableRegistry(Sink)).toBeUndefined();
			else expect(host.usableRegistry(Sink)?.value.map((fn) => fn())).toEqual([1]);
			await host.close(context);
		}
	});

	it("ends its walk in a ring of registries, dropping what the ring built from the retired code", async () => {
		const A = defineRegistry<unknown, readonly unknown[]>(Fns.name, { version: 1 });
		const B = defineRegistry<unknown, readonly unknown[]>("app.ring-back", { version: 1 });
		const ToA = local("app.ring-to-a", { version: 1, params: {}, members: {} });
		const ToB = local("app.ring-to-b", { version: 1, params: {}, members: {} });
		const ring = {
			name: "@test/fns",
			facet: defineFacet((h) => {
				h.serve(A, { compose: (table) => table.map(({ value }) => value) });
				h.serve(B, { compose: (table) => table.map(({ value }) => value) });
				h.serve(ToA, (_, self) => {
					self.contribute(A, self.registry(B));
					return {};
				});
				h.serve(ToB, (_, self) => {
					self.contribute(B, self.registry(A));
					return {};
				});
			}),
		};
		const host = createHost({ onError() {} });
		const ref = await loadedGeneration(host, [ring]);
		// B holds A's composition, which holds generation 0's function.
		expect((await host.registry(B, context)).value).toHaveLength(1);
		await reloadedGeneration(host, [ring], 1);
		await expectCollected(ref);
		expect((await host.registry(A, context)).value).toHaveLength(2);
		await host.close(context);
	});

	it("keeps the old provider and its composition when the new provider's staging fails: it still serves", async () => {
		const host = createHost({ onError() {} });
		const ref = await (async () => {
			const token = { n: 4 };
			const provider = {
				name: "@test/fns",
				facet: defineFacet((h) => h.serve(Fns, { compose: () => [() => token.n] })),
			};
			await host.load([provider], context);
			return new WeakRef(token);
		})();
		const fns = await host.registry(Fns, context);
		const failing = {
			name: "@test/fns",
			facet: defineFacet(() => {
				throw new Error("setup failed");
			}),
		};
		const report = await host.reload([failing], context);
		expect(report.failed.map(({ plugin }) => plugin)).toEqual(["@test/fns"]);
		await settledHeap();
		expect(ref.deref()).toBeDefined();
		expect(fns.value.map((fn) => fn())).toEqual([4]);
		await host.close(context);
	});

	it("drops a contribution's adaptation by the provider it replaced or removed, unread", async () => {
		const Current = defineRegistry<() => number, readonly (() => number)[]>("app.adapting", { version: 2 });
		const Old = defineRegistry<number, unknown>("app.adapting", { version: 1 });
		const old = { name: "@test/old", facet: defineFacet((_h, self) => self.contribute(Old, 5)) };
		for (const next of ["replaced", "removed"] as const) {
			const host = createHost({ onError() {} });
			const ref = await (async () => {
				const token = { factor: 2 };
				const provider = {
					name: "@test/adapting",
					facet: defineFacet((h) =>
						h.serve(Current, {
							compose: (table) => table.map(({ value }) => value),
							accepts: { 1: { contribution: (n: number) => () => n * token.factor } },
						}),
					),
				};
				await host.load([provider, old], context);
				return new WeakRef(token);
			})();
			expect((await host.registry(Current, context)).value.map((fn) => fn())).toEqual([10]);
			const replacement = {
				name: "@test/adapting",
				facet: defineFacet((h) =>
					h.serve(Current, {
						compose: (table) => table.map(({ value }) => value),
						accepts: { 1: { contribution: (n: number) => () => n } },
					}),
				),
			};
			await host.reload(next === "replaced" ? [replacement, old] : [old], context);
			await expectCollected(ref);
			await host.close(context);
		}
	});
});

// Astra, round 1 of the hot-swap slice: what a cached value was derived from is its provenance, not the registry's
// current composition: a contribution left out of the latest table (its adapter throws) still retires the mapping and
// the downstream entries made while it was in, when it leaves.
describe("retirement by what a kept value was derived from", () => {
	const Source = defineRegistry<(() => number) | null, unknown>("app.history", { version: 1 });
	const Current = defineRegistry<(() => number) | null, readonly (() => number)[]>("app.history", { version: 2 });
	const Sink = defineRegistry<readonly (() => number)[], (() => number) | undefined>("app.history-sink", {
		version: 1,
	});
	const Omitter = local("app.omitter", { version: 1, params: {}, members: { omit: method() } });
	const Bridge = local("app.history-bridge", { version: 1, params: {}, members: {} });
	const lanes = [
		"mapped",
		"failed mapping",
		"transitive",
		"watched",
		"watched, read meanwhile",
		"transitive broken",
	] as const;

	it.each(lanes)(
		"%s: the contribution's code is collected once it leaves, though the latest table left it out",
		async (lane) => {
			const transitive = lane.startsWith("transitive");
			const provider = {
				name: "@test/provider",
				facet: defineFacet((h) => {
					h.serve(Current, {
						compose: (table) => table.map(({ value }) => value) as (() => number)[],
						accepts: {
							1: {
								contribution: (fn: (() => number) | null) => {
									if (fn === null) throw new Error("left out");
									return fn;
								},
								value: (fns: readonly (() => number)[]) => {
									if (fns.length === 0 || lane === "failed mapping") throw new Error("mapping failed");
									return fns[0];
								},
							},
						},
					});
					if (!transitive) return;
					h.serve(Sink, {
						compose: ([first]) => {
							if (first === undefined || first.value.length === 0) {
								if (lane === "transitive broken") throw new Error("no entries");
								return undefined;
							}
							return first.value[0];
						},
					});
					h.serve(Bridge, (_, self) => {
						self.contribute(Sink, self.registry(Current));
						return {};
					});
				}),
			};
			const host = createHost({ onError() {} });
			const ref = await (async () => {
				const token = { n: 42 };
				const subject = {
					name: "@test/subject",
					facet: defineFacet((h) =>
						h.serve(Omitter, (_, self) => {
							const fn = self.writable<(() => number) | null>(() => token.n);
							self.contribute(Source, fn);
							return {
								omit: async () => {
									fn.set(null);
									return null;
								},
							};
						}),
					),
				};
				expect((await host.load([provider, subject], context)).failed).toEqual([]);
				return new WeakRef(token);
			})();
			const read = (): number | undefined => {
				const fn = transitive ? host.usableRegistry(Sink)?.value : host.usableRegistry(Source)?.value;
				return typeof fn === "function" ? fn() : undefined;
			};
			expect(read()).toBe(lane === "failed mapping" ? undefined : 42);
			let changes = 0;
			const stop = lane.startsWith("watched")
				? watchStore(host.usableRegistry(Source)).subscribe(() => changes++)
				: () => {};
			// The contribution is left out now: version 2 composes without it, version 1's mapping of it stays its last good
			// value (its contributor is live), the sink is not read again.
			await (await host.get(Omitter, {}, context)).omit(context);
			expect(host.usableRegistry(Current)?.value).toEqual([]);
			await flushed();
			// Read while its contributor is live: version 1 still gives the last good mapping of it.
			if (lane === "watched, read meanwhile") expect(read()).toBe(42);
			expect((await host.reload([provider], context)).failed).toEqual([]);
			await expectCollected(ref);
			expect(read()).toBeUndefined();
			stop();
			await host.close(context);
		},
	);

	// The reverse (Astra, check-overdrop): a fallback that never used the leaving contribution stays.
	it("keeps a last good mapping whose table did not use the contribution that left", async () => {
		const V2 = defineRegistry<string, readonly string[]>("app.overdrop", { version: 2 });
		const V1 = defineRegistry<string, string>("app.overdrop", { version: 1 });
		const base = {
			name: "@test/base",
			facet: defineFacet((h, self) => {
				h.serve(V2, {
					compose: (table) => table.map(({ value }) => value),
					accepts: {
						1: {
							value: (items: readonly string[]) => {
								if (items.length > 1) throw new Error("need just one item");
								return items[0];
							},
						},
					},
				});
				self.contribute(V2, "safe");
			}),
		};
		const extra = (n: number) => ({
			name: "@test/extra",
			facet: defineFacet((_h, self) => self.contribute(V2, `${n}`)),
		});
		const host = createHost({ onError() {} });
		await host.load([base], context);
		const old = await host.registry(V1, context);
		expect(old.value).toBe("safe");
		await host.reload([base, extra(1)], context);
		expect(old.value).toBe("safe");
		await host.reload([base, extra(2)], context);
		expect(host.usableRegistry(V1)?.value).toBe("safe");
		await host.close(context);
	});
});
