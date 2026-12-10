// The login import on the server (`LoginImport`, the owner's only): `find` reads the logins of the machine the server
// runs on (`sources.ts`) and answers the deduplicated rows (`found.ts`); the credentials stay in this object's memory,
// never in its state, a reply or a log, until `hold` turns the picked ones into the caller's finished sign-ins through
// the providers plugin (`CredentialSignIns.hold`). The object lives while the page holds it (the card on screen), so
// what `find` read goes with the card. The page then makes each login with its attempt, as after any sign-in.

import { defineFacet, type P4Principal } from "@earendil-works/p4/v1";
import {
	BUILT_IN_MODEL_PROVIDERS,
	BUILT_IN_PROVIDERS,
	flowOf,
	type ProviderTypeId,
	providerTypeOf,
} from "@earendil-works/p4/v1/providers";
import { admitOwner } from "@earendil-works/p4/v1/server";
import { CredentialSignIns } from "@earendil-works/p4/v1/server/providers";
import { type Held, LoginImport } from "./contract.ts";
import { type Deduped, dedupe } from "./found.ts";
import { readLogins } from "./sources.ts";

/** The providers' pi-ai ids, and each one's kind (`BUILT_IN_MODEL_PROVIDERS` is in `BUILT_IN_PROVIDERS`' order). */
const PROVIDER_TYPES = BUILT_IN_PROVIDERS.map(providerTypeOf);

export default defineFacet((host) => {
	host.serve(
		LoginImport,
		(_params, principal) => {
			// The last `find`'s rows and their credentials.
			let kept: Deduped | undefined;
			return {
				find: async () => {
					kept = dedupe(await readLogins(PROVIDER_TYPES));
					return [...kept.rows];
				},
				hold: async ({ rows }, ctx) => {
					const found = kept;
					// Used once: what was read goes now, picked or not.
					kept = undefined;
					// Admitted by `admitOwner`: the caller is a person.
					const { person } = principal as Extract<P4Principal, { kind: "person" }>;
					const signIns = await ctx.get(CredentialSignIns, { person });
					const held: Held[] = [];
					for (const row of rows) {
						const providerType = found?.rows.find((r) => r.row === row)?.providerType;
						const credential = found?.credentials.get(row);
						if (providerType === undefined || credential === undefined) {
							held.push({ kind: "refused", row, reason: "gone" });
							continue;
						}
						const flow = flowOf(kindOf(providerType));
						held.push({ kind: "held", row, attempt: await signIns.hold({ flow, credential }, ctx) });
					}
					return held;
				},
			};
		},
		{ admit: admitOwner },
	);
});

/** The built-in model provider kind of pi-ai provider `providerType` (one of `PROVIDER_TYPES`). */
function kindOf(providerType: ProviderTypeId): (typeof BUILT_IN_MODEL_PROVIDERS)[number] {
	// The rows' providers are `PROVIDER_TYPES`' own: `readLogins` reads no other.
	return BUILT_IN_MODEL_PROVIDERS[PROVIDER_TYPES.indexOf(providerType)]!;
}
