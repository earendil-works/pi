// The sessions plugin's contract for worker facets (`@earendil-works/p4/v1/worker/sessions`): a tool's location input
// resolved as `session__edit` resolves it (`PlaceInput`, `placeOf`), and a Stop as p4 makes it (`stopConversation`,
// counted in `StopsDoc`).

export { PlaceInput, placeOf } from "./place.ts";
export { StopsDoc, stopConversation } from "./stop.ts";
