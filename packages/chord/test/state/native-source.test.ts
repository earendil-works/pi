import { getEventListeners } from "node:events";
import { describe, expect, expectTypeOf, it } from "vitest";
import { BACKGROUND_CONTEXT as context, withAbortSignal } from "../../src/context/index.ts";
import { int, local, method, str } from "../../src/contracts/index.ts";
import { ChordError } from "../../src/data/index.ts";
import { createHost, defineFacet, type Self } from "../../src/host/index.ts";
import type { ChordHost } from "../../src/host/internal.ts";
import { ChordObject } from "../../src/host/object.ts";
import { defineRegistry } from "../../src/registries/index.ts";
import { constant, type Writable } from "../../src/state/index.ts";
import type { FollowedSource } from "../../src/state/internal.ts";
import type { NativeWatchCall, Watchable, WatchEnd } from "../../src/watch.ts";
import { delivered, expectCollected, failLive, flushed, instancesOf, loaded, rejection } from "../support.ts";

const objects = instancesOf(ChordObject, "attempt");

const Count = defineRegistry<number, number>("app.count", { version: 1 });

const Setter = local("app.setter", { version: 1, params: {}, members: { set: method(int()) } });

/** Serves `Count` (a sum that throws when negative) and `Setter`, which contributes a writable number. */
function serveCount(h: Parameters<Parameters<typeof loaded>[0]>[0]): void {
	h.serve(Count, {
		compose: (table) => {
			const sum = table.reduce((n, { value }) => n + value, 0);
			if (sum < 0) throw new Error(`negative: ${sum}`);
			return sum;
		},
	});
	h.serve(Setter, (_, self) => {
		const value = self.writable(1);
		self.contribute(Count, value);
		return {
			set: async (n: number) => {
				value.set(n);
				return null;
			},
		};
	});
}

describe("native sources as derive sources", () => {
	it("a derive reads JSON and native sources alike, marked when a native one changes", async () => {
		const Mixed = local("app.mixed", { version: 1, params: {}, members: { label: str(), name: method(str()) } });
		const { host } = await loaded((h) => {
			serveCount(h);
			h.serve(Mixed, (_, self) => {
				const name = self.writable("a");
				return {
					label: self.derive([name, self.registry(Count)], ([n, count]) => `${n}:${count}`),
					name: async (text: string) => {
						name.set(text);
						return null;
					},
				};
			});
		});
		const mixed = await host.get(Mixed, {}, context);
		await (await host.get(Setter, {}, context)).set(2, context);
		expect(mixed.label.value).toBe("a:2");
		await mixed.name("b", context);
		expect(mixed.label.value).toBe("b:2");
		await host.close(context);
	});

	it("`ref.state` is a derive source: a state member can show a dependency's reachability", async () => {
		const Flaky = local("app.flaky", { version: 1, params: { id: int() }, members: {} });
		const Watcher = local("app.watcher", { version: 1, params: {}, members: { flaky: str() } });
		let flakySelf: Self | undefined;
		const { host } = await loaded((h) => {
			h.serve(Flaky, (_, self) => {
				flakySelf = self;
				return {};
			});
			h.serve(Watcher, (_, self) => {
				const flaky = self.get(Flaky, { id: 1 });
				return { flaky: self.derive([flaky.state], ([state]) => state.kind) };
			});
		});
		const watcher = await host.get(Watcher, {}, context);
		const kinds: string[] = [];
		(await watcher.flaky.watch(context)).start(
			async (call) => void (call.kind === "value" && kinds.push(call.value)),
		);
		expect(watcher.flaky.value).toBe("live");
		failLive(objects, flakySelf!, new ChordError({ code: "unavailable", message: "down" }));
		expect(watcher.flaky.value).toBe("failed");
		await delivered();
		expect(kinds).toEqual(["failed"]);
		await host.close(context);
	});

	it("types a derive's sources: watchables of either kind, never a native's handle (Fable)", () => {
		const declare = (self: Self): void => {
			const handle = self.open(
				async () => 1,
				() => {},
			);
			// @ts-expect-error a native handle has a `value` but is no watchable
			self.derive([handle], ([n]) => n);
			expectTypeOf(self.derive([self.writable(1), constant("a")], ([n, s]) => s.length + n)).toEqualTypeOf<
				Watchable<number>
			>();
		};
		expect(declare).toBeTypeOf("function");
	});

	it("refuses a native source as a state member (Q14)", async () => {
		const Bad = local("app.bad", { version: 1, params: {}, members: { n: int() } });
		const { host } = await loaded((h) => h.serve(Bad, (_, self) => ({ n: self.writable(1) as never })));
		expect(await rejection(host.get(Bad, {}, context))).toMatchObject({
			message: "app.bad: n: a state member is a JSON watchable",
		});
		await host.close(context);
	});
});

describe("watching a native source that fails", () => {
	it("a watch taken while it is failed opens at its last good value and gets the failure first", async () => {
		const { host } = await loaded(serveCount);
		const count = await host.registry(Count, context);
		await (await host.get(Setter, {}, context)).set(-1, context);
		const calls: NativeWatchCall<number>[] = [];
		const watch = await count.watch(context);
		expect(watch.value).toBe(1);
		watch.start(async (call) => void calls.push(call));
		await delivered();
		expect(calls).toEqual([{ kind: "failed", error: new Error("negative: -1") }]);
		await host.close(context);
	});

	it("an `on` routine started while its source is failed waits for its next good value, never calls with the stale one", async () => {
		const Follower = local("app.follower", { version: 1, params: { id: int() }, members: {} });
		const seen: number[] = [];
		const { host } = await loaded((h) => {
			serveCount(h);
			h.serve(Follower, (_, self) => {
				self.on(self.registry(Count), ({ value }) => void seen.push(value));
				return {};
			});
		});
		const setters = await host.get(Setter, {}, context);
		await setters.set(-1, context);
		// Read: the failure is composed before the follower starts.
		void (await host.registry(Count, context)).value;
		const follower = await host.get(Follower, { id: 1 }, context);
		await flushed();
		expect(seen).toEqual([]);
		await setters.set(4, context);
		await delivered();
		expect(seen).toEqual([4]);
		follower.release();
		await host.close(context);
	});
});

/** What a follower was given: values, failures by message, and ends. */
type Seen = unknown[];

/** Records a native call or end as `Seen` does. */
function seen(into: Seen): (call: NativeWatchCall<unknown> | WatchEnd) => void {
	return (call) => {
		if (call.kind === "value") into.push(call.value);
		else if (call.kind === "failed") into.push(`failed: ${(call.error as Error).message}`);
		else into.push(call.kind);
	};
}

// Hot swap (design §11): a registry that loses its value (its provider went, or its last good composition was
// retired by a reload) tells followers that had one, once, so a store that keeps no value of its own learns of it.
describe("a native source that loses its value", () => {
	/** `Count`'s provider, and its contributor apart, so a reload can remove the provider alone. */
	const provider = {
		name: "@test/count",
		facet: defineFacet((h) =>
			h.serve(Count, {
				compose: (table) => {
					const sum = table.reduce((n, { value }) => n + value, 0);
					if (sum < 0) throw new Error(`negative: ${sum}`);
					return sum;
				},
			}),
		),
	};
	const setter = {
		name: "@test/setter",
		facet: defineFacet((h) =>
			h.serve(Setter, (_, self) => {
				const value = self.writable(1);
				self.contribute(Count, value);
				return {
					set: async (n: number) => {
						value.set(n);
						return null;
					},
				};
			}),
		),
	};
	const counting = [provider, setter];
	const without = [setter];
	const other = [setter, { name: "@test/other", facet: defineFacet(() => {}) }];

	it("gives watches and observers one failed call; its recovery is a value call though the value is the same", async () => {
		const host = createHost({ onError: () => {} });
		await host.load(counting, context);
		const count = await host.registry(Count, context);
		const watched: Seen = [];
		const observed: Seen = [];
		const watch = await count.watch(context);
		watch.start(async (call) => seen(watched)(call));
		count.observe({ advance: seen(observed), end: seen(observed) }, context);
		await host.reload(without, context);
		await delivered();
		// Again while it has none: no second call.
		await host.reload(other, context);
		await delivered();
		await host.reload(counting, context);
		await delivered();
		const lost = "failed: registry app.count: no plugin serves it here";
		expect(watched).toEqual([lost, 1]);
		expect(observed).toEqual([lost, 1]);
		// The watch's contract: its value is the last one it was given, also across the loss.
		expect(watch.value).toBe(1);
		await host.close(context);
	});

	it("tells the loss once more after a failure that kept a last good value", async () => {
		const host = createHost({ onError: () => {} });
		await host.load(counting, context);
		const count = await host.registry(Count, context);
		const observed: Seen = [];
		count.observe({ advance: seen(observed), end: seen(observed) }, context);
		await (await host.get(Setter, {}, context)).set(-1, context);
		expect(count.value).toBe(1);
		await host.reload(without, context);
		await host.reload(other, context);
		expect(observed).toEqual(["failed: negative: -1", "failed: registry app.count: no plugin serves it here"]);
		await host.close(context);
	});

	it("tells a follower that never had a value no failure; it gets the first value", async () => {
		const host = createHost({ onError: () => {} });
		await host.load(without, context);
		const count = (host as unknown as ChordHost).registryRecord(Count.name).value(Count.version);
		const observed: Seen = [];
		count.subscribe({ advance: seen(observed), end: seen(observed) });
		await host.reload(other, context);
		expect(observed).toEqual([]);
		await host.reload(counting, context);
		expect(observed).toEqual([1]);
		await host.close(context);
	});

	it("notifies a value-free follower after the batches that gave a call, folded per microtask, until stopped", async () => {
		const host = createHost({ onError: () => {} });
		await host.load(without, context);
		const count = (host as unknown as ChordHost).registryRecord(Count.name).value(Count.version);
		let notified = 0;
		const stop = count.notifyChanges(() => notified++, context);
		await host.reload(counting, context);
		await flushed();
		expect([notified, count.value]).toEqual([1, 1]);
		await host.reload(without, context);
		await flushed();
		expect(notified).toBe(2);
		stop();
		await host.reload(counting, context);
		await flushed();
		expect(notified).toBe(2);
		await host.close(context);
	});

	// Astra's per-batch lane, decided as folded (design §11): two batches before the notification runs give one call,
	// and the follower reads the latest value.
	it("folds the batches before its notification runs into one call", async () => {
		const host = createHost({ onError: () => {} });
		let writable: Writable<number> | undefined;
		const Holder = local("app.holder", { version: 1, params: {}, members: {} });
		await host.load(
			[
				{
					name: "@test/holder",
					facet: defineFacet((h) =>
						h.serve(Holder, (_, self) => {
							writable = self.writable(1);
							return {};
						}),
					),
				},
			],
			context,
		);
		await host.get(Holder, {}, context);
		const source = writable as unknown as FollowedSource<number>;
		const observed: number[] = [];
		source.observe({ advance: (call) => call.kind === "value" && observed.push(call.value), end: () => {} }, context);
		const notified: number[] = [];
		source.notifyChanges(() => notified.push(source.value), context);
		writable!.set(3);
		writable!.set(4);
		await flushed();
		expect([observed, notified]).toEqual([[3, 4], [4]]);
		await host.close(context);
	});

	// Astra, round 1 of the hot-swap slice: a value-free follower keeps nothing once stopped, aborted or ended.
	it.each(["ended", "ended, stop kept", "aborted"] as const)(
		"keeps nothing %s: no abort listener left, its callback and the host collected",
		async (lane) => {
			const abort = new AbortController();
			const { stop, refs } = await (async () => {
				const host = createHost({ onError: () => {} });
				await host.load(counting, context);
				const count = await host.registry(Count, context);
				const token = { calls: 0 };
				const stop = (count as unknown as FollowedSource<number>).notifyChanges(
					() => token.calls++,
					withAbortSignal(abort.signal, context),
				);
				if (lane === "aborted") abort.abort();
				await host.close(context);
				return {
					stop: lane === "ended, stop kept" ? stop : undefined,
					refs: [new WeakRef(token), new WeakRef(host)],
				};
			})();
			expect(getEventListeners(abort.signal, "abort")).toHaveLength(0);
			await expectCollected(...refs);
			stop?.();
		},
	);

	// Astra, round 2 of the hot-swap slice: a stop or an abort between the source's end and the last notification
	// cancels that notification.
	it.each(["abort", "stop", "neither"] as const)(
		"cancels the last notification at the source's end: %s in between",
		async (lane) => {
			const host = createHost({ onError: () => {} });
			// No object contributor: nothing changes at the close before the source ends.
			await host.load([provider], context);
			const count = await host.registry(Count, context);
			const calls: string[] = [];
			const abort = new AbortController();
			const stop = (count as unknown as FollowedSource<number>).notifyChanges(
				() => calls.push(abort.signal.aborted ? "told after abort" : "told"),
				withAbortSignal(abort.signal, context),
			);
			count.observe(
				{
					advance: () => {},
					end: () => {
						calls.push("end");
						if (lane === "abort") abort.abort();
						if (lane === "stop") stop();
					},
				},
				context,
			);
			await host.close(context);
			await flushed();
			expect(calls).toEqual(lane === "neither" ? ["end", "told"] : ["end"]);
			expect(getEventListeners(abort.signal, "abort")).toHaveLength(0);
		},
	);
});
