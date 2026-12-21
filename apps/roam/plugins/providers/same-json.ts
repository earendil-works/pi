// Two JSON values compared field by field (`sameJson`), never serialized: what tells a kept entry unchanged across
// states of its file.

/** Whether two JSON values are the same, field by field (never serialized): object keys in any order. */
export function sameJson(a: unknown, b: unknown): boolean {
	if (a === b) return true;
	if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
	if (Array.isArray(a))
		return Array.isArray(b) && a.length === b.length && a.every((item, at) => sameJson(item, b[at]));
	if (Array.isArray(b)) return false;
	const one = a as Record<string, unknown>;
	const other = b as Record<string, unknown>;
	const keys = Object.keys(one);
	return (
		keys.length === Object.keys(other).length &&
		keys.every((key) => Object.hasOwn(other, key) && sameJson(one[key], other[key]))
	);
}
