// The sessions plugin's contract for worker facets (`@earendil-works/p4/v1/worker/sessions`): the session's agent thing
// as its agents hold it (`SessionAgent`), a tool's location input resolved as `session__edit` resolves it
// (`PlaceInput`, `placeOf`), and a Stop as p4 makes it (`stopConversation`, counted in `StopsDoc`).

import type { Reference } from "@earendil-works/p4/v1";
import type { AgentKind } from "./contract.ts";
import { sessionsPlugin } from "./plugin.ts";

export { PlaceInput, placeOf } from "./place.ts";
export { StopsDoc, stopConversation } from "./stop.ts";
