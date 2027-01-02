// The list of the checkout the bench is built from (22547f5154: 1.13.0).

import { PlainList } from "../../plugins/transcript/list/plain-list.tsx";
import type { ListPlug } from "../plug.ts";

export default {
	about: "1.13.0's list: stands on the side that doesn't change, draws ahead at rest",
	tokens: "oklch",
	code: "spans",
	rows: "today",
	List: PlainList,
} satisfies ListPlug;
