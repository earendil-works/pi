// A copy of a selection in a transcript or a steps view gives each sent chip in it as its copy text (a file's full
// path, else `@<label>`), the rest as the browser copies it. The browser's own copy can't: it gives a chip's drawn words
// at most (a file chip's label, never its full path; nothing where the chip can't be selected), and Elanor's chips are
// flex boxes, which a copy sets apart with line breaks (`The generator (\n) sets`). So for the one read of the copy
// each chip in the selection stands aside, hidden, a marker beside it as plain selectable words, and the browser reads
// the selection's text once (`Selection.toString`): its own line breaks between blocks, nothing of what doesn't show (a
// closed `<details>`) or can't be selected. Then everything is put back within the event, before the page draws again,
// scroll positions too (the content shorter for that read, a scroller would stay clamped; the page's mutation observers
// see a node come and go), and each marker becomes its chip's copy text. Plain text only: an editor that takes HTML
// gets the plain text where the selection holds a chip. Beside the text the copy carries the selection's words and
// mentions in order (`copyMentionParts`), which a paste into a composer of this origin takes back as chips.
// A selection that starts outside the transcript or the steps view copies so too (`useCopyWithMentions`): the browser
// tells only the element it starts in.

import type { MentionPart } from "@earendil-works/pi-roam/v1/mentions";
import { copyMentionParts } from "@earendil-works/pi-roam/v1/web/mentions";
import { type RefObject, useEffect } from "react";

/** A sent chip as a copy gives it: its copy text, and its mention for a composer. */
export type CopiedChip = { readonly copy: string; readonly mention: MentionPart };

/**
 * Each mounted sent chip's copy, by its element (`keepChip`), read only at a copy. A `WeakMap` keyed by the element,
 * which owns it: an element gone takes its entry along, and a plugin apply's new module starts a map of its own.
 */
const copies = new WeakMap<Element, CopiedChip>();

/** Keeps `chip` as what sent chip `element` copies as (a ref's element: `null` as it unmounts). */
export function keepChip(element: Element | null, chip: CopiedChip): void {
	if (element !== null) copies.set(element, chip);
}

/**
 * Gives a copy of a selection with sent chips (`data-mention-copy`) of `root`'s in it: its text, each chip as its copy.
 */
export function useCopyWithMentions(root: RefObject<HTMLElement | null>): void {
	useEffect(() => {
		const copy = (event: ClipboardEvent) => {
			if (root.current !== null && !event.defaultPrevented) copyWithMentions(event, root.current);
		};
		document.addEventListener("copy", copy);
		return () => document.removeEventListener("copy", copy);
	}, [root]);
}

function copyWithMentions(event: ClipboardEvent, root: HTMLElement): void {
	if (event.clipboardData === null) return;
	const selection = window.getSelection();
	if (selection === null || selection.rangeCount !== 1 || selection.isCollapsed) return;
	const range = selection.getRangeAt(0);
	const chips = [...root.querySelectorAll<HTMLElement>("[data-mention-copy]")].filter((chip) =>
		range.intersectsNode(chip),
	);
	if (chips.length > 0 && startsNextBlock(chips.at(-1)!, range)) chips.pop();
	if (chips.length === 0) return;
	const parts = copiedParts(chips, range, selection);
	event.preventDefault();
	event.clipboardData.setData(
		"text/plain",
		parts.map((part) => (typeof part === "string" ? part : part.copy)).join(""),
	);
	copyMentionParts(
		event.clipboardData,
		parts.map((part) => (typeof part === "string" ? part : part.mention)),
	);
}

/**
 * Whether `chip` only starts the block the selection ends in (Chrome's triple-click ends its range in the next block,
 * just past a chip starting it, which the browser's own copy leaves out): the range ending in the chip's block, nothing
 * of it after the chip nor before it in the block, and the range starting outside that block. A selection dragged to
 * just past a chip that starts a block reads the same, and copies without it.
 */
function startsNextBlock(chip: HTMLElement, range: Range): boolean {
	if (chip.contains(range.endContainer)) return false;
	const block = blockOf(chip);
	if (!block.contains(range.endContainer) || block.contains(range.startContainer)) return false;
	const after = document.createRange();
	after.setStartAfter(chip);
	after.setEnd(range.endContainer, range.endOffset);
	if (after.toString() !== "") return false;
	const before = document.createRange();
	before.setStart(block, 0);
	before.setEndBefore(chip);
	return before.toString().trim() === "";
}

/** The nearest element around `chip` that isn't laid out inline: its paragraph, list item or cell. */
function blockOf(chip: HTMLElement): HTMLElement {
	let at = chip.parentElement;
	while (at !== null && getComputedStyle(at).display.startsWith("inline")) at = at.parentElement;
	return at ?? chip;
}

/**
 * The selection's words and `chips`, in order: its text read once, each chip standing aside for it (`standAside`), its
 * marker then its copy; the page, its scroll positions and the selection put back as they were, a backward selection
 * still backward.
 */
function copiedParts(chips: readonly HTMLElement[], range: Range, selection: Selection): (string | CopiedChip)[] {
	const { anchorNode, anchorOffset, focusNode, focusOffset } = selection;
	// An end inside a chip (a selection started on its words) moves to the chip's edge: a hidden chip's words are no
	// place to read from.
	const inside = chips.some((chip) => chip.contains(range.startContainer) || chip.contains(range.endContainer));
	const scrolled = scrollsAround(chips);
	// Fresh for each copy: text that happens to hold a marker's characters is never read as a chip.
	const key = crypto.randomUUID().slice(0, 8);
	const putBack: (() => void)[] = [];
	let text: string;
	try {
		if (inside) {
			const wide = widened(range, chips);
			selection.removeAllRanges();
			selection.addRange(wide);
		}
		for (const [at, chip] of chips.entries()) putBack.push(standAside(chip, `\uE000${key}:${at}\uE001`));
		text = selection.toString();
	} finally {
		for (const back of putBack) back();
		for (const [element, [top, left]] of scrolled) element.scrollTo({ top, left, behavior: "instant" });
		if (inside && anchorNode !== null && focusNode !== null)
			selection.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset);
	}
	const parts: (string | CopiedChip)[] = [];
	// `split` with a capturing group: words at even places, a chip's index at odd ones. Every chip found is a sent
	// chip, kept as it mounted (`keepChip`).
	for (const [at, piece] of text.split(new RegExp(`\uE000${key}:(\\d+)\uE001`)).entries())
		if (at % 2 === 1) parts.push(copies.get(chips[Number(piece)]!)!);
		else if (piece !== "") parts.push(piece);
	return parts;
}

/** The scroll positions of the elements around `chips` and of the document, to put back after the read. */
function scrollsAround(chips: readonly HTMLElement[]): Map<Element, readonly [number, number]> {
	const scrolled = new Map<Element, readonly [number, number]>();
	const keep = (element: Element) => {
		if (!scrolled.has(element)) scrolled.set(element, [element.scrollTop, element.scrollLeft]);
	};
	for (const chip of chips)
		for (let at = chip.parentElement; at !== null && !scrolled.has(at); at = at.parentElement) keep(at);
	if (document.scrollingElement !== null) keep(document.scrollingElement);
	return scrolled;
}

/** `range` with an end inside one of `chips` moved to that chip's outer edge. */
function widened(range: Range, chips: readonly HTMLElement[]): Range {
	const wide = range.cloneRange();
	const start = chips.find((chip) => chip.contains(range.startContainer));
	const end = chips.find((chip) => chip.contains(range.endContainer));
	if (start !== undefined) wide.setStartBefore(start);
	if (end !== undefined) wide.setEndAfter(end);
	return wide;
}

/** Hides `chip` and puts `marker` beside it as selectable words; the answer puts it back as it was. */
function standAside(chip: HTMLElement, marker: string): () => void {
	const words = document.createElement("span");
	words.textContent = marker;
	// Selectable wherever the chip sits (Safari takes the prefixed property).
	words.style.setProperty("-webkit-user-select", "text");
	words.style.setProperty("user-select", "text");
	chip.before(words);
	const display = chip.style.display;
	chip.style.display = "none";
	return () => {
		words.remove();
		chip.style.display = display;
	};
}
