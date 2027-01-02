// Let Elanor fade the edges of wide code, tables and formulas only while the reader can see them.
// Each fade runs six scroll animations even when there is no overflow. In Safari a word added to
// the last answer then costs work for every block the reader has passed.

// A reader can turn the wheel again just after the first short pause.
const quiet = 350;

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

/** What holds an answer's blocks: Elanor's Markdown in its text. */
const BLOCKS = "[data-transcript-markdown] > *";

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
	const batch = 4;
	// Never release in motion. Allow about 128 MiB of extra layers between rests.
	// Keep the total in CSS pixels: when page zoom changes, Safari's devicePixelRatio
	// changes the cost of the layers already added too. Don't add more below 2x.
	function budget() {
		return (32 * 1024 * 1024) / Math.max(2, window.devicePixelRatio) ** 2;
	}

	let extra = 0;
	const marked = new Set<Element>();
	const wanted = new Set<Element>();
	const rows = new Set<Element>();
	let near: IntersectionObserver | undefined;
	let selecting = false;
	let moving: (() => boolean) | undefined;
	let timer = 0 as ReturnType<typeof setTimeout> | 0;
	let frame = 0;
	let last = -Infinity;
	let travel = 0;
	let ahead: { root: Element; first: Element; by: number } | undefined;

	// A plugin can replace the padding with margins. Clipping there cuts
	// the keyboard focus ring off the controls at the edge of a message.
	function fits(row: Element, width: number, height: number) {
		if (height <= 0 || height > limit || width > limit) return false;
		const style = getComputedStyle(row);
		return (
			Number.parseFloat(style.paddingTop) >= 4 &&
			Number.parseFloat(style.paddingBottom) >= 4 &&
			Number.parseFloat(style.paddingLeft) >= 4 &&
			Number.parseFloat(style.paddingRight) >= 4
		);
	}

	// A block of an answer needs no clip, so nor room around it. What it paints past its box is a focus
	// ring at most, far from WebKit's limit.
	function small(block: Element, width: number, height: number) {
		return height > 0 && height <= limit && width <= limit && block.isConnected;
	}

	const isRow = (element: Element) => element.hasAttribute("data-row-key");

	function mark(element: Element) {
		marked.add(element);
		element.setAttribute(isRow(element) ? "data-row-layer" : "data-block-layer", "");
	}

	function release(element: Element) {
		if (marked.delete(element)) element.removeAttribute(isRow(element) ? "data-row-layer" : "data-block-layer");
	}

	// Blocks are mostly a few lines high: four of them cost about what one row does.
	const weight = (element: Element) => (isRow(element) ? 1 : 0.25);

	/**
	 * The rows whose blocks get the layers instead: an answer too tall for one of its own, and the one being
	 * written, whose last blocks still change. Each with its blocks watched so far.
	 */
	const split = new Map<Element, Set<Element>>();
	const live = new Set<Element>();

	/** The blocks of `row`'s answer that nothing writes in any more, in order. */
	function blocksOf(row: Element): Element[] {
		const blocks: Element[] = [];
		for (const text of row.querySelectorAll(BLOCKS)) {
			const written = [...text.children];
			// The one being written, and the one before it: Markdown can still take a line back into it.
			blocks.push(...(live.has(row) ? written.slice(0, -2) : written));
		}
		return blocks;
	}

	/** Watches the blocks of a split `row` that came since. */
	function watchBlocks(row: Element) {
		const known = split.get(row)!;
		for (const block of blocksOf(row)) {
			if (known.has(block)) continue;
			known.add(block);
			rows.add(block);
			near?.observe(block);
		}
	}

	/**
	 * A row going, or an answer just done: its row stays and is mounted as a settled one right after. Its blocks keep
	 * their layers then: taking a hundred away at once stalls Safari.
	 */
	function leave(row: Element) {
		queueMicrotask(() => {
			if (rows.has(row) || live.has(row)) return;
			join(row);
			// Blocks a flick marked before the row was split.
			for (const element of marked) if (row.contains(element)) release(element);
		});
	}

	/** Whether a selection within `node` goes over more than one layer. */
	function across(node: Node, content: Element | null) {
		const element = node instanceof Element ? node : node.parentElement;
		const row = element?.closest("[data-row-key]");
		if (!row) return node.contains(content);
		return split.has(row) && !element?.closest(`${BLOCKS} > *`);
	}

	function join(row: Element) {
		for (const block of split.get(row) ?? []) forget(block);
		split.delete(row);
	}

	function forget(element: Element) {
		rows.delete(element);
		near?.unobserve(element);
		sizes.unobserve(element);
		wanted.delete(element);
		release(element);
	}

	// Markdown draws an answer's text anew into the same blocks and adds the next one at its end.
	const written = new MutationObserver((records) => {
		const grown = new Set<Element>();
		for (const { target } of records) {
			if (!(target as Element).matches(BLOCKS)) continue;
			const row = (target as Element).closest("[data-row-key]");
			if (row !== null && live.has(row)) grown.add(row);
		}
		for (const row of grown) watchBlocks(row);
	});

	function schedule() {
		if (selecting || frame) return;
		const wait = last + quiet - performance.now();
		if (!ahead && (wait > 0 || moving?.())) {
			if (!timer)
				timer = setTimeout(
					() => {
						timer = 0;
						schedule();
					},
					wait > 0 ? wait : quiet,
				);
		} else frame = requestAnimationFrame(update);
	}

	function update() {
		frame = 0;
		const step = ahead;
		ahead = undefined;
		if (selecting) return;
		// Hold the band still while reading slowly. On a flick, spend this
		// frame only on what the reader is about to see in that direction.
		// The next wheel event can interrupt a batch before its scroll event arrives.
		if (last + quiet > performance.now() || moving?.()) {
			if (step) promote(step.root, step.first, step.by);
			schedule();
			return;
		}

		// At rest the two bands can be far apart. Changing them in one go
		// stalls Safari too, so reconcile only a few rows each frame.
		let left = batch;
		for (const row of marked) {
			if (wanted.has(row)) continue;
			left -= weight(row);
			release(row);
			if (left <= 0) return schedule();
		}
		for (const row of wanted) {
			if (marked.has(row)) continue;
			left -= weight(row);
			mark(row);
			if (left <= 0) return schedule();
		}
		extra = 0;
	}

	function promote(root: Element, first: Element, by: number) {
		const view = root.getBoundingClientRect();
		const up = by > 0;
		// A hard flick can cross a whole view between frames. Start with
		// the rows the next step can reach, not those it will pass right over.
		const skip = Math.min(2 * view.height, Math.abs(by) - view.height);
		const add: Element[] = [];
		let left = batch;
		const area = budget();
		for (const element of onTheWay(first, up)) {
			if (left <= 0 || extra >= area) break;
			const box = element.getBoundingClientRect();
			const distance = up ? view.top - box.bottom : box.top - view.bottom;
			if (distance > 3 * view.height) break;
			if (distance < 0 || distance + box.height < skip || marked.has(element)) continue;
			if (
				isRow(element)
					? !rows.has(element) || !fits(element, box.width, box.height)
					: !small(element, box.width, box.height)
			)
				continue;
			extra += box.width * box.height;
			left -= weight(element);
			add.push(element);
		}
		for (const next of add) mark(next);
	}

	/** The rows from `first` on in the direction of a flick, its own included, and for a split one its blocks. */
	function* onTheWay(first: Element, up: boolean): Generator<Element> {
		for (let row: Element | null = first; row; row = up ? row.previousElementSibling : row.nextElementSibling) {
			if (!split.has(row) && row.getBoundingClientRect().height <= limit) yield row;
			else yield* up ? blocksOf(row).reverse() : blocksOf(row);
		}
	}

	const sizes = new ResizeObserver((entries) => {
		for (const { target, borderBoxSize } of entries) {
			// A block let go of with its row, earlier in these entries.
			if (!rows.has(target)) continue;
			const { blockSize, inlineSize } = borderBoxSize[0]!;
			if (isRow(target) ? fits(target, inlineSize, blockSize) : small(target, inlineSize, blockSize))
				wanted.add(target);
			else wanted.delete(target);
			if (!isRow(target)) continue;
			if (blockSize <= limit) join(target);
			else {
				if (!split.has(target)) split.set(target, new Set());
				watchBlocks(target);
			}
		}
		schedule();
	});

	return {
		scrolled(root: Element, first: Element | undefined, by: number) {
			// Distance over roughly 100 ms. Use the first visible row the
			// list already read to start the search on a flick.
			const now = performance.now();
			travel = travel * Math.max(0, 1 - (now - last) / 100) + Math.abs(by);
			last = now;
			ahead = first && by !== 0 && travel >= 400 && extra < budget() && !selecting ? { root, first, by } : undefined;
			if (ahead) schedule();
		},
		mount(row: Element) {
			rows.add(row);
			near?.observe(row);
			return () => {
				forget(row);
				leave(row);
			};
		},
		/** A row being written: its blocks that are done, as they come. */
		mountLive(row: Element) {
			live.add(row);
			if (!split.has(row)) split.set(row, new Set());
			watchBlocks(row);
			written.observe(row, { subtree: true, childList: true });
			return () => {
				live.delete(row);
				leave(row);
				written.disconnect();
				for (const other of live) written.observe(other, { subtree: true, childList: true });
			};
		},
		attach(root: Element, isMoving: () => boolean) {
			moving = isMoving;
			// Don't switch layers under a selection across rows, which share
			// the scroller's one content box, or across a split row's blocks.
			const content = root.firstElementChild;
			const selectionChanged = () => {
				const selection = document.getSelection();
				const range = selection?.rangeCount ? selection.getRangeAt(0) : undefined;
				const spans =
					range !== undefined &&
					!range.collapsed &&
					across(range.commonAncestorContainer, content) &&
					range.intersectsNode(root);
				if (selecting === spans) return;
				selecting = spans;
				if (!selecting) schedule();
			};
			document.addEventListener("selectionchange", selectionChanged);
			selectionChanged();
			const current = new IntersectionObserver(
				(entries) => {
					if (near !== current) return;
					for (const { target, isIntersecting } of entries) {
						if (!rows.has(target)) continue;
						if (isIntersecting) sizes.observe(target, { box: "border-box" });
						else {
							sizes.unobserve(target);
							if (wanted.delete(target)) schedule();
						}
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
				written.disconnect();
				document.removeEventListener("selectionchange", selectionChanged);
				cancelAnimationFrame(frame);
				clearTimeout(timer);
				timer = 0;
				frame = 0;
				moving = undefined;
				selecting = false;
				ahead = undefined;
				extra = 0;
				travel = 0;
				last = -Infinity;
				wanted.clear();
				for (const row of marked) release(row);
			};
		},
	};
}
