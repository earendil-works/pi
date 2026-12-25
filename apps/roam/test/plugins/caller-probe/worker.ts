// The caller probe on a session's worker (see `contract.ts`): whoever the route let reach the worker may ask.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { WorkerCaller } from "./contract.ts";
import { callers } from "./own.ts";

export default defineFacet((host) => {
	host.serve(WorkerCaller, () => callers());
});
