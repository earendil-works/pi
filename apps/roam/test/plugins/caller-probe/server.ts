// The caller probe on the server (see `contract.ts`).

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { ServerCaller } from "./contract.ts";
import { callers } from "./own.ts";

export default defineFacet((host) => {
	host.serve(ServerCaller, () => callers());
});
