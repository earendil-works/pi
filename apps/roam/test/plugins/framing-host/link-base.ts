// The link base the framing host stand-in gives (`web.tsx`), and how a test changes it: its own module, so a test reads
// them without the page's API.

/** Where the stand-in host shows the Pi's pages at first: a link to a route of the page's own goes under it. */
export const LINK_BASE = "https://shell.test/pi/acme/p1";

/** The window event whose `detail` (a base, or `null`: none) the stand-in gives from then on. */
export const BASE_EVENT = "framing-host-base";

/** A page expression that changes the stand-in's link base to `base` (`null`: none). */
export function changeBase(base: string | null): string {
	return `dispatchEvent(new CustomEvent(${JSON.stringify(BASE_EVENT)}, { detail: ${JSON.stringify(base)} }))`;
}
