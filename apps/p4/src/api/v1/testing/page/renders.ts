// What React rendered on a page stand-in, by component (`rendered`): React's DevTools hook, the one way React reports a
// commit outside its own profiling build (performance.md, "Renders", counts the browser's the same way), installed by
// the register before React DOM loads (React DOM finds the hook as it loads). At each commit the tree is walked as
// DevTools walks it: a function component counts when it mounted or did its work in this commit, a subtree whose
// children React reused is skipped, so a `memo` row that didn't render isn't counted, and a `memo` with a comparison of
// its own counts under the memo's key. Commits, not calls: StrictMode (every page stand-in's) calls a component twice per
// render and replays its mount, and neither is a commit, so a render counts once. One hook for the process, as
// React DOM's one instance is: it counts for the page stand-in that listens (`listen`), and nothing while none does.

/** The renders counted since the last read, by component name: each render's key (`null` without one). */
export type Renders = Map<string, (string | null)[]>;

/** What the hook reads of a fiber (React's internal tree node, a trust boundary: React's own object). */
type Fiber = {
	readonly type: unknown;
	readonly key: string | null;
	readonly flags: number;
	readonly child: Fiber | null;
	readonly sibling: Fiber | null;
	readonly alternate: Fiber | null;
};

/** React's flag on a fiber that did its work in the commit (`PerformedWork`). */
const PERFORMED_WORK = 1;

/** Where the hook counts now: the listening page stand-in's renders. */
let counting: Renders | undefined;

/** Installs React's DevTools hook on the process: the register calls it once, before React DOM loads. */
export function installRenderHook(): void {
	Object.defineProperty(globalThis, "__REACT_DEVTOOLS_GLOBAL_HOOK__", {
		value: {
			isDisabled: false,
			supportsFiber: true,
			renderers: new Map(),
			inject: () => 1,
			onCommitFiberRoot: (_id: number, root: { readonly current: Fiber }) => {
				if (counting === undefined) return;
				walk(root.current, root.current.alternate, counting);
			},
			onCommitFiberUnmount: () => {},
			onPostCommitFiberRoot: () => {},
			checkDCE: () => {},
		},
		configurable: true,
	});
}

/** Counts the commits into `renders` from now on, until the answered stop. */
export function listen(renders: Renders): () => void {
	counting = renders;
	return () => {
		if (counting === renders) counting = undefined;
	};
}

/** Counts the components under `next` that rendered in the commit (`prev`: its fiber before, none at a mount). */
function walk(next: Fiber, prev: Fiber | null, renders: Renders, key: string | null = next.key): void {
	const name = nameOf(next.type);
	if (name !== undefined && (prev === null || (next.flags & PERFORMED_WORK) === PERFORMED_WORK)) {
		const keys = renders.get(name) ?? [];
		keys.push(key);
		renders.set(name, keys);
	}
	// Children React reused whole: none of them rendered.
	if (prev !== null && next.child === prev.child) return;
	// A `memo` with a comparison of its own is a fiber of the memo, keyed, over its function's, unkeyed: the function's
	// render counts under the memo's key, the key it has itself (a memo around a memo passes on the outer one's).
	const memo = isMemo(next.type);
	for (let child = next.child; child !== null; child = child.sibling) {
		walk(child, child.alternate, renders, memo ? key : child.key);
	}
}

/** React's mark of a `memo` component (`React.memo`'s `$$typeof`). */
const MEMO = Symbol.for("react.memo");

/** Whether `type` is a `memo` component's wrapper (a fiber of the memo itself, not of its function). */
function isMemo(type: unknown): boolean {
	return typeof type === "object" && type !== null && (type as { readonly $$typeof?: unknown }).$$typeof === MEMO;
}

/** A function component's name (a `memo`'s fiber carries its inner function); none for anything else. */
function nameOf(type: unknown): string | undefined {
	if (typeof type !== "function") return undefined;
	const named = type as { readonly displayName?: string; readonly name: string };
	return named.displayName ?? named.name;
}
