// Let Elanor fade the edges of wide code, tables and formulas only while the reader can see them.
// Each fade runs six scroll animations even when there is no overflow. In Safari a word added to
// the last answer then costs work for every block the reader has passed.

/** Watch the conversation's scrolling blocks until its scroller leaves. */
export function watchRowEffects(root: HTMLElement): () => void {
	// Both the viewport and what fills it can change width (a pane resized, a line still being written).
	// Take all the measurements before changing a style.
	const sizes = new ResizeObserver((entries) => {
		const wide = new Map<Element, boolean>();
		for (const { target } of entries) {
			const box = target.closest("[data-fade]");
			if (box !== null && !wide.has(box)) wide.set(box, box.scrollWidth > box.clientWidth);
		}
		for (const [box, overflowing] of wide) box.toggleAttribute("data-transcript-fade", overflowing);
	});

	function leave(box: Element): void {
		sizes.unobserve(box);
		if (box.firstElementChild !== null) sizes.unobserve(box.firstElementChild);
		box.removeAttribute("data-transcript-fade");
	}

	const near = new IntersectionObserver(
		(entries) => {
			for (const { target, isIntersecting } of entries) {
				if (!isIntersecting) leave(target);
				else if (root.contains(target)) {
					sizes.observe(target);
					if (target.firstElementChild !== null) sizes.observe(target.firstElementChild);
				}
			}
		},
		{ root, rootMargin: "100% 0px" },
	);

	// Elanor owns these elements. A new page, an open fold or a formula finishing can add one.
	// Only inspect the pieces that changed, never search the transcript again for a streamed word.
	function watch(box: Element): void {
		if (box.closest("[data-transcript-markdown]") !== null) near.observe(box);
	}

	function forget(box: Element): void {
		near.unobserve(box);
		leave(box);
	}

	const changes = new MutationObserver((records) => {
		for (const record of records) {
			for (const node of record.removedNodes) blocks(node, forget);
			for (const node of record.addedNodes) blocks(node, watch);
		}
	});
	blocks(root, watch);
	changes.observe(root, { subtree: true, childList: true });
	return () => {
		changes.disconnect();
		near.disconnect();
		sizes.disconnect();
	};
}

function blocks(node: Node, visit: (box: Element) => void): void {
	if (!(node instanceof Element)) return;
	if (node.hasAttribute("data-fade")) visit(node);
	for (const box of node.querySelectorAll("[data-fade]")) visit(box);
}
