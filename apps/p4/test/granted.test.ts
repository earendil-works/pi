// `withGranted` (`src/api/v1/granted.ts`): a reference whose granted ticks give every member named comes back as it
// is (typed with them); one that lacks any of them, or no reference, is `undefined`; on a real binding of a contract
// with ticks (Chord's), the members a granted tick gives.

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
	remote,
	Server,
	str,
	withGranted,
} from "@earendil-works/p4/v1";

/** Notes on the server: Read gives the list, Write the two methods, Export nothing but itself. */
const Notes = remote("test.notes", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	state: { list: arr(str()) },
	methods: { add: method(str()), remove: method(str()) },
	ticks: { read: { gives: ["list"] }, write: { gives: ["add", "remove"] }, export: {} },
});

/**
 * A reference as far as `withGranted` reads it: its granted set (a tick `write` and the members it gives), and the
 * given members it may have.
 */
type Held = { readonly granted: ReadonlySet<string>; readonly add?: () => void; readonly remove?: () => void };

describe("withGranted", () => {
	it("gives the reference back when its binding granted every member named", () => {
		const ref: Held = { granted: new Set(["write", "add", "remove"]), add: () => {}, remove: () => {} };
		const narrowed = withGranted(ref, "add", "remove");
		assert.equal(narrowed, ref);
		// Typed with both: no optional call.
		narrowed?.add();
	});

	it("is undefined when one member named is not granted, or for no reference", () => {
		const ref: Held = { granted: new Set(["add"]), add: () => {} };
		assert.equal(withGranted(ref, "add", "remove"), undefined);
		assert.equal(withGranted<Held, "add">(undefined, "add"), undefined);
	});
});

describe("withGranted on a binding of a contract with ticks", () => {
	const cases: readonly (readonly ("read" | "write" | "export")[])[] = [
		["read", "write"],
		["read", "export"],
	];
	for (const granted of cases) {
		it(`narrows to the members the granted ticks give: ${granted.join(", ")}`, async (t) => {
			const host = createHost<P4Principal>({ address: Server(), principal: { kind: "server" }, onError: () => {} });
			t.after(() => host.close(context));
			const facet = defineFacet((served) =>
				served.serve(
					Notes,
					() => ({ list: () => constant(["a"]), add: async () => null, remove: async () => null }),
					{
						admit: () => constant(allow({ granted: [...granted] })),
					},
				),
			);
			await host.load([{ name: "notes", facet }], context);
			const ref = await host.get(Notes, {}, context);
			t.after(() => ref.release());
			assert.deepEqual(
				[...ref.granted].sort(),
				granted.includes("write") ? ["add", "list", "read", "remove", "write"] : ["export", "list", "read"],
			);
			const writer = withGranted(ref, "add", "remove");
			assert.equal(writer, granted.includes("write") ? ref : undefined);
			assert.equal(ref.granted.has("export"), granted.includes("export"));
		});
	}
});
