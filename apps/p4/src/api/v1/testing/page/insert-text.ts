// Text written into an editable element on a page stand-in as a browser writes an input method's commit or a dictation.
// One `beforeinput` and one `input` of type `insertText` carry the whole text, no key events: Testing Library's
// `user.keyboard` types a key at a time, which an editor reads differently (a list answering a prefix like `@Le` makes
// a chip at the next space). It doesn't click: it writes at the caret a click put in the element, and with none there
// it throws before anything happens (a browser's input method writes where the caret is: text typed at a caret
// elsewhere would land in another element while this one got the events).

/**
 * Writes `text` at the caret in `element` (a click put it there) in one input, as a browser's `Input.insertText` does;
 * throws, changing nothing, when the selection isn't in `element`.
 */
export function insertText(element: HTMLElement, text: string): void {
	const document = element.ownerDocument;
	const selection = document.getSelection();
	// The page's own state, not an argument's type: no caret (nothing was clicked) or one in another element.
	if (
		selection === null ||
		selection.rangeCount === 0 ||
		!element.contains(selection.getRangeAt(0).commonAncestorContainer)
	)
		throw new Error("insertText: no caret in the element (click it first: `await page.user.click(element)`)");
	const InputEvent = document.defaultView!.InputEvent;
	const init = { inputType: "insertText", data: text, bubbles: true, cancelable: true, composed: true };
	if (!element.dispatchEvent(new InputEvent("beforeinput", init))) return;
	const range = selection.getRangeAt(0);
	range.deleteContents();
	const at = range.startContainer;
	if (at.nodeType === at.TEXT_NODE) {
		// The text node the caret is in (`nodeType` says so: a Text node of the element's document).
		const node = at as Text;
		const offset = range.startOffset;
		node.insertData(offset, text);
		selection.collapse(node, offset + text.length);
	} else {
		const node = document.createTextNode(text);
		range.insertNode(node);
		selection.collapse(node, text.length);
	}
	element.dispatchEvent(new InputEvent("input", { ...init, cancelable: false }));
}
