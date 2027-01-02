// The list's groups out of the reader's reach (`groups.ts`), where it doesn't count on scroll anchoring (Safari): each
// skipped whole by the browser (`content-visibility: auto`: no style, layout, paint or touch regions of anything in it)
// at the height it remembers from laying it out, and back a few viewports before it comes into view. So a word of an
// answer, a scroll and a row drawn cost the same at any length, and a height is neither read nor guessed here.

/** A group within this many viewports of the view is laid out: a hard flick makes one in a frame or two. */
const REACH = 3;

/** Skips the groups out of reach of one scroller. */
export type Far = {
	/** Watches `group` while it is drawn; the returned function stops. */
	readonly watch: (group: HTMLElement | null) => (() => void) | undefined;
	/** Over `root`, the list's scroller, from now on; the returned function stops. */
	readonly attach: (root: HTMLElement) => () => void;
	/** Lays every group out again, then skips the far ones anew: their width changed, and with it their heights. */
	readonly again: () => void;
};

/** A list's far groups, defined from its first render on: groups drawn before its scroller is attached wait for it. */
export function farGroups(): Far {
	const groups = new Set<HTMLElement>();
	let observer: IntersectionObserver | undefined;
	return {
		watch: (group) => {
			if (group === null) return undefined;
			groups.add(group);
			observer?.observe(group);
			return () => {
				groups.delete(group);
				observer?.unobserve(group);
			};
		},
		attach: (root) => {
			const current = new IntersectionObserver(
				(entries) => {
					// A pane not shown has no size: every group would be far.
					if (root.clientHeight === 0) return;
					for (const { target, isIntersecting } of entries)
						(target as HTMLElement).toggleAttribute("data-far", !isIntersecting);
				},
				{ root, rootMargin: `${REACH * 100}% 0px` },
			);
			observer = current;
			for (const group of groups) current.observe(group);
			return () => {
				current.disconnect();
				if (observer === current) observer = undefined;
			};
		},
		again: () => {
			for (const group of groups) {
				group.removeAttribute("data-far");
				observer?.unobserve(group);
				observer?.observe(group);
			}
		},
	};
}
