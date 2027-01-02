// A control: the whole chat laid out from the start in the same scroller, nothing older to load, no logic but following the end.

import type { ListPlug } from "../plug.ts";
import { Stays } from "./stays.tsx";

export default { about: "Control: every row of the chat from the start, no logic", List: Stays, all: true } satisfies ListPlug;
