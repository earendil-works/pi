// The shared stand-in of a Pi's page (ERNDL-1474, section 8), which every host's own tests load instead of a page of
// their own: the page side's real bridge (`../../page-bridge.ts`), built into `stand-in.js` by `build.ts`, in a page
// that renders content and lays itself out by the values the bridge applied, as p4's page does:
//
// - a top bar in the titlebar area (`--titlebar-area-*`), marked for dragging (`--app-region: drag`), with a button
//   `[data-stand-in-control]` at its start (a control: not a drag point);
// - below the top inset, the values as the page has them, as JSON in `[data-stand-in-values]` (read from the CSS
//   properties the bridge set: what a host's test asserts), and a link `[data-stand-in-link]` to another route of the
//   page (`/stand-in/next`, for the capability `route`).
//
// The bridge starts at once and says `hello`; the page renders in the same task, so its first contentful paint is the
// stand-in's content. Without a host (a browser tab) it is a plain page.

import { pageBridge } from "../../page-bridge.ts";

/** The CSS properties the bridge sets, by the names the values have in `[data-stand-in-values]`. */
const PROPERTIES = {
	insetTop: "--safe-area-inset-top",
	insetRight: "--safe-area-inset-right",
	insetBottom: "--safe-area-inset-bottom",
	insetLeft: "--safe-area-inset-left",
	titlebarX: "--titlebar-area-x",
	titlebarY: "--titlebar-area-y",
	titlebarWidth: "--titlebar-area-width",
	titlebarHeight: "--titlebar-area-height",
} as const;

// The stand-in renders no link of its own under a link base (its one link is a route of the page's, `links.ts`'s).
pageBridge(() => {});
render();

/** The stand-in's content, and its values kept current as the bridge changes them. */
function render(): void {
	const root = document.getElementById("root")!;
	root.innerHTML = `
		<header class="bar"><button type="button" data-stand-in-control>Control</button><span>Pi stand-in</span></header>
		<main class="main">
			<pre data-stand-in-values></pre>
			<a href="/stand-in/next" data-stand-in-link>Next route</a>
		</main>`;
	const shown = root.querySelector<HTMLElement>("[data-stand-in-values]")!;
	const show = () => {
		const style = document.documentElement.style;
		const values = Object.fromEntries(
			Object.entries(PROPERTIES).map(([name, property]) => [name, style.getPropertyValue(property)]),
		);
		shown.textContent = JSON.stringify(values, null, 1);
	};
	// A route of the page's own, as p4's history owner moves: a new history entry, no load (a click with a modifier is
	// the bridge's, `links.ts`).
	root.querySelector("[data-stand-in-link]")!.addEventListener("click", (event) => {
		const click = event as MouseEvent;
		if (click.defaultPrevented || click.button !== 0 || click.metaKey || click.ctrlKey || click.shiftKey) return;
		event.preventDefault();
		history.pushState(null, "", "/stand-in/next");
	});
	new MutationObserver(show).observe(document.documentElement, { attributeFilter: ["style"] });
	show();
}
