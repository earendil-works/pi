// `stand` with its rows in layers of up to the height WebKit paints whole, and nothing painted beside them: Safari scrolls, and what a throw gets to is painted before. For the iPhone, where no
// page can take the scroll without losing its feel.

import type { ListPlug } from "../plug.ts";
import { mountedList, withoutReact } from "../without-react.tsx";
import { stand, WHOLE } from "./stand.tsx";

export default {
	about: "stand, its rows in groups, each a layer painted whole before it comes into view; the scroller paints nothing",
	List: withoutReact(stand({ rest: 2, stock: 10, lead: 400, ahead: 10, behind: 1, held: false, layers: true, group: WHOLE })),
	following: () => mountedList()?.following?.() ?? false,
	layers: () => document.querySelectorAll('[data-transcript-scroller] [style*="will-change"]').length,
} satisfies ListPlug;
