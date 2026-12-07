// The host's values as CSS custom properties on `:root`, named after the environment variables they stand in for
// (`--safe-area-inset-*`, `--titlebar-area-*`): no app's web view reports safe areas or a titlebar area itself.
// A reload of the plugin leaves them for the next code's `hello`, so the layout does not jump; a removal takes them off.

import type { Values } from "./spec/schemas.ts";

/** The CSS properties, each with its value in the host's values. */
const PROPERTIES: ReadonlyArray<readonly [string, (values: Values) => number]> = [
	["--safe-area-inset-top", (values) => values.insets.top],
	["--safe-area-inset-right", (values) => values.insets.right],
	["--safe-area-inset-bottom", (values) => values.insets.bottom],
	["--safe-area-inset-left", (values) => values.insets.left],
	["--titlebar-area-x", (values) => values.titlebarArea.x],
	["--titlebar-area-y", (values) => values.titlebarArea.y],
	["--titlebar-area-width", (values) => values.titlebarArea.width],
	["--titlebar-area-height", (values) => values.titlebarArea.height],
];

/** Sets the properties to `values`. */
export function applySafeAreas(values: Values): void {
	const style = document.documentElement.style;
	for (const [name, value] of PROPERTIES) style.setProperty(name, `${value(values)}px`);
}

/** Takes the properties off the page, which is laid out as in a browser again. */
export function removeSafeAreas(): void {
	const style = document.documentElement.style;
	for (const [name] of PROPERTIES) style.removeProperty(name);
}
