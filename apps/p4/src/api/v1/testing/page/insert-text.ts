// Text written into an editable element on a page stand-in as a browser writes an input method's commit or a dictation
// (DevTools' `Input.insertText`, the browser driver's `type`): one `beforeinput` and one `input` of type `insertText`
// carrying the whole text, no key events. Testing Library's `user.keyboard` types a key at a time, which an editor reads
// differently: a list answering a prefix of the text (`@Le`) makes a chip at the next space. Where the editor lets the
// input through (a caret in its text) the text goes into the DOM at the selection, as the browser puts it there; where it
// takes the input itself (`preventDefault`, a caret beside a chip) it does not.

/** Writes `text` at `element`'s selection in one input, as a browser's `Input.insertText` does. */
export function insertText(element: HTMLElement, text: string): void {
	const document = element.ownerDocument;
	const InputEvent = document.defaultView!.InputEvent;
	const init = { inputType: "insertText", data: text, bubbles: true, cancelable: true, composed: true };
	if (!element.dispatchEvent(new InputEvent("beforeinput", init))) return;
	const selection = document.getSelection()!;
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
