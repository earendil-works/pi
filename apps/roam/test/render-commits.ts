// How often a component test's page rendered each of the components a case names, and in how many commits: for a case about
// what one change renders. A commit that rendered no component (React commits one to settle a ref or an update that
// changed nothing) isn't counted. Counting takes the page's own counter (`page.rendered`) over until the case ends.

import { listen, type Renders } from "../src/api/v1/testing/in-page/renders.ts";

/** Counts from now on, once the page is open: `take` answers each of `parts`' renders and the `commits` since the last. */
export function renderCommits<Part extends string>(
	parts: readonly Part[],
): { take(): Readonly<Record<Part | "commits", number>>; stop(): void } {
	const renders: Renders = new Map();
	const silent = listen(renders);
	const hook = (globalThis as unknown as { __REACT_DEVTOOLS_GLOBAL_HOOK__: { onCommitFiberRoot: OnCommit } })
		.__REACT_DEVTOOLS_GLOBAL_HOOK__;
	const counted = hook.onCommitFiberRoot;
	let commits = 0;
	const total = () => [...renders.values()].reduce((sum, keys) => sum + keys.length, 0);
	hook.onCommitFiberRoot = (...args) => {
		const before = total();
		counted(...args);
		if (total() > before) commits += 1;
	};
	return {
		take: () => {
			const taken = Object.fromEntries(parts.map((part) => [part, renders.get(part)?.length ?? 0]));
			const answer = { ...taken, commits } as Record<Part | "commits", number>;
			renders.clear();
			commits = 0;
			return answer;
		},
		stop: () => {
			hook.onCommitFiberRoot = counted;
			silent();
		},
	};
}

type OnCommit = (...args: unknown[]) => void;
