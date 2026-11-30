// `withTicks` (`src/api/v1/ticks.ts`): on a real binding of a contract with ticks (Chord's), a reference granted every
// tick named comes back as it is, typed with the members those ticks give (through the ticks they give too); one
// lacking any of them, or no reference, is `undefined`. In the types: a granted tick's members are there (not
// optional), several ticks give the union, a tick it doesn't name leaves its members optional, and an unknown tick or
// a member's name is refused.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	allow,
	arr,
	constant,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	method,
	type P4Principal,
	type Reference,
	remote,
	Server,
	str,
	withTicks,
} from "@earendil-works/p4/v1";

/** Notes on the server: Read gives the list, Write the two methods, Moderate gives Write, Export nothing but itself. */
const Notes = remote("test.notes", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	state: { list: arr(str()) },
	methods: { add: method(str()), remove: method(str()) },
	ticks: {
		read: { gives: ["list"] },
		write: { gives: ["add", "remove"] },
		moderate: { gives: ["write"] },
		export: {},
	},
});

type Tick = "read" | "write" | "moderate" | "export";

/** A host serving `Notes` granting `granted`, and a reference of it. */
async function held(granted: readonly Tick[], t: { after(fn: () => unknown): void }) {
	const host = createHost<P4Principal>({ address: Server(), principal: { kind: "server" }, onError: () => {} });
	t.after(() => host.close(context));
	const facet = defineFacet((served) =>
		served.serve(Notes, () => ({ list: () => constant(["a"]), add: async () => null, remove: async () => null }), {
			admit: () => constant(allow({ granted: [...granted] })),
		}),
	);
	await host.load([{ name: "notes", facet }], context);
	const ref = await host.get(Notes, {}, context);
	t.after(() => ref.release());
	return ref;
}

describe("withTicks", () => {
	const cases: readonly (readonly Tick[])[] = [["read", "write"], ["read", "export"], ["moderate"], []];
	for (const granted of cases) {
		it(`answers the reference only when every tick named is granted: ${granted.join(", ") || "none"}`, async (t) => {
			const ref = await held(granted, t);
			const writes = granted.includes("write") || granted.includes("moderate");
			assert.equal(withTicks(ref, "write"), writes ? ref : undefined);
			assert.equal(withTicks(ref, "read", "write"), granted.includes("read") && writes ? ref : undefined);
			assert.equal(withTicks(ref, "moderate"), granted.includes("moderate") ? ref : undefined);
			assert.equal(withTicks(ref, "export"), granted.includes("export") ? ref : undefined);
		});
	}

	it("is undefined for no reference", () => {
		assert.equal(withTicks(undefined as Reference<typeof Notes> | undefined, "read"), undefined);
	});

	it("types the members the ticks named give, and refuses what is no tick (type tests)", () => {
		// Type tests only: never called.
		const typed = (ref: Reference<typeof Notes> | undefined) => {
			const write = withTicks(ref, "write");
			if (write !== undefined) {
				// Write's members are there; Read's stay optional.
				write.add satisfies object;
				write.remove satisfies object;
				// @ts-expect-error Read's member, not given by Write
				write.list satisfies object;
			}
			const both = withTicks(ref, "read", "write");
			if (both !== undefined) {
				both.list satisfies object;
				both.add satisfies object;
			}
			// Through the ticks a tick gives: Moderate gives Write.
			const moderate = withTicks(ref, "moderate");
			if (moderate !== undefined) moderate.add satisfies object;
			// @ts-expect-error a tick the contract lacks
			withTicks(ref, "nope");
			// @ts-expect-error a member's name, not a tick's
			withTicks(ref, "add");
			// @ts-expect-error at least one tick
			withTicks(ref);
		};
		// Never called: the types are the test.
		void typed;
	});
});
