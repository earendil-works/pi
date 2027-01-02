// Let Elanor fade the edges of wide code, tables and formulas only while the reader can see them.
// Each fade runs six scroll animations even when there is no overflow. In Safari a word added to
// the last answer then costs work for every block the reader has passed.

/** In WebKit, watch the scrolling blocks and tell the list when inline code gives way to chips. */
export function watchRowEffects(root: HTMLElement, codeRemoved: () => void, moving: () => boolean) {
	// The same WebKit font as the list checks. Only WebKit needs the saving. In Chromium 140
	// switching fades during a scroll with a selection can crash the renderer. Leave both the
	// animations and their masks alone elsewhere: the CSS override depends on this mark.
	if (!CSS.supports("font", "-apple-system-body")) return undefined;
	root.setAttribute("data-transcript-fades", "");

	// Starting or stopping a block's mask and its six animations can hold up a flick in Safari.
	// Keep only the switches still needed at rest, not every scroller the reader passed over.
	const pending = new Map<Element, boolean>();
	function fade(box: Element, on: boolean): void {
		if (!moving()) {
			pending.delete(box);
			box.toggleAttribute("data-transcript-fade", on);
		} else if (box.hasAttribute("data-transcript-fade") === on) pending.delete(box);
		else pending.set(box, on);
	}

	// Both the viewport and what fills it can change width (a pane resized, a line still being written).
	// Take all the measurements before changing a style.
	const sizes = new ResizeObserver((entries) => {
		const wide = new Map<Element, boolean>();
		for (const { target } of entries) {
			const box = target.closest("[data-fade]");
			if (box !== null && !wide.has(box)) wide.set(box, box.scrollWidth > box.clientWidth);
		}
		for (const [box, overflowing] of wide) fade(box, overflowing);
	});

	function leave(box: Element): void {
		sizes.unobserve(box);
		if (box.firstElementChild !== null) sizes.unobserve(box.firstElementChild);
		fade(box, false);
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
		pending.delete(box);
	}

	const changes = new MutationObserver((records) => {
		let removed = false;
		for (const record of records) {
			for (const node of record.removedNodes) {
				if (node.nodeName === "CODE") removed = true;
				blocks(node, forget);
			}
			for (const node of record.addedNodes) blocks(node, watch);
		}
		if (removed) codeRemoved();
	});
	blocks(root, watch);
	changes.observe(root, { subtree: true, childList: true });
	return {
		settled() {
			if (pending.size === 0 || moving()) return;
			for (const [box, on] of pending) box.toggleAttribute("data-transcript-fade", on);
			pending.clear();
		},
		stop() {
			changes.disconnect();
			near.disconnect();
			sizes.disconnect();
			root.removeAttribute("data-transcript-fades");
		},
	};
}

function blocks(node: Node, visit: (box: Element) => void): void {
	if (!(node instanceof Element)) return;
	if (node.hasAttribute("data-fade")) visit(node);
	for (const box of node.querySelectorAll("[data-fade]")) visit(box);
}

/**
 * In Safari, ask for a layer per nearby settled row. It paints one of these whole as soon as its
 * first pixel is wanted. A large layer, like the scroller itself, gets tiles instead: on a fast
 * flick the next tile can still be blank. Watch size only nearby (a fold opening or pane resizing).
 */
export function rowLayers() {
	// A layer backs the whole row with pixels. Don't spend that memory on a touch device.
	if (!CSS.supports("font", "-apple-system-body") || matchMedia("(any-pointer: coarse)").matches) return undefined;
	// WebKit's cutoff on the Mac is 2,048 layout px. Leave room for 150% zoom.
	const limit = 1300;
	const sizes = new ResizeObserver((entries) => {
		for (const { target, borderBoxSize } of entries) {
			const { blockSize, inlineSize } = borderBoxSize[0]!;
			target.toggleAttribute("data-row-layer", blockSize > 0 && blockSize <= limit && inlineSize <= limit);
		}
	});

	function leave(row: Element): void {
		sizes.unobserve(row);
		row.removeAttribute("data-row-layer");
	}

	// As for listNearness, the first rows mount before their scroller attaches.
	const rows = new Set<Element>();
	let near: IntersectionObserver | undefined;
	return {
		mount(row: Element) {
			rows.add(row);
			near?.observe(row);
			return () => {
				rows.delete(row);
				near?.unobserve(row);
				leave(row);
			};
		},
		attach(root: Element) {
			const current = new IntersectionObserver(
				(entries) => {
					if (near !== current) return;
					for (const { target, isIntersecting } of entries) {
						if (!isIntersecting) leave(target);
						else if (rows.has(target)) sizes.observe(target, { box: "border-box" });
					}
				},
				{ root, rootMargin: "300% 0px" },
			);
			near = current;
			for (const row of rows) current.observe(row);
			return () => {
				near = undefined;
				current.disconnect();
				sizes.disconnect();
			};
		},
	};
}
