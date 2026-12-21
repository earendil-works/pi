// The agents probe on the server: `SessionAccess` served from the answers a test set (the probe's `ProbeAgents`,
// through
// `letIn` and `shut` of `test/support.ts`), so the route to session workers admits whom a test names, for any session
// id, without the things and sessions plugins. A test loads it in the sessions plugin's place (`leaveOut:
// ["sessions"]`: one plugin serves `SessionAccess`).

import { defineFacet, forbidden } from "@earendil-works/pi-roam/v1";
import { SessionAccess } from "@earendil-works/pi-roam/v1/server";
import type { AgentThingId } from "@earendil-works/pi-roam/v1/sessions";
import { ProbeAgents } from "../probe/contract.ts";

export default defineFacet((host) => {
	host.serve(SessionAccess, ({ session, callerKey }, principal, self) => {
		// Asked by the route's admission (the server), as the sessions plugin's answer is.
		if (principal.kind !== "server") throw forbidden("agents probe: the server asks");
		const rows = self.liveQuery(self.get(ProbeAgents, {}).answers.one, { session, callerKey }, { first: 1 });
		return {
			answer: self.derive([rows], ([{ rows: found }]) =>
				found[0] === undefined
					? null
					: { agentThing: `agent-of-${session}` as AgentThingId, ticks: found[0].ticks },
			),
		};
	});
});
