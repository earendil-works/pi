// Where a person's text cursor is, on the board (`board-view.tsx`'s editors): the caret of the field they write in,
// placed on the board, so the others see their cursor at the character they type at, even with the text not open
// themselves (it goes as their pointer does, `live.ts`'s `point`).

import type { Camera } from "./camera.ts";
import type { BoardPoint } from "./geometry.ts";

/** Screen point `at` (pixels in the page) on the board under `camera`, the board's paper at `paper`. */
export function boardPointOf(
	at: { readonly x: number; readonly y: number },
	paper: DOMRect,
	camera: Camera,
): BoardPoint {
	return [camera.x + (at.x - paper.left) / camera.zoom, camera.y + (at.y - paper.top) / camera.zoom];
}

/** The caret of the selection inside `within` (a contenteditable, as the shared editor's), on the page; none outside it. */
export function selectionCaret(within: HTMLElement): { readonly x: number; readonly y: number } | undefined {
	const selection = window.getSelection();
	if (selection === null || selection.rangeCount === 0 || !within.contains(selection.focusNode)) return undefined;
	const range = document.createRange();
	range.setStart(selection.focusNode!, selection.focusOffset);
	range.collapse(true);
	const box = range.getClientRects()[0] ?? range.getBoundingClientRect();
	// An empty line has no box: its element's start stands for it.
	if (box.width === 0 && box.height === 0 && box.x === 0 && box.y === 0) {
		const element = selection.focusNode instanceof Element ? selection.focusNode : selection.focusNode?.parentElement;
		const rect = element?.getBoundingClientRect();
		return rect === undefined ? undefined : { x: rect.left, y: rect.top + rect.height / 2 };
	}
	return { x: box.left, y: box.top + box.height / 2 };
}

/**
 * The caret of textarea `field` on the page: a hidden copy of the field's text up to the caret, in the field's own
 * font and width, measured (a textarea gives its selection as offsets only).
 */
export function fieldCaret(field: HTMLTextAreaElement): { readonly x: number; readonly y: number } {
	const style = getComputedStyle(field);
	const mirror = document.createElement("div");
	for (const name of [
		"font",
		"letterSpacing",
		"lineHeight",
		"padding",
		"border",
		"boxSizing",
		"whiteSpace",
		"overflowWrap",
		"wordBreak",
	] as const) {
		mirror.style[name] = style[name];
	}
	mirror.style.position = "fixed";
	mirror.style.visibility = "hidden";
	mirror.style.inlineSize = `${field.clientWidth}px`;
	mirror.style.whiteSpace = "pre-wrap";
	mirror.textContent = field.value.slice(0, field.selectionEnd);
	const mark = document.createElement("span");
	mark.textContent = "\u200b";
	mirror.append(mark);
	document.body.append(mirror);
	const field_ = field.getBoundingClientRect();
	const at = {
		x: field_.left + mark.offsetLeft - field.scrollLeft,
		y: field_.top + mark.offsetTop - field.scrollTop + mark.offsetHeight / 2,
	};
	mirror.remove();
	return at;
}
