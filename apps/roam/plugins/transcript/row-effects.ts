// Let Elanor fade the edges of wide code, tables and formulas only while the reader can see them.
// Each fade runs six scroll animations even when there is no overflow. In Safari a word added to
// the last answer then costs work for every block the reader has passed.

// A reader can turn the wheel again just after the first short pause.
const quiet = 350;

/**
 * In WebKit, watch the scrolling blocks and tell the list when inline code gives way to chips, and that anything in it came
 * or went (`changed`), before that is painted.
 */
export function watchRowEffects(
	root: HTMLElement,
	codeRemoved: () => void,
	moving: () => boolean,
	changed: () => void = () => {},
) {
	// The same WebKit font as the list checks. Only WebKit needs the saving. In Chromium 140
	// switching fades during a scroll with a selection can crash the renderer. Leave both the
	// animations and their masks alone elsewhere: the CSS override depends on this mark.
	if (!CSS.supports("font", "-apple-system-body")) return undefined;
	root.setAttribute("data-transcript-fades", "");

	// Starting or stopping a block's mask and its six animations can hold up a flick in Safari.
	// Keep only the switches still needed at rest, not every scroller the reader passed over.
	const pending = new Map<Element, boolean>();
	let until = 0;
	let timer = 0 as ReturnType<typeof setTimeout> | 0;
	let frame = 0;
	function fade(box: Element, on: boolean): void {
		if (box.hasAttribute("data-transcript-fade") === on) pending.delete(box);
		else if (!pending.size && !moving() && performance.now() >= until)
			box.toggleAttribute("data-transcript-fade", on);
		else {
			pending.set(box, on);
			settled();
		}
	}

	// Six animations for one fade. Don't restart a whole screenful together.
	function settled() {
		if (!pending.size || timer || frame || moving()) return;
		const wait = until - performance.now();
		if (wait > 0)
			timer = setTimeout(() => {
				timer = 0;
				settled();
			}, wait);
		else
			frame = requestAnimationFrame(() => {
				frame = 0;
				if (!moving() && performance.now() >= until) {
					for (const [box, on] of pending) {
						pending.delete(box);
						box.toggleAttribute("data-transcript-fade", on);
						break;
					}
				}
				settled();
			});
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
		changed();
	});
	blocks(root, watch);
	changes.observe(root, { subtree: true, childList: true });
	return {
		scrolled() {
			until = performance.now() + quiet;
		},
		settled,
		stop() {
			clearTimeout(timer);
			cancelAnimationFrame(frame);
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
