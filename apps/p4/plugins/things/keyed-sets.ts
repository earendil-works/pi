// Sets kept by key in a Map (the World's indexes: views by workspace, lists by party, ids by ancestor): a set made with
// its first value and dropped with its last, so an index holds nothing for a key with nothing filed.

/** Adds `value` to the set of `key` in `sets`, making the set with its first value. */
export function addTo<T>(sets: Map<string, Set<T>>, key: string, value: T): void {
	const set = sets.get(key) ?? new Set<T>();
	sets.set(key, set.add(value));
}

/** Takes `value` out of the set of `key` in `sets`, dropping the set with its last value. */
export function removeFrom<T>(sets: Map<string, Set<T>>, key: string, value: T): void {
	const set = sets.get(key);
	if (set?.delete(value) && set.size === 0) sets.delete(key);
}
