// The server's side of `pi.page-errors` (`page-errors.ts`): a signed-in person's page's report of the errors it hit
// goes into the store (`page-errors-store.ts`) with who sent it. People only, every one of them: whether they are an
// owner is the admission's, read live from their row (`OwnerAccess`).

import {
	type Admission,
	allow,
	constant,
	defineFacet,
	deny,
	type Facet,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { callerKey, callerOfPrincipal, OwnerAccess } from "@earendil-works/pi-roam/v1/server";
import { PageErrors } from "./page-errors.ts";
import type { PageErrorsStore } from "./page-errors-store.ts";

/** The admissions: an owner's page, another person's, anyone else's (refused). */
const OWNER: Admission<{ owner: boolean }> = allow({ owner: true });
const PERSON: Admission<{ owner: boolean }> = allow({ owner: false });
const NOT_PERSON: Admission<never> = deny("pi-roam: only a person's page reports its errors");

/** The base's facet serving `PageErrors` into `store`. */
export function pageErrorsFacet(store: PageErrorsStore): Facet<PiRoamPrincipal> {
	return defineFacet((host) =>
		host.serve(
			PageErrors,
			(_params, principal, { owner }) => ({
				report: async (report, ctx) => {
					// Admitted people only (`admit`). The call's name: the object may be older than a rename.
					const name = ctx.principal?.kind === "person" ? ctx.principal.name : "";
					store.report({ by: callerOfPrincipal(principal), key: callerKey(principal), name, owner }, report);
					return null;
				},
			}),
			{
				admit: (_params, principal, self) => {
					if (principal.kind !== "person") return constant(NOT_PERSON);
					const access = self.get(OwnerAccess, { callerKey: callerKey(principal) });
					return self.derive([access.owner], ([owner]) => (owner ? OWNER : PERSON));
				},
			},
		),
	);
}
