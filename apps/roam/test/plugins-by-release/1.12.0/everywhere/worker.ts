// Written for 1.12.0 and never changed: a session's worker that asks for the session defaults, version 1.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import { AtWorker } from "./contract.ts";

export default defineFacet((host) => {
	host.serve(AtWorker, () => ({
		asked: async () => `${SessionDefaultsKind.name} ${SessionDefaultsKind.contract.version}`,
	}));
});
