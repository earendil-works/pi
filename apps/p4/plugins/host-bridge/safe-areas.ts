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
// same overlay object with the listeners page code added to it (the installation on the document says which, also when
// the page put its own in the navigator's place since). When the plugin is removed, or replaced by a code that cannot
// take the app's values over (another version of the bridge), both go: the page's own declarations are back, the
// overlay's listeners hear that its titlebar area went, and the browser's own overlay (or the page's own one it
// shadowed) is back in its place, unless the page put another there. The object keeps only data across codes: each code
// puts its own methods on it, so an earlier code is not kept alive by it.

import { BACKGROUND_CONTEXT, reportError } from "@earendil-works/p4/v1";
import { type Rect, sameRect, type Values } from "./bridge.ts";
import { hostBridgePlugin } from "./plugin.ts";

/** The CSS properties, each with its value in a page's safe areas. */
const PROPERTIES: ReadonlyArray<readonly [string, (areas: Values) => number]> = [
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
export function applySafeAreas(areas: Values, overlay: Overlay | undefined): void {
	const style = document.documentElement.style;
	const installation = installed() ?? install(style);
	for (const [name, value] of PROPERTIES) {
		// A declaration the page made since the last write is the one to give back (Astra, review round 12).
		const last = installation.last[name];
		if (last !== undefined) {
			const now = declaration(style, name);
			if (!isBridgeWrite(now, last)) installation.before[name] = now;
		}
		const text = `${value(areas)}px`;
		style.setProperty(name, text);
		installation.last[name] = text;
	}
	if (overlay !== undefined) moveOverlay(overlay, areas.titlebarArea);
}

/**
 * What codes of this plugin installed on the page, kept on the document under `INSTALLED` (the contract between codes,
 * as `DATA`: a changed shape needs a new key): the overlay they emulated, if they could, and the navigator's own
 * property it shadowed, if the page had one; for each CSS property the page's own inline declaration before (its value
 * and priority; the page's later one where it wrote over the bridge's since) and the value set last. A code takes over
 * the overlay installed, never one the page put on the navigator since, takes off only what one of them installed, and
 * gives the page back what it had (Opus and Astra, review rounds 9 to 12).
 */
type Installation = {
	overlay: Overlay | undefined;
	navigator: PropertyDescriptor | undefined;
	readonly before: Record<string, Declaration | undefined>;
	/** None before the first write. */
	readonly last: Partial<Record<string, string>>;
};

/** An inline declaration: its value (empty for an empty custom property) and its priority. */
type Declaration = { readonly value: string; readonly priority: string };

/**
 * `style`'s inline declaration of `name`, or `undefined` for none: an empty custom property reads as an empty value
 * too, so whether an empty one is there is the declaration block's to say (Astra, review round 13), and only then
 * (Astra, review round 14: walking the block for each property of each update cost far more).
 */
function declaration(style: CSSStyleDeclaration, name: string): Declaration | undefined {
	const value = style.getPropertyValue(name);
	if (value === "" && !Array.prototype.includes.call(style, name)) return undefined;
	return { value, priority: style.getPropertyPriority(name) };
}

/** Whether `now` is still the bridge's write of `last`: that value, with no priority. */
function isBridgeWrite(now: Declaration | undefined, last: string): boolean {
	return now !== undefined && now.value === last && now.priority === "";
}

/** The key of the page's `Installation`, in the page's global symbol registry (every plugin's): this plugin's name. */
const INSTALLED: unique symbol = Symbol.for(hostBridgePlugin.id("layout-v1"));

/** The page's installation, if a code of this plugin made one. */
function installed(): Installation | undefined {
	// Only this plugin's codes write it, in this shape (the key says the shape).
	return Reflect.get(document, INSTALLED) as Installation | undefined;
}

/** A new installation on the page, with its inline declarations of the properties as they are now (`style`'s). */
function install(style: CSSStyleDeclaration): Installation {
	const before = Object.fromEntries(PROPERTIES.map(([name]) => [name, declaration(style, name)]));
	const installation: Installation = { overlay: undefined, navigator: undefined, before, last: {} };
	Reflect.set(document, INSTALLED, installation);
	return installation;
}

/**
 * Takes this plugin's layout off the page, if a code of it installed one: each CSS property it still holds back to the
 * page's own declaration before (one the page changed since stays), and the overlay it emulated, whose listeners hear
 * that its titlebar area went (Astra, review round 8), the browser's own back in its place unless the page put another
 * there meanwhile.
 */
export function withdrawLayout(): void {
	const installation = installed();
	if (installation === undefined) return;
	Reflect.deleteProperty(document, INSTALLED);
	const style = document.documentElement.style;
	for (const [name] of PROPERTIES) {
		// A declaration the page changed since, also only its priority (Astra, review round 11), stays.
		const last = installation.last[name];
		if (last === undefined || !isBridgeWrite(declaration(style, name), last)) continue;
		const before = installation.before[name];
		if (before === undefined) style.removeProperty(name);
		// An empty custom property is one all the same (a `var()` fallback does not apply): a space keeps it there.
		else style.setProperty(name, before.value === "" ? " " : before.value, before.priority);
	}
	const overlay = installation.overlay;
	if (overlay === undefined) return;
	moveOverlay(overlay, { x: 0, y: 0, width: 0, height: 0 });
	// The emulated overlay shadows the browser's own, the navigator's prototype's, on the navigator itself, or the
	// page's own property there. A listener of the change just sent may have put another there: it stays.
	if (Object.getOwnPropertyDescriptor(navigator, "windowControlsOverlay")?.value !== overlay) return;
	if (installation.navigator === undefined) Reflect.deleteProperty(navigator, "windowControlsOverlay");
	else Object.defineProperty(navigator, "windowControlsOverlay", installation.navigator);
}

/** The emulated overlay: an event target with its titlebar area as data. */
export type Overlay = EventTarget & { readonly [DATA]: { rect: Rect } };

/**
 * The key of the overlay's data, the contract between codes of this plugin: an earlier code's overlay is taken over,
 * with its listeners. A changed shape of the data needs a new key.
 */
const DATA: unique symbol = Symbol.for(hostBridgePlugin.id("overlay-v1"));

/**
 * The page's emulated overlay, with this code's methods: the one an earlier code installed, or a new one in place of
 * the browser's (or the page's own). `undefined` when the page does not let it be replaced or taken over (reported; the
 * CSS properties still apply).
 */
export function emulateOverlay(): Overlay | undefined {
	const installation = installed() ?? install(document.documentElement.style);
	try {
		return takeOverlay(installation);
	} catch (error) {
		reportError("host-bridge: the page's windowControlsOverlay cannot be emulated", error, BACKGROUND_CONTEXT);
		return undefined;
	}
}

/** `emulateOverlay`'s work on `installation`; throws when the page's overlay (or an earlier code's) is frozen. */
function takeOverlay(installation: Installation): Overlay {
	let overlay = installation.overlay;
	if (overlay === undefined) {
		overlay = Object.assign(new EventTarget(), { [DATA]: { rect: { x: 0, y: 0, width: 0, height: 0 } } });
		const shadowed = Object.getOwnPropertyDescriptor(navigator, "windowControlsOverlay");
		// Configurable, as the browser's own is: a later code of the page may replace it again.
		Object.defineProperty(navigator, "windowControlsOverlay", { value: overlay, configurable: true });
		installation.overlay = overlay;
		installation.navigator = shadowed;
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
