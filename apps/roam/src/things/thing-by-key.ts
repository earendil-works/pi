// A thing named by key in a config file (target §8, "Things named by key"): `{ "thing": "<kind>:<key>" }` names a keyed
// thing (one made with a key, kept from a file or not: its id derives from the key, so it is known before the thing
// exists), `{ "thing": "<kind>" }` the kind's seeded thing (its id is read once where the value is applied). Read once,
// at the moment of use: nothing is followed. Which value fields take one is their reader's (its schema's) choice.
//
// Import order: `/v1` is the entry. It re-exports this module, and this module imports `/v1` (testing.md).

import { type KindName, kindNameOf, obj, type Static, str } from "@earendil-works/pi-roam/v1";

/** A thing named by key in a config file: `"<kind>:<key>"` (a keyed thing), or `"<kind>"` (the kind's seeded thing). */
export const ThingByKey = obj({ thing: str({ min: 1 }) });

/** A thing named by key (see `ThingByKey`). */
export type ThingByKey = Static<typeof ThingByKey>;

/** `namedThing`'s read: a keyed thing's kind and key, a seeded thing's kind, or why neither (a value-free reason). */
export type NamedThing =
	| { readonly kind: "keyed"; readonly thingKind: KindName; readonly key: string }
	| { readonly kind: "seeded"; readonly thingKind: KindName }
	| { readonly kind: "invalid"; readonly reason: string };

/** A key's bound: `Things.make`'s. */
const KEY_MAX = 200;

/**
 * Reads `byKey`: the kind before the first `:` checked as a kind's name by the rule `plugin()` applies, the key after
 * it 1 to 200 characters (`Things.make`'s bound).
 */
export function namedThing({ thing }: ThingByKey): NamedThing {
	const colon = thing.indexOf(":");
	const thingKind = kindNameOf(colon < 0 ? thing : thing.slice(0, colon));
	if (thingKind === undefined) return { kind: "invalid", reason: "not a kind's name before the key" };
	if (colon < 0) return { kind: "seeded", thingKind };
	const key = thing.slice(colon + 1);
	if (key.length === 0 || key.length > KEY_MAX)
		return { kind: "invalid", reason: `a key is 1 to ${KEY_MAX} characters` };
	return { kind: "keyed", thingKind, key };
}
