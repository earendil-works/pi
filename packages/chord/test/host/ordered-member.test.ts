// A reference's ordered member (`ordered-member.ts`; ERNDL-1317): it resolves through the reference to the serving
// instance's source (D125's states: the source, loading while nothing serves yet, failed with the provider's error), and
// what a list was given (`GivenOrdered`) tells its reader of another instance, nothing else.

import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { createHost, defineFacet, type Host } from "../../src/host/index.ts";
import { GivenOrdered, ReferenceOrdered } from "../../src/host/ordered-member.ts";
import { OrderedSource } from "../../src/host/ordered-source.ts";
import { flushed } from "../support.ts";
import { type Row, Rows, Runtime, rowsOf, Source } from "./fixtures/ordered.ts";

/** A host serving `Source` over a runtime; its factory throws while `broken` is set. */
async function hosted() {
	const runtime = new Runtime(rowsOf("abc"));
	const state = { broken: false };
	const plugin = () => ({
		name: "@test/source",
		facet: defineFacet((h) =>
			h.serve(Source, (_params, self) => {
				if (state.broken) throw new Error("no index");
				return { rows: self.ordered<Row>(runtime.attach), touch: async () => null };
			}),
		),
	});
	const host: Host = createHost({ onError: () => {} });
	await host.load([plugin()], context);
	return { host, runtime, state, plugin };
}

describe("a reference's ordered member", () => {
	it("is a handle with the member's declaration, resolving to the live instance's source", async () => {
		const { host } = await hosted();
		const ref = await host.get(Source, { group: "g" }, context);
		const rows = ref.rows as unknown as ReferenceOrdered;
		expect(rows).toBeInstanceOf(ReferenceOrdered);
		expect(rows.member).toBe("rows");
		expect(rows.data).toBe(Rows.data);
		expect(rows.provider).toBe("app.source(g)");
		expect(rows.label).toBe('app.source(g): ordered "rows"');
		const resolved = rows.resolve();
		expect(resolved.kind).toBe("source");
		expect(resolved.kind === "source" && resolved.source).toBeInstanceOf(OrderedSource);
		await host.close(context);
	});

	it("is loading before its object is live and failed once it failed", async () => {
		const { host, state } = await hosted();
		const held = host.hold(Source, { group: "g" }, context);
		const rows = held.rows as unknown as ReferenceOrdered;
		expect(rows.resolve().kind).toBe("loading");
		held.release();
		state.broken = true;
		const failed = host.hold(Source, { group: "h" }, context);
		await flushed();
		const resolved = (failed.rows as unknown as ReferenceOrdered).resolve();
		expect(resolved.kind).toBe("failed");
		failed.release();
		await host.close(context);
	});
});

describe("what a list was given", () => {
	it("opens on the source, waits while nothing serves, and tells its reader of another instance only", async () => {
		const { host, plugin } = await hosted();
		const ref = await host.get(Source, { group: "g" }, context);
		const given = new GivenOrdered(ref.rows as unknown as ReferenceOrdered);
		expect(given.argumentsSource).toBeUndefined();
		expect(given.argumentsPending()).toBe(false);
		const opening = given.opening();
		expect(opening.kind).toBe("target");
		const moves: string[] = [];
		given.follow({ moved: () => void moves.push("moved"), gone: () => void moves.push("gone") });
		given.queriesChanged({ kind: "moved", members: new Set(["rows"]) });
		expect(moves).toEqual([]);
		const before = given.now();
		await host.reload([plugin()], context);
		await flushed();
		expect(moves).toEqual(["moved"]);
		const after = given.now();
		expect(after.kind === "target" && before.kind === "target" && after.target !== before.target).toBe(true);
		given.release();
		await host.reload([plugin()], context);
		await flushed();
		expect(moves).toEqual(["moved"]);
		const held = host.hold(Source, { group: "x" }, context);
		const waiting = new GivenOrdered(held.rows as unknown as ReferenceOrdered);
		expect(waiting.opening().kind).toBe("waiting");
		expect(waiting.now().kind).toBe("gap");
		held.release();
		await host.close(context);
	});
});
