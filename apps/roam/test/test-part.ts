// A test file split over several jobs: one whose cases are many alike and long (a case per built-in plugin) says
// `// roam-test: parts <n>` in a line of its own, and makes its cases of `inThisPart(items)`. The runner then starts n
// jobs of the file, each with its part (`PI_ROAM_TEST_PART`), side by side or on different machines (`--shard`). Run
// alone, the file makes every case.

/** Those of `items` in this job's part: each item in exactly one part, neighbours apart. */
export function inThisPart<T>(items: readonly T[]): readonly T[] {
	const [part, parts] = (process.env.PI_ROAM_TEST_PART ?? "1/1").split("/").map(Number);
	return items.filter((_, index) => index % parts! === part! - 1);
}
