// Whether a plugin drew something in a row: then the row keeps all it holds, however far the reader is from it
// (`layered-rows.ts`). What a plugin draws may hold a state, a frame or a canvas that comes back empty, and an element it put
// into our row itself (many published plugins do: pictures under a message, a button beside a code block's own) has
// nobody who would put it back.

/** A mention's chip of a plugin's own type. Pi's types begin with `pi.`. */
const PLUGIN_CHIP = '[data-mention-type]:not([data-mention-type^="pi."])';

/** HTML of ours that React doesn't draw (`code-ahead.ts`). */
const OWN_HTML = "[data-code-piece]";

/** Whether anything in `element`, which React drew, is a plugin's. */
export function holdsPluginPart(element: HTMLElement): boolean {
	if (element.querySelector(PLUGIN_CHIP) !== null) return true;
	// React keeps each element's props on it, under one name per React: what has none there, somebody else made. Should the
	// name go one day, every element looks like a plugin's, and rows stay drawn.
	const props = Object.keys(element).find((key) => key.startsWith("__reactProps$"));
	return props === undefined || holdsOther(element, props);
}

function holdsOther(element: Element, props: string): boolean {
	for (const child of element.children) {
		if (!Object.hasOwn(child, props)) return true;
		// SAFETY: under that name lie the props React drew the element with.
		const { dangerouslySetInnerHTML } = (child as unknown as Record<string, { dangerouslySetInnerHTML?: unknown }>)[
			props
		]!;
		if (dangerouslySetInnerHTML === undefined && !child.matches(OWN_HTML) && holdsOther(child, props)) return true;
	}
	return false;
}
