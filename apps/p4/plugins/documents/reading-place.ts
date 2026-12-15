// The reader's place in a document across versions: when the version shown changes (someone wrote while it was read),
// the block that was at the top of the scroller, known by its tag and text, stays where it was; if that block changed,
// the heading above it does; if neither is there any more, the scroll position stays. So text written above what the
// reader sees doesn't move it. The scroller is the nearest one around the document (the main area, a pane's body).

import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";

/** The blocks a place is kept by, in document order. */
const BLOCKS = "h1,h2,h3,h4,h5,h6,p,li,pre,blockquote,table,hr";

const HEADING = /^H[1-6]$/;

/** A block by its tag and text (the `index`th of that key) and its top relative to the scroller's. */
type BlockPlace = { readonly key: string; readonly index: number; readonly offset: number };

/** Where the reader is: the scroll position, the block at the top and the heading at or above it. */
type ReadingPlace = { readonly scrollTop: number; readonly top?: BlockPlace; readonly heading?: BlockPlace };

/** Keeps the reader's place in `content`'s scroller when `version`, the version drawn, changes. */
export function useReadingPlace(content: RefObject<HTMLElement | null>, version: number | undefined): void {
	const place = useRef<ReadingPlace | undefined>(undefined);
	// Noted once per frame of scrolling (it reads every block's text), and after each version is placed. Every scroll of
	// the page is heard (a scroll event doesn't bubble, but it is captured) and the scroller found then: a pane moved to
	// another group has another one.
	useEffect(() => {
		const element = content.current;
		if (!element || version === undefined) return;
		let frame: number | undefined;
		const note = () => {
			frame ??= requestAnimationFrame(() => {
				frame = undefined;
				const scroller = scrollerOf(element);
				if (scroller) place.current = readingPlace(element, scroller);
			});
		};
		const page = element.ownerDocument;
		page.addEventListener("scroll", note, { capture: true, passive: true });
		return () => {
			page.removeEventListener("scroll", note, { capture: true });
			if (frame !== undefined) cancelAnimationFrame(frame);
		};
	}, [content, version]);
	// After the new version's blocks are laid out and before the browser paints them.
	useLayoutEffect(() => {
		const element = content.current;
		const scroller = element && scrollerOf(element);
		if (!element || !scroller || version === undefined) return;
		const before = place.current;
		if (before !== undefined) {
			// A scroll since the place was noted counts: the wanted offsets are relative to the position then.
			const scrolled = scroller.scrollTop - before.scrollTop;
			const top = scroller.getBoundingClientRect().top;
			const moved = [before.top, before.heading].flatMap((wanted) => {
				const found = wanted && blockAt(element, wanted);
				if (!wanted || !found) return [];
				return [found.getBoundingClientRect().top - top - (wanted.offset - scrolled)];
			})[0];
			if (moved !== undefined && Math.abs(moved) >= 1) scroller.scrollTop += moved;
		}
		place.current = readingPlace(element, scroller);
	}, [content, version]);
}

/** The nearest element around `element` that scrolls vertically, if any. */
function scrollerOf(element: HTMLElement): HTMLElement | undefined {
	for (let parent = element.parentElement; parent !== null; parent = parent.parentElement) {
		const { overflowY } = getComputedStyle(parent);
		if (overflowY === "auto" || overflowY === "scroll") return parent;
	}
	return undefined;
}

/** The block at the top of `scroller` among `content`'s and the heading at or above it. */
function readingPlace(content: HTMLElement, scroller: HTMLElement): ReadingPlace {
	const top = scroller.getBoundingClientRect().top;
	const blocks = [...content.querySelectorAll<HTMLElement>(BLOCKS)];
	const at = blocks.findIndex((block) => block.getBoundingClientRect().bottom > top + 1);
	if (at < 0) return { scrollTop: scroller.scrollTop };
	const placed = (index: number): BlockPlace => {
		const block = blocks[index]!;
		const key = blockKey(block);
		return {
			key,
			index: blocks.slice(0, index).filter((other) => blockKey(other) === key).length,
			offset: block.getBoundingClientRect().top - top,
		};
	};
	const heading = blocks.findLastIndex((block, index) => index <= at && HEADING.test(block.tagName));
	return { scrollTop: scroller.scrollTop, top: placed(at), ...(heading < 0 ? {} : { heading: placed(heading) }) };
}

/** The block `place` names in `content`, if the document still has it. */
function blockAt(content: HTMLElement, place: BlockPlace): HTMLElement | undefined {
	return [...content.querySelectorAll<HTMLElement>(BLOCKS)].filter((block) => blockKey(block) === place.key)[
		place.index
	];
}

/** A block's key: its tag and its text, so a block whose words didn't change is found again. */
function blockKey(block: HTMLElement): string {
	return `${block.tagName}\n${block.textContent?.trim() ?? ""}`;
}
