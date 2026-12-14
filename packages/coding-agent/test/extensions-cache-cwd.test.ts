/**
 * Tests for the extension module cache: factories are cached per (cwd, resolved path), the
 * number of cwds is bounded, and only clearExtensionCache() invalidates entries.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { EventBus } from "../src/core/event-bus.ts";
import { clearExtensionCache, clearExtensionCacheForCwd, loadExtensionsCached } from "../src/core/extensions/loader.ts";

interface ProbeCounters {
	moduleLoads: number;
	factoryCalls: number;
}

interface CountingEventBus {
	bus: EventBus;
	listenerCount: () => number;
}

function createCountingEventBus(): CountingEventBus {
	const handlers = new Map<string, Set<(data: unknown) => void>>();
	let listenerCount = 0;
	const bus: EventBus = {
		emit: (channel, data) => {
			for (const handler of handlers.get(channel) ?? []) handler(data);
		},
		on: (channel, handler) => {
			const forChannel = handlers.get(channel) ?? new Set();
			handlers.set(channel, forChannel);
			forChannel.add(handler);
			listenerCount++;
			return () => {
				if (!forChannel.delete(handler)) return;
				listenerCount--;
			};
		},
	};
	return { bus, listenerCount: () => listenerCount };
}

/** Extension source that counts module evaluation (top level) and factory runs. */
function extensionSource(countersKey: string): string {
	return `
		const counters = (globalThis.${countersKey} ??= { moduleLoads: 0, factoryCalls: 0 });
		counters.moduleLoads += 1;
		export default function (pi) {
			counters.factoryCalls += 1;
			pi.events.on("probe:ping", () => {});
			pi.registerCommand("probe", { handler: async () => {} });
		}
	`;
}

describe("extension module cache", () => {
	const countersKey = "__piExtensionCacheProbe";
	let tempDir: string;
	let extensionPath: string;

	const counters = (): ProbeCounters => {
		const value = (globalThis as unknown as Record<string, ProbeCounters | undefined>)[countersKey];
		if (!value) throw new Error("extension module was never evaluated");
		return value;
	};

	const cwdFor = (name: string): string => path.join(tempDir, name);

	beforeEach(() => {
		tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-ext-cache-"));
		extensionPath = path.join(tempDir, "probe-extension.ts");
		fs.writeFileSync(extensionPath, extensionSource(countersKey));
		delete (globalThis as unknown as Record<string, ProbeCounters | undefined>)[countersKey];
		clearExtensionCache();
	});

	afterEach(() => {
		fs.rmSync(tempDir, { recursive: true, force: true });
		clearExtensionCache();
	});

	it("evaluates a module once per cwd when cwds alternate", async () => {
		for (const name of ["a", "b", "a", "b", "a"]) {
			await loadExtensionsCached([extensionPath], cwdFor(name));
		}

		// One compile per cwd, not one per load: switching cwd no longer clears the cache.
		expect(counters().moduleLoads).toBe(2);
		// The factory still runs once per load, so extensions stay session-scoped.
		expect(counters().factoryCalls).toBe(5);
	});

	it("runs the cached factory once per load and adds one listener per load", async () => {
		const { bus, listenerCount } = createCountingEventBus();

		const first = await loadExtensionsCached([extensionPath], cwdFor("a"), bus);
		const second = await loadExtensionsCached([extensionPath], cwdFor("a"), bus);

		expect(counters().moduleLoads).toBe(1);
		expect(counters().factoryCalls).toBe(2);
		expect(first.extensions).toHaveLength(1);
		expect(second.extensions).toHaveLength(1);
		expect(second.extensions[0]).not.toBe(first.extensions[0]);
		expect(listenerCount()).toBe(2);
	});

	it("bounds the cache by evicting the least recently used cwd", async () => {
		for (const name of ["a", "b", "c", "d", "e"]) {
			await loadExtensionsCached([extensionPath], cwdFor(name));
		}
		expect(counters().moduleLoads).toBe(5);

		// "a" was evicted when the fifth cwd arrived, so it compiles again.
		await loadExtensionsCached([extensionPath], cwdFor("a"));
		expect(counters().moduleLoads).toBe(6);

		// "e" is still cached, and revisiting "a" now hits.
		await loadExtensionsCached([extensionPath], cwdFor("e"));
		await loadExtensionsCached([extensionPath], cwdFor("a"));
		expect(counters().moduleLoads).toBe(6);
	});

	it("recompiles every cwd after clearExtensionCache", async () => {
		await loadExtensionsCached([extensionPath], cwdFor("a"));
		await loadExtensionsCached([extensionPath], cwdFor("b"));
		expect(counters().moduleLoads).toBe(2);

		clearExtensionCache();

		await loadExtensionsCached([extensionPath], cwdFor("a"));
		await loadExtensionsCached([extensionPath], cwdFor("b"));
		expect(counters().moduleLoads).toBe(4);
	});

	it("clearExtensionCacheForCwd drops one workspace and keeps the others (reload path)", async () => {
		await loadExtensionsCached([extensionPath], cwdFor("a"));
		await loadExtensionsCached([extensionPath], cwdFor("b"));
		expect(counters().moduleLoads).toBe(2);

		// What DefaultResourceLoader.reload() does: drop only its own workspace.
		clearExtensionCacheForCwd(cwdFor("a"));

		await loadExtensionsCached([extensionPath], cwdFor("a"));
		expect(counters().moduleLoads).toBe(3); // a recompiles after its own reload
		await loadExtensionsCached([extensionPath], cwdFor("b"));
		expect(counters().moduleLoads).toBe(3); // b is still cached: reload(A) did not invalidate it

		// Full clear still drops everything.
		clearExtensionCache();
		await loadExtensionsCached([extensionPath], cwdFor("a"));
		await loadExtensionsCached([extensionPath], cwdFor("b"));
		expect(counters().moduleLoads).toBe(5);
	});
});
