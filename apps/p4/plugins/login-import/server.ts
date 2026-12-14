// The login import on the server (`LoginImport`, the owner's only): `find` reads the logins of the machine the server
// runs on (`sources.ts`: API keys in the login shell's environment, read through the shell environment plugin's
// `ShellEnv`, the server's own, and pi's auth.json) and answers the deduplicated rows (`found.ts`); the credentials
// stay in this object's memory, never in its state, a reply or a log, until `hold` turns the picked ones into the
// caller's finished sign-ins through Auth (`CredentialSignIns.hold`): a key from a variable with that
// variable as its source, its login following it (the providers plugin follows the variables of its logins from their
// commit on), one from auth.json as a copy; what `find` read is used once, once every pick is held (a hold failing
// halfway keeps it, so the card's retry finds it). The object lives while the page holds it (the card on screen), so
// what `find` read goes with the card. The page then makes each login with its attempt, as after any sign-in.

import { randomUUID } from "node:crypto";
import { defineFacet, type P4Principal } from "@earendil-works/p4/v1";
import { flowOf } from "@earendil-works/p4/v1/auth";
import {
	BUILT_IN_MODEL_PROVIDERS,
	BUILT_IN_PROVIDERS,
	type ProviderTypeId,
	providerTypeOf,
} from "@earendil-works/p4/v1/providers";
import { admitOwner } from "@earendil-works/p4/v1/server";
import { CredentialSignIns } from "@earendil-works/p4/v1/server/auth";
import { ShellEnv } from "@earendil-works/p4/v1/server/shell-env";
import { type Deduped, dedupe } from "./found.ts";
import { type Held, LoginImport } from "./own.ts";
import { readLogins } from "./sources.ts";

/** The providers' pi-ai ids, and each one's kind (`BUILT_IN_MODEL_PROVIDERS` is in `BUILT_IN_PROVIDERS`' order). */
const PROVIDER_TYPES = BUILT_IN_PROVIDERS.map(providerTypeOf);

export default defineFacet((host) => {
	host.serve(
		LoginImport,
		(_params, principal) => {
			// The last `find`'s id, rows and credentials.
			let kept: { readonly find: string; readonly found: Deduped } | undefined;
			return {
				find: async (_args, ctx) => {
					const shell = await ctx.get(ShellEnv, {});
					const found = dedupe(await readLogins(PROVIDER_TYPES, (names) => shell.read({ names }, ctx)));
					kept = { find: randomUUID(), found };
					return { find: kept.find, rows: [...found.rows] };
				},
				hold: async ({ find, rows }, ctx) => {
					// Picks of another find (an older one, another tab's) take nothing, and leave the latest as it is.
					const found = kept?.find === find ? kept.found : undefined;
					// Admitted by `admitOwner`: the caller is a person.
					const { person } = principal as Extract<P4Principal, { kind: "person" }>;
					const signIns = await ctx.get(CredentialSignIns, { person });
					const held: Held[] = [];
					for (const row of rows) {
						const picked = found?.rows.find((r) => r.row === row);
						const credential = found?.credentials.get(row);
						if (picked === undefined || credential === undefined) {
							held.push({ kind: "refused", row, reason: "gone" });
							continue;
						}
						const flow = flowOf(kindOf(picked.providerType));
						// The first place is the row's login: the login shell's variable it follows, else a copy.
						const first = picked.sources[0];
						const source =
							first?.kind === "shell" ? { kind: "env" as const, variable: first.variable } : undefined;
						held.push({ kind: "held", row, attempt: await signIns.hold({ flow, credential, source }, ctx) });
					}
					// Used once, once every pick is held: a hold that failed halfway leaves the find for a retry.
					if (found !== undefined && kept?.find === find) kept = undefined;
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
