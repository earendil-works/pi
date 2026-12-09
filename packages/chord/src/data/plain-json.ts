// Plain JSON compared without text (AGENTS.md: never compare values by serializing them): whether a value read from
// plugin code is equal to one read before. Values are plain data, immutable by convention (the owner's rules of the
// hot-path pass: plain objects and arrays, data properties only, nothing a JSON text cannot hold).

// How deep the comparison recurses before it goes on through a list of pending pairs: unoptimized frames overflowed
// V8's stack on equal values nested 5,000 deep (admission.test.ts), and plain values read from plugin code are rarely
// more than a few levels deep, so only deeper ones pay for the list.
const RECURSION_DEPTH = 256;

/**
 * Whether `value` is the plain JSON `kept` is (a value read before), as their canonical JSON texts were the same: object keys in any order,
 * `-0` as `0`, a field that is missing other than one that is `undefined`. `skip` names a key of the outer objects left
 * out of both. Allocates nothing for values up to `RECURSION_DEPTH` deep, any depth without overflowing the stack.
 * Counts nothing: its caller counts the walk.
 */
export function sameJson(kept: unknown, value: unknown, skip?: string): boolean {
	return sameNode(kept, value, skip, RECURSION_DEPTH, undefined);
}

/**
 * Whether `kept` and `value` are equal at this node. Their items and fields are compared at once while `room` lasts;
 * with `pending` they are pushed to it in pairs, for the loop of `samePending` to compare.
 */
function sameNode(
	kept: unknown,
	value: unknown,
	skip: string | undefined,
	room: number,
	pending: unknown[] | undefined,
): boolean {
	if (kept === value) return true;
	if (typeof kept !== "object" || kept === null || typeof value !== "object" || value === null) return false;
	if (room === 0 && pending === undefined) return samePending(kept, value);
	if (Array.isArray(kept)) {
		if (!Array.isArray(value) || kept.length !== value.length) return false;
		// Indexed: a for-of allocates an iterator per list.
		for (let index = 0; index < kept.length; index++) {
			if (!sameChild(kept[index], value[index], room, pending)) return false;
		}
		return true;
	}
	if (Array.isArray(value)) return false;
	const left = kept as { readonly [key: string]: unknown };
	const right = value as { readonly [key: string]: unknown };
	let keys = 0;
	// for-in: `Object.keys` allocates its list. Own keys only: a `__proto__` key is a key.
	for (const key in right) {
		if (key === skip) continue;
		if (!Object.hasOwn(left, key) || !sameChild(left[key], right[key], room, pending)) return false;
		keys++;
	}
	for (const key in left) if (key !== skip) keys--;
	return keys === 0;
}

/** Compares an item or field pair one level down at once, or pushes it to `pending` for later; false when it differs. */
function sameChild(kept: unknown, value: unknown, room: number, pending: unknown[] | undefined): boolean {
	if (pending === undefined) return sameNode(kept, value, undefined, room - 1, undefined);
	pending.push(kept, value);
	return true;
}

/** Compares the objects or lists `kept` and `value`, nested any depth, in a loop over a list of pending pairs. */
function samePending(kept: object, value: object): boolean {
	const pending: unknown[] = [kept, value];
	while (pending.length > 0) {
		const right = pending.pop();
		if (!sameNode(pending.pop(), right, undefined, 0, pending)) return false;
	}
	return true;
}
