import { createContext } from "react";

/**
 * Where a popup held open in a part of the page that may be hidden goes instead of the page's end: an element of that
 * part (a view of the view grid), so the popup is hidden with it. A popup in a portal at the page's end shows wherever
 * its anchor is laid out, also when what the anchor is in is hidden (a view behind another tab), over what shows.
 */
export const PortalHome = createContext<HTMLElement | null>(null);
