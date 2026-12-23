// One place's `Locate` refused in a component test's page, every other left open. `page.calls.refuseHolds` refuses a
// contract everywhere; a case saying that a failure at a thing's home never falls through to the session needs the
// session's own `Locate` to answer, or the broken rule would read as failed too.

import { Locate, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { REFUSED_HOLD } from "../src/api/v1/testing/in-page/page-calls.ts";

/** Refuses each new hold of `Locate` at `workspace` from now on, saying `words`: no failure of the case, as `refuseHolds`'. */
export function refuseLocateAt(page: ComponentPage, workspace: WorkspaceId, words: string): void {
	const hold = page.host.hold.bind(page.host);
	Object.assign(page.host, {
		hold: (...args: Parameters<typeof hold>) => {
			const params = args[1] as { readonly workspace?: string };
			if (args[0].name === Locate.name && params.workspace === workspace)
				throw Object.assign(new Error(words), { name: REFUSED_HOLD });
			return hold(...args);
		},
	});
}
