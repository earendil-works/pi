// The host's values as CSS custom properties on `:root`, named after the environment variables they stand in for
// (`--safe-area-inset-*`, `--titlebar-area-*`): no app's web view reports safe areas or a titlebar area itself. Beside
// them `--host-bridge: on` says the page is in a host's window, for a look only a browser's page has (a style query:
// `@container style(--host-bridge: on)`).
// A reload of the plugin leaves them for the next code's `hello`, so the layout does not jump; a removal takes them
// off.
//
// A property changed on `:root` makes the engine resolve the style of every element again, as each inherits it: on
// p4's page that is most of a frame's time. The titlebar area's width changes with each frame of a live resize, so
// where the host gives the area's right inset, the width is an expression of the viewport's width
// (`calc(100vw - x - inset)`), which keeps its text while the window resizes and only the elements using it follow.

import type { Values } from "./spec/schemas.ts";

/** The CSS properties, each with its value in the host's values. */
const PROPERTIES: ReadonlyArray<readonly [string, (values: Values) => string]> = [
	["--safe-area-inset-top", (values) => `${values.insets.top}px`],
	["--safe-area-inset-right", (values) => `${values.insets.right}px`],
	["--safe-area-inset-bottom", (values) => `${values.insets.bottom}px`],
	["--safe-area-inset-left", (values) => `${values.insets.left}px`],
	["--titlebar-area-x", (values) => `${values.titlebarArea.x}px`],
	["--titlebar-area-y", (values) => `${values.titlebarArea.y}px`],
	["--titlebar-area-width", titlebarAreaWidth],
	["--titlebar-area-height", (values) => `${values.titlebarArea.height}px`],
	["--host-bridge", () => "on"],
];

/** Sets the properties to `values`; one whose text stays the same changes nothing on the page. */
export function applySafeAreas(values: Values): void {
	const style = document.documentElement.style;
	for (const [name, value] of PROPERTIES) style.setProperty(name, value(values));
}

/** Takes the properties off the page, which is laid out as in a browser again. */
export function removeSafeAreas(): void {
	const style = document.documentElement.style;
	for (const [name] of PROPERTIES) style.removeProperty(name);
}

/** The titlebar area's width: from the viewport's where the host gives the area's right inset, else as given. */
function titlebarAreaWidth(values: Values): string {
	const area = values.titlebarArea;
	if (values.titlebarAreaInsetRight === undefined) return `${area.width}px`;
	return `calc(100vw - ${area.x}px - ${values.titlebarAreaInsetRight}px)`;
}
