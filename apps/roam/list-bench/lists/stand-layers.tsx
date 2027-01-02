// `stand` with each row a layer of its own: Safari scrolls, and what a throw gets to is painted before. For the iPhone, where no
// page can take the scroll without losing its feel.

import type { ListPlug } from "../plug.ts";
import { mountedList, withoutReact } from "../without-react.tsx";
import { stand } from "./stand.tsx";

export default {
	about: "stand, and each row in the page is a layer of its own, painted before it comes into view",
	List: withoutReact(stand({ rest: 4, lead: 400, ahead: 10, behind: 1, held: false, layers: true })),
	following: () => mountedList()?.following?.() ?? false,
	layers: () => document.querySelectorAll('[data-transcript-scroller] [style*="will-change"]').length,
} satisfies ListPlug;
