// A test file split over several jobs: one whose cases are many alike and long (a case per built-in plugin) says
// `// roam-test: parts <n>` in a line of its own, and makes its cases of `inThisPart(items)`. The runner then starts n
// jobs of the file, each with its part (`PI_ROAM_TEST_PART`), side by side or on different machines (`--shard`). Run
// alone, the file makes every case. A file of many different cases takes its `it` from `inParts` instead.

/** Those of `items` in this job's part: each item in exactly one part, neighbours apart. */
export function inThisPart<T>(items: readonly T[]): readonly T[] {
	const [part, parts] = (process.env.PI_ROAM_TEST_PART ?? "1/1").split("/").map(Number);
	return items.filter((_, index) => index % parts! === part! - 1);
}

/**
 * `register` (`node:test`'s `it`) making this job's part of the cases it is called for, in the file's order: each in
 * exactly one part, neighbours apart. Every call has to be in every part, so none may depend on the part.
 */
export function inParts<R extends (...args: never[]) => unknown>(register: R): R {
	const [part, parts] = (process.env.PI_ROAM_TEST_PART ?? "1/1").split("/").map(Number);
	let calls = 0;
	return ((...args) => {
		if (calls++ % parts! === part! - 1) return register(...args);
	}) as R;
}
