// Written for 1.12.0 and never changed: a session's worker that carries this release's Stop in its build, and stops the
// main conversation with it.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { emptyQueue, stopConversation } from "@earendil-works/pi-roam/v1/worker/sessions";
import { Stopper } from "./contract.ts";

export default defineFacet((host) => {
	host.serve(Stopper, (_params, _principal, self) => {
		const harness = self.registry(SessionHarness);
		const settings = self.registry(SessionSettings);
		return {
			stop: async (_args, ctx) => {
				const main = settings.value?.known === true ? settings.value.main : null;
				if (harness.value === undefined || main === null) return "no conversation";
				await stopConversation(harness.value, main, ctx);
				await emptyQueue(harness.value, main, ctx);
				return "stopped";
			},
		};
	});
});
