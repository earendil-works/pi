// An app's titlebar area in the chrome's page tests (ERNDL-1209): the host bridge's `--titlebar-area-*` (and
// `--safe-area-inset-top`) set on the root as the bridge sets them, the areas one per case the chrome's rules tell
// apart, a design token's length measured on the page, and whether an app fills the main area below the bar
// (ERNDL-1186). The rules are stated as relations to the area: what each app sends is that app's own test's.

import type { Browser } from "@earendil-works/pi-roam/v1/testing";
import { PAINTED } from "./page-tools.ts";

/** A titlebar area, as the host bridge sets it: CSS pixels of the viewport. */
export type Area = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };

/**
 * Titlebar areas an app `width` px wide might send, one per case the rules tell apart: a part reserved on the left (as
 * macOS's window buttons), one on the right (as Windows' caption buttons), an area lower than the bar's least height,
 * one with no height below the top (under an opaque full-screen bar), one with no height at the top (full screen with
 * the bar away). The values are arbitrary.
 */
export function titlebarAreas(width: number): readonly Area[] {
	return [
		{ x: 90, y: 0, width: width - 90, height: 52 },
		{ x: 0, y: 0, width: width - 150, height: 48 },
		{ x: 0, y: 0, width, height: 30 },
		{ x: 0, y: 70, width, height: 0 },
		{ x: 0, y: 0, width, height: 0 },
	];
}

/**
 * Sets the app's titlebar area on the root as the host bridge does (`--titlebar-area-*`, CSS pixels, and the top inset:
 * `insetTop`, else the area's bottom as the apps give it), or clears them (`undefined`: a browser), then lets two
 * frames pass.
 */
export async function setTitlebarArea(browser: Browser, area: Area | undefined, insetTop?: number): Promise<void> {
	const values: Record<string, number | undefined> = {
		"--titlebar-area-x": area?.x,
		"--titlebar-area-y": area?.y,
		"--titlebar-area-width": area?.width,
		"--titlebar-area-height": area?.height,
		"--safe-area-inset-top": area === undefined ? undefined : (insetTop ?? area.y + area.height),
	};
	const set = Object.entries(values).map(([name, value]) =>
		value === undefined
			? `style.removeProperty(${JSON.stringify(name)});`
			: `style.setProperty(${JSON.stringify(name)}, "${value}px");`,
	);
	await browser.evaluate(`(() => { const style = document.documentElement.style; ${set.join(" ")} })()`);
	await browser.evaluate(PAINTED);
}

/** A length design token's value in px, measured on a probe (tokens are in rem). */
export function token(browser: Browser, name: string): Promise<number> {
	return browser.evaluate<number>(
		`(() => {
			const probe = document.createElement("div");
			probe.style.blockSize = "var(${name})";
			document.body.append(probe);
			const px = probe.getBoundingClientRect().height;
			probe.remove();
			return px;
		})()`,
	);
}

/**
 * The script answering how far the main area scrolls and how far the end of `app`, an app filling the main area, falls
 * short of the main area's content end: both 0 where the app fills it (ERNDL-1186).
 */
export function fills(app: string): string {
	return `(() => {
		const main = document.querySelector("[data-frame] > main");
		const end = main.getBoundingClientRect().bottom - parseFloat(getComputedStyle(main).paddingBlockEnd);
		const app = document.querySelector(${JSON.stringify(app)}).getBoundingClientRect().bottom;
		return { scrolls: main.scrollHeight - main.clientHeight, gap: Math.round(end - app) };
	})()`;
}
