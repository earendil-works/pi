// The text a person selected, as `SelectionMenu` reads it: whether it lies in an area, what it says, where it is.
// Plain DOM: the menu and the bar read it the same way.

/**
 * A piece of selected text: prose as it reads (its blocks a line or a blank line apart, its spaces as they show), or
 * the selected part of a code block as it is (every line, space and blank line), with the block's language.
 */
export type SelectedPart = {
	readonly text: string;
	readonly code?: { readonly language: string | undefined } | undefined;
};

/**
 * The part of a selection that is in an area: its range there; its text as the reader sees it, in pieces of prose and
 * code (`parts`) and as one (`text`: the pieces a blank line apart); and its markup (as the browser's Copy gives it).
 */
export type AreaSelection = {
	readonly area: Element;
	readonly range: Range;
	readonly parts: readonly SelectedPart[];
	readonly text: string;
	readonly html: string;
};

/**
 * What is selected in `area`, or `undefined` where nothing is, or where the selection holds text outside `area` too.
 * A selection whose part outside is blank counts as in it, cut at the area's edge: a triple click on a last paragraph
 * selects up to the start of what follows. One range only (Firefox can select several).
 */
export function selectionIn(area: Element, selection: Selection): AreaSelection | undefined {
	if (selection.isCollapsed || selection.rangeCount !== 1) return undefined;
	const selected = selection.getRangeAt(0);
	if (!selected.intersectsNode(area)) return undefined;
	const range = area.ownerDocument.createRange();
	range.selectNodeContents(area);
	if (selected.compareBoundaryPoints(Range.START_TO_START, range) > 0)
		range.setStart(selected.startContainer, selected.startOffset);
	if (selected.compareBoundaryPoints(Range.END_TO_END, range) < 0)
		range.setEnd(selected.endContainer, selected.endOffset);
	if (selected.toString().trim() !== range.toString().trim()) return undefined;
	const content = selectedContent(area, range);
	const parts = partsOf(content);
	if (parts.length === 0) return undefined;
	const text = parts.map((part) => part.text).join("\n\n");
	return { area, range, parts, text, html: content.innerHTML };
}

/** What is in the page's markup for its own controls and assistive technology, not for what it says. */
const NOT_CONTENT = [
	"button, input, select, textarea, script, style, template",
	"[hidden], [aria-hidden='true'], [role='status'], [aria-live]",
].join(", ");

/**
 * What `range` holds in `area`, as a rich text editor takes a paste of it: in the elements around it up to the area
 * (part of a bold phrase is bold, of a code block code), without the page's controls and what is there for assistive
 * technology (a code block's copy button, its live region), and without the page's classes and styles, which mean
 * nothing elsewhere. In an element of its own, which nothing shows.
 */
function selectedContent(area: Element, range: Range): Element {
	let content: Node = range.cloneContents();
	const common = range.commonAncestorContainer;
	for (let at = common instanceof Element ? common : common.parentElement; at && at !== area; at = at.parentElement) {
		const wrapper = at.cloneNode(false);
		wrapper.appendChild(content);
		content = wrapper;
	}
	const holder = area.ownerDocument.createElement("div");
	holder.appendChild(content);
	for (const element of holder.querySelectorAll(NOT_CONTENT)) element.remove();
	for (const element of holder.querySelectorAll("[class], [style]")) {
		element.removeAttribute("class");
		element.removeAttribute("style");
	}
	return holder;
}

/** Blocks and the line breaks they stand apart by, as the browser reads text out of a page (`innerText`). */
const BLOCK_BREAKS: Readonly<Record<string, number>> = {
	P: 2,
	H1: 2,
	H2: 2,
	H3: 2,
	H4: 2,
	H5: 2,
	H6: 2,
	BLOCKQUOTE: 2,
	TABLE: 2,
	HR: 2,
	UL: 1,
	OL: 1,
	LI: 1,
	DIV: 1,
	TR: 1,
};

/**
 * The text of what was selected, in pieces of prose and code. Read the way the browser reads text out of a page
 * (`innerText`: blocks a line or a blank line apart, runs of spaces as one, table cells a tab apart, none of the
 * markup), the same in every browser, which their own (`Selection.toString()`) is not: Safari keeps paragraphs one
 * line apart, Firefox indents list items. A code block is a piece of its own, as it is.
 */
function partsOf(content: Element): SelectedPart[] {
	const parts: SelectedPart[] = [];
	let prose = "";
	// The line breaks owed before what comes next, by the blocks that ended or begin.
	let owed = 0;
	const write = (words: string): void => {
		let next = words;
		if (prose && owed) {
			const ending = prose.match(/\n*$/)?.[0].length ?? 0;
			prose = prose.replace(/ +$/, "") + "\n".repeat(Math.max(0, owed - ending));
		}
		owed = 0;
		if (prose === "" || /[\n\t ]$/.test(prose)) next = next.replace(/^ +/, "");
		prose += next;
	};
	const endProse = (): void => {
		const text = prose.replace(/ +$/gm, "").trim();
		if (text) parts.push({ text });
		prose = "";
		owed = 0;
	};
	const visit = (node: Node): void => {
		if (node.nodeType === Node.TEXT_NODE) {
			write((node.textContent ?? "").replace(/\s+/g, " "));
			return;
		}
		if (!(node instanceof Element)) return;
		if (node.tagName === "BR") {
			write("\n");
			return;
		}
		if (node.tagName === "PRE") {
			endProse();
			const code = (node.textContent ?? "").replace(/\n$/, "");
			if (code.trim())
				parts.push({ text: code, code: { language: node.getAttribute("data-language") ?? undefined } });
			return;
		}
		if ((node.tagName === "TD" || node.tagName === "TH") && node.previousElementSibling) write("\t");
		const breaks = BLOCK_BREAKS[node.tagName] ?? 0;
		owed = Math.max(owed, breaks);
		for (const child of node.childNodes) visit(child);
		owed = Math.max(owed, breaks);
	};
	visit(content);
	endProse();
	return parts;
}

/** What is selected in the one of `areas` that holds the selection (`selectionIn`). */
export function selectionInAny(areas: Iterable<Element>, selection: Selection): AreaSelection | undefined {
	for (const area of areas) {
		const found = selectionIn(area, selection);
		if (found) return found;
	}
	return undefined;
}

/**
 * The boxes of the text `range` holds (client coordinates), line by line: those of its text only. The range's own
 * (`Range.getClientRects()`) hold the whole box of each element it holds whole, as wide as the column for a paragraph.
 */
function textRects(range: Range): DOMRect[] {
	const rects: DOMRect[] = [];
	const root = range.commonAncestorContainer;
	const walker = root.ownerDocument?.createTreeWalker(root, NodeFilter.SHOW_TEXT);
	if (!walker) return rects;
	const part = root.ownerDocument?.createRange();
	for (
		let node: Node | null = root.nodeType === Node.TEXT_NODE ? root : walker.nextNode();
		node;
		node = walker.nextNode()
	) {
		if (!part || !range.intersectsNode(node)) continue;
		const length = node.textContent?.length ?? 0;
		part.setStart(node, node === range.startContainer ? range.startOffset : 0);
		part.setEnd(node, node === range.endContainer ? range.endOffset : length);
		for (const rect of part.getClientRects()) if (rect.width > 0 && rect.height > 0) rects.push(rect);
		if (node === root) break;
	}
	return rects;
}

/** Whether the point (client coordinates) is on the selected text: on its letters' boxes, not beside them. */
export function isOnSelection(selection: Selection, x: number, y: number): boolean {
	if (selection.isCollapsed || selection.rangeCount === 0) return false;
	return textRects(selection.getRangeAt(0)).some(
		(rect) => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom,
	);
}

/** The box of the last line of text a range holds (client coordinates), where its selection ends. */
export const lastLine = (range: Range): DOMRect | undefined => textRects(range).at(-1);

/**
 * Selects `range` again where the selection is no longer it (WebKit drops the selection when an element outside it
 * takes the focus), and while what it selects is on the page.
 */
export function reselect(range: Range): void {
	const selection = range.startContainer.ownerDocument?.getSelection();
	if (!selection || !range.startContainer.isConnected || !range.endContainer.isConnected) return;
	if (selection.rangeCount === 1) {
		const current = selection.getRangeAt(0);
		if (
			current.compareBoundaryPoints(Range.START_TO_START, range) === 0 &&
			current.compareBoundaryPoints(Range.END_TO_END, range) === 0
		)
			return;
	}
	selection.removeAllRanges();
	selection.addRange(range);
}
