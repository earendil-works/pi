// Whether the list holds rows above the ones it draws (`plain-list.tsx`: a conversation opens with its newest rows and
// draws more a step at a time): the top edge, always drawn, then says there is more, not where the conversation starts.

import { createContext } from "react";

/** Whether rows above the drawn ones wait to be drawn; false outside a list. */
export const RowsAbove = createContext(false);
