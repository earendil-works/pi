// The stand-in of a signed-in Pi's page (`../README.md`, "The fixture"): the real bridge (`../../signed-in.ts`) in a
// page laid out by the values as Pi Roam's is.

import { Device } from "../../device.ts";
import { SignedInBridge } from "../../signed-in.ts";
import { appChannel, hostTransport } from "../../transport.ts";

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

/** The route the stand-in's link goes to. */
const NEXT = "/stand-in/next";

const link = render();
const transport = hostTransport();
if (transport !== undefined) {
	const device = new Device();
	device.start();
	new SignedInBridge(
		transport,
		(base) => link.setAttribute("href", base === null ? NEXT : `${base}${NEXT}`),
		"system",
		appChannel() === undefined ? undefined : device,
	);
	// For a phone app's tests: they ask of the device what a plugin would (`window.__device.haptic("light")`).
	Object.assign(window, { __device: device });
}

/** The stand-in's content, and its values kept current as the bridge changes them; its link. */
function render(): HTMLAnchorElement {
	const root = document.getElementById("root")!;
	root.innerHTML = `
		<header class="bar"><button type="button" data-stand-in-control>Control</button><span>Pi stand-in</span></header>
		<main class="main">
			<pre data-stand-in-values></pre>
			<a href="${NEXT}" data-stand-in-link>Next route</a>
		</main>`;
	const shown = root.querySelector<HTMLElement>("[data-stand-in-values]")!;
	const show = () => {
		const style = document.documentElement.style;
		const values = Object.fromEntries(
			Object.entries(PROPERTIES).map(([name, property]) => [name, style.getPropertyValue(property)]),
		);
		shown.textContent = JSON.stringify(values, null, 1);
	};
	// A route of the page's own, as the base follows its links: a plain click a new history entry, no load; a click
	// with a modifier the browser's, at the link's `href`. The stand-in runs without the base, so it has its own.
	const link = root.querySelector<HTMLAnchorElement>("[data-stand-in-link]")!;
	link.addEventListener("click", (event) => {
		if (
			event.defaultPrevented ||
			event.button !== 0 ||
			event.metaKey ||
			event.ctrlKey ||
			event.shiftKey ||
			event.altKey
		)
			return;
		event.preventDefault();
		history.pushState(null, "", NEXT);
	});
	new MutationObserver(show).observe(document.documentElement, { attributeFilter: ["style"] });
	show();
	return link;
}
