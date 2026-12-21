// `withTicks` (`src/api/v1/shared/with-ticks.ts`): on a real binding of a contract with ticks (Chord's), a reference
// granted every tick named comes back as it is, typed with the members those ticks give (through the ticks they give
// too); one lacking any of them, or no reference, is `undefined`. In the types: a granted tick's members are there (not
// optional), several ticks give the union, a tick it doesn't name leaves its members optional; a position whose tick
// is chosen at runtime guarantees what every tick it may be gives, a union of tuples what every tuple does, and a
// variable-length part of the arguments (a spread array, maybe empty) nothing; an unknown tick or a member's name is
// refused.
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
	type PiRoamPrincipal,
	plugin,
	type Reference,
	Server,
	str,
	withTicks,
} from "@earendil-works/pi-roam/v1";

const testNames = plugin("test");

/** Notes on the server: Read gives the list, Write the two methods, Moderate gives Write, Export nothing but itself. */
const Notes = testNames.remote("notes", {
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

/** A chain of 55 ticks, each giving the one below, the last the member `effect` (Astra r6: a deep closure). */
const Chain = testNames.remote("chain", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	methods: { effect: method() },
	ticks: {
		role0: { gives: ["effect"] },
		role1: { gives: ["role0"] },
		role2: { gives: ["role1"] },
		role3: { gives: ["role2"] },
		role4: { gives: ["role3"] },
		role5: { gives: ["role4"] },
		role6: { gives: ["role5"] },
		role7: { gives: ["role6"] },
		role8: { gives: ["role7"] },
		role9: { gives: ["role8"] },
		role10: { gives: ["role9"] },
		role11: { gives: ["role10"] },
		role12: { gives: ["role11"] },
		role13: { gives: ["role12"] },
		role14: { gives: ["role13"] },
		role15: { gives: ["role14"] },
		role16: { gives: ["role15"] },
		role17: { gives: ["role16"] },
		role18: { gives: ["role17"] },
		role19: { gives: ["role18"] },
		role20: { gives: ["role19"] },
		role21: { gives: ["role20"] },
		role22: { gives: ["role21"] },
		role23: { gives: ["role22"] },
		role24: { gives: ["role23"] },
		role25: { gives: ["role24"] },
		role26: { gives: ["role25"] },
		role27: { gives: ["role26"] },
		role28: { gives: ["role27"] },
		role29: { gives: ["role28"] },
		role30: { gives: ["role29"] },
		role31: { gives: ["role30"] },
		role32: { gives: ["role31"] },
		role33: { gives: ["role32"] },
		role34: { gives: ["role33"] },
		role35: { gives: ["role34"] },
		role36: { gives: ["role35"] },
		role37: { gives: ["role36"] },
		role38: { gives: ["role37"] },
		role39: { gives: ["role38"] },
		role40: { gives: ["role39"] },
		role41: { gives: ["role40"] },
		role42: { gives: ["role41"] },
		role43: { gives: ["role42"] },
		role44: { gives: ["role43"] },
		role45: { gives: ["role44"] },
		role46: { gives: ["role45"] },
		role47: { gives: ["role46"] },
		role48: { gives: ["role47"] },
		role49: { gives: ["role48"] },
		role50: { gives: ["role49"] },
		role51: { gives: ["role50"] },
		role52: { gives: ["role51"] },
		role53: { gives: ["role52"] },
		role54: { gives: ["role53"] },
	},
});

type Tick = "read" | "write" | "moderate" | "export";

/** A host serving `Notes` granting `granted`, and a reference of it. */
async function held(granted: readonly Tick[], t: { after(fn: () => unknown): void }) {
	const host = createHost<PiRoamPrincipal>({ address: Server(), principal: { kind: "server" }, onError: () => {} });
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
			// A tick chosen at runtime guarantees only what every tick it may be gives (Astra r6).
			const chosen = (selected: "read" | "write") => {
				const either = withTicks(ref, selected);
				// @ts-expect-error Write's member: Read doesn't give it
				if (either !== undefined) either.add satisfies object;
			};
			const covering = (selected: "write" | "moderate") => {
				const either = withTicks(ref, selected);
				// Both give Write's members (Moderate through Write).
				if (either !== undefined) either.add satisfies object;
			};
			// A union of tuples: what every one of them guarantees.
			const spread = (ticks: readonly ["read", "write"] | readonly ["moderate"]) => {
				const either = withTicks(ref, ...ticks);
				if (either !== undefined) {
					either.add satisfies object;
					// @ts-expect-error Read's member: the second tuple doesn't name Read
					either.list satisfies object;
				}
			};
			// A spread array may be empty: it guarantees nothing; the required positions around it do (Astra r7).
			const variable = (extras: readonly "write"[]) => {
				const some = withTicks(ref, "read", ...extras);
				if (some !== undefined) {
					some.list satisfies object;
					// @ts-expect-error Write's member: `extras` may be empty
					some.add satisfies object;
				}
				const around = withTicks(ref, "read", ...extras, "write");
				if (around !== undefined) {
					around.list satisfies object;
					around.add satisfies object;
				}
			};
			// A spread fixed tuple is its positions.
			const fixedTuple = (pair: readonly ["read", "write"]) => {
				const both = withTicks(ref, ...pair);
				if (both !== undefined) {
					both.list satisfies object;
					both.add satisfies object;
				}
			};
			void [chosen, covering, spread, variable, fixedTuple];
			// Through 55 ticks, within TypeScript's recursion limit.
			const deep = (chained: Reference<typeof Chain> | undefined) => {
				const effect = withTicks(chained, "role54");
				if (effect !== undefined) effect.effect satisfies object;
			};
			void deep;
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
