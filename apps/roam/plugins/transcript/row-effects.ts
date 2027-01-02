// Let Elanor fade the edges of wide code, tables and formulas only while the reader can see them.
// Each fade runs six scroll animations even when there is no overflow. In Safari a word added to
// the last answer then costs work for every block the reader has passed. The same goes for the
// regions WebKit tracks for every button and ticker with a touch-action, even without a touchscreen.

/** In WebKit, watch the conversation's scrolling blocks and touch targets until its scroller leaves. */
export function watchRowEffects(root: HTMLElement): (() => void) | undefined {
	// The same WebKit font as the list checks. Only WebKit needs the saving. In Chromium 140
	// switching fades during a scroll with a selection can crash the renderer. Leave both the
	// animations and their masks alone elsewhere: the CSS override depends on this mark.
	if (!CSS.supports("font", "-apple-system-body")) return undefined;
	root.setAttribute("data-transcript-fades", "");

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

	const touch = matchMedia("(any-pointer: coarse)");
	let coarse = touch.matches;
	const near = new IntersectionObserver(
		(entries) => {
			for (const { target, isIntersecting } of entries) {
				if (target.hasAttribute("data-row-key")) {
					target.toggleAttribute("data-transcript-touch", isIntersecting && coarse);
				} else if (!isIntersecting) leave(target);
				else if (root.contains(target)) {
					sizes.observe(target);
					if (target.firstElementChild !== null) sizes.observe(target.firstElementChild);
				}
			}
		},
		{ root, rootMargin: "100% 0px" },
	);

	// A new page, an open fold or a formula finishing can add rows or Elanor scrollers.
	// Only inspect the pieces that changed, never search the transcript again for a streamed word.
	function watch(element: Element): void {
		if (element.hasAttribute("data-row-key")) {
			if (coarse) near.observe(element);
		} else if (element.closest("[data-transcript-markdown]") !== null) near.observe(element);
	}

	function forget(element: Element): void {
		near.unobserve(element);
		if (element.hasAttribute("data-row-key")) element.removeAttribute("data-transcript-touch");
		else leave(element);
	}

	function pointerChanged(): void {
		coarse = touch.matches;
		for (const row of root.querySelectorAll("[data-row-key]")) {
			if (coarse) near.observe(row);
			else forget(row);
		}
	}

	const changes = new MutationObserver((records) => {
		for (const record of records) {
			for (const node of record.removedNodes) blocks(node, forget);
			for (const node of record.addedNodes) blocks(node, watch);
		}
	});
	blocks(root, watch);
	touch.addEventListener("change", pointerChanged);
	changes.observe(root, { subtree: true, childList: true });
	return () => {
		touch.removeEventListener("change", pointerChanged);
		changes.disconnect();
		near.disconnect();
		sizes.disconnect();
		root.removeAttribute("data-transcript-fades");
	};
}

function blocks(node: Node, visit: (box: Element) => void): void {
	if (!(node instanceof Element)) return;
	const selector = "[data-fade], [data-row-key]";
	if (node.matches(selector)) visit(node);
	for (const box of node.querySelectorAll(selector)) visit(box);
}
