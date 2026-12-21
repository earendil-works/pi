// The machine picker's probe page (`plugins/environments/test/web.test.ts`; test code): the page's one slot showing
// what `useMachines` answers for workspace `?w=`, as JSON on `[data-machines]` (`none` while it answers nothing); its
// box kind (`contract.ts`, `server.ts`) gives the machines more names.

import { defineFacet, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { PageRoot } from "@earendil-works/pi-roam/v1/web/kit";

export default defineFacet((_host, self) => {
	self.contribute(PageRoot, MachinesProbe);
});

/** `useMachines` of the address's workspace. */
function MachinesProbe() {
	// The workspace comes in through the page's address: its id is made here.
	const machines = useMachines((new URLSearchParams(location.search).get("w") ?? "") as WorkspaceId);
	return <pre data-machines={machines.kind === "ready" ? JSON.stringify(machines.rows) : machines.kind} />;
}
