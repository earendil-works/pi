// The safe areas applied to the page, the same way for every app: neither WebKit on macOS nor WebView2 on Windows
// reports any itself (`env(safe-area-inset-*)` stays 0, measured in the spikes of ERNDL-1084 and ERNDL-1085), and no
// web view implements the Window Controls Overlay for an app's window (WebView2's page has Chromium's own, never
// visible there), so the page sets them under the standard names (ERNDL-1084, "The page side owns the safe-area
// logic"):
//
// - CSS custom properties on `:root`, named after the environment variables they stand in for:
//   `--safe-area-inset-{top,right,bottom,left}` and `--titlebar-area-{x,y,width,height}`;
// - `navigator.windowControlsOverlay`, emulated: `visible`, `getTitlebarAreaRect()` and the `geometrychange` event
//   (not the `ongeometrychange` property).
//
// Nothing is removed when this plugin's code is replaced (an apply): the next code finds the same properties, and the
// same overlay object with the listeners page code added to it. When the plugin is removed, or replaced by a code that
// cannot take the app's values over (another version of the bridge), both go: the overlay's listeners hear that its
// titlebar area went, and the browser's own overlay is back in its place. The object keeps only data across codes: each
// code puts its own methods on it, so an earlier code is not kept alive by it.

import { BACKGROUND_CONTEXT, reportError } from "@earendil-works/p3/v1";
import { type Rect, type SafeAreas, sameRect } from "./bridge.ts";

/** The CSS properties, each with its value in a page's safe areas. */
const PROPERTIES: ReadonlyArray<readonly [string, (areas: SafeAreas) => number]> = [
	["--safe-area-inset-top", (areas) => areas.insets.top],
	["--safe-area-inset-right", (areas) => areas.insets.right],
	["--safe-area-inset-bottom", (areas) => areas.insets.bottom],
	["--safe-area-inset-left", (areas) => areas.insets.left],
	["--titlebar-area-x", (areas) => areas.titlebarArea.x],
	["--titlebar-area-y", (areas) => areas.titlebarArea.y],
	["--titlebar-area-width", (areas) => areas.titlebarArea.width],
	["--titlebar-area-height", (areas) => areas.titlebarArea.height],
];

/** Applies `areas` to the page: the CSS properties, and the titlebar area to `overlay` (none when it could not be). */
export function applySafeAreas(areas: SafeAreas, overlay: Overlay | undefined): void {
	const style = document.documentElement.style;
	for (const [name, value] of PROPERTIES) style.setProperty(name, `${value(areas)}px`);
	Reflect.set(document, INSTALLED, true);
	if (overlay !== undefined) moveOverlay(overlay, areas.titlebarArea);
}

/**
 * The mark of this plugin's layout on the page (its properties and its overlay), the contract between codes of this
 * plugin as `DATA`: a code takes off only a layout one of them installed, never the page's own properties (Astra,
 * review round 9).
 */
const INSTALLED: unique symbol = Symbol.for("p3.host-bridge.layout.v1");

/**
 * Takes this plugin's layout off the page, if a code of it installed one: the CSS properties, and the emulated overlay,
 * whose listeners hear that its titlebar area went (Astra, review round 8) before the browser's own is back in its
 * place.
 */
export function withdrawLayout(): void {
	if (Reflect.get(document, INSTALLED) !== true) return;
	Reflect.deleteProperty(document, INSTALLED);
	const style = document.documentElement.style;
	for (const [name] of PROPERTIES) style.removeProperty(name);
	const overlay = earlierOverlay();
	if (overlay === undefined) return;
	moveOverlay(overlay, { x: 0, y: 0, width: 0, height: 0 });
	// The browser's own overlay is the navigator's prototype's: the emulated one shadows it on the navigator itself.
	Reflect.deleteProperty(navigator, "windowControlsOverlay");
}

/** The overlay a code of this plugin emulated, if the page has one. */
function earlierOverlay(): Overlay | undefined {
	// What the page's global holds: the browser's own overlay, an earlier code's, or none.
	const existing = (navigator as { readonly windowControlsOverlay?: unknown }).windowControlsOverlay as
		| Partial<Overlay>
		| undefined;
	return existing?.[DATA] === undefined ? undefined : (existing as Overlay);
}

/** The emulated overlay: an event target with its titlebar area as data. */
export type Overlay = EventTarget & { readonly [DATA]: { rect: Rect } };

/**
 * The key of the overlay's data, the contract between codes of this plugin: an earlier code's overlay is taken over,
 * with its listeners. A changed shape of the data needs a new key.
 */
const DATA: unique symbol = Symbol.for("p3.host-bridge.overlay.v1");

/**
 * The page's emulated overlay, with this code's methods: an earlier code's, or a new one in place of the browser's.
 * `undefined` when the page does not let it be replaced or taken over (reported; the CSS properties still apply).
 */
export function emulateOverlay(): Overlay | undefined {
	try {
		return takeOverlay();
	} catch (error) {
		reportError("host-bridge: the page's windowControlsOverlay cannot be emulated", error, BACKGROUND_CONTEXT);
		return undefined;
	}
}

/** `emulateOverlay`'s work; throws when the page's overlay (or an earlier code's) is frozen. */
function takeOverlay(): Overlay {
	let overlay = earlierOverlay();
	if (overlay === undefined) {
		overlay = Object.assign(new EventTarget(), { [DATA]: { rect: { x: 0, y: 0, width: 0, height: 0 } } });
		// Configurable, as the browser's own is: a later code of the page may replace it again.
		Object.defineProperty(navigator, "windowControlsOverlay", { value: overlay, configurable: true });
	}
	Object.defineProperties(overlay, {
		visible: {
			get(this: Overlay) {
				return this[DATA].rect.height > 0;
			},
			configurable: true,
		},
		getTitlebarAreaRect: {
			value(this: Overlay) {
				return DOMRect.fromRect(this[DATA].rect);
			},
			configurable: true,
		},
	});
	return overlay;
}

/** Moves `overlay`'s titlebar area to `rect` and fires `geometrychange` if it moved. */
function moveOverlay(overlay: Overlay, rect: Rect): void {
	const data = overlay[DATA];
	if (sameRect(data.rect, rect)) return;
	data.rect = rect;
	const event = Object.assign(new Event("geometrychange"), {
		titlebarAreaRect: DOMRect.fromRect(data.rect),
		visible: data.rect.height > 0,
	});
	overlay.dispatchEvent(event);
}
