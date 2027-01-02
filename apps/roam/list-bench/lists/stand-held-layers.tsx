// `stand-layers` with the wheel in the page's hands: each frame moves the list and draws its rows in one, so Safari's own scrolling
// never gets ahead to where nothing is. Fingers scroll as in `stand`.

import type { ListPlug } from "../plug.ts";
import { mountedList, withoutReact } from "../without-react.tsx";
import { stand } from "./stand.tsx";

export default {
	about: "stand-layers, and the page moves the list itself under a wheel or trackpad: no frame shows what isn't painted yet",
	List: withoutReact(stand({ rest: 2, stock: 10, lead: 150, ahead: 5, behind: 1, held: true, layers: true, group: 600 })),
	following: () => mountedList()?.following?.() ?? false,
} satisfies ListPlug;
