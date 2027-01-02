// v1.12.0's list as it was released (`git show v1.12.0`), its unchanged parts the app's.

import type { ListPlug } from "../plug.ts";
import { PlainList } from "./v1.12.0/plain-list.tsx";

export default {
	about: "v1.12.0's list as released: 30 rows, 10 more near the top; on its end before Safari 27, scroll anchoring from 27 on",
	tokens: "oklch",
	code: "spans",
	rows: "today",
	List: PlainList,
} satisfies ListPlug;
