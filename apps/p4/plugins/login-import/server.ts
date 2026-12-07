// The login import on the server (`LoginImport`, the owner's only): `find` reads each machine the page names (its
// connection, the caller's machine rule checked first) and answers the deduplicated rows (`found.ts`); the credentials
// stay in this object's memory, never in its state, a reply or a log, until `hold` turns the picked ones into the
// caller's finished sign-ins through the providers plugin (`CredentialSignIns.hold`), or until `KEPT_MS` passes. The
// page then makes each login with its attempt, as after any sign-in.

import {
	BUILT_IN_MODEL_PROVIDERS,
	BUILT_IN_PROVIDERS,
	defineFacet,
	flowOf,
	type P4Principal,
	type ThingId,
	ThisDevice,
} from "@earendil-works/p4/v1";
import {
	admitOwner,
	CredentialSignIns,
	callerOfPrincipal,
	MachineConnections,
	machineAnswer,
	machineAvailable,
	OneThing,
	reachMachine,
	Things,
} from "@earendil-works/p4/v1/server";
import { type Held, LoginImport } from "./contract.ts";
import { type Candidate, type Deduped, dedupe } from "./found.ts";
import { readMachine } from "./sources.ts";

/** How long credentials `find` read wait for `hold`. */
const KEPT_MS = 10 * 60_000;

/** The providers' pi-ai ids, and each one's kind (`BUILT_IN_MODEL_PROVIDERS` is in `BUILT_IN_PROVIDERS`' order). */
const PROVIDER_TYPES: readonly string[] = BUILT_IN_PROVIDERS.map(({ providerType }) => providerType);

export default defineFacet((host) => {
	host.serve(
		LoginImport,
		(_params, principal, _admitted, self) => {
			const things = self.get(Things, {});
			const keep = self.registry(MachineConnections);
			const thisDevice = self.get(OneThing, { kind: ThisDevice.name });
			// The last `find`'s rows and their credentials, and when it read them.
			let kept: (Deduped & { readonly at: number }) | undefined;
			return {
				find: async ({ machines }, ctx) => {
					const pi = await things.pi({}, ctx);
					const caller = callerOfPrincipal(principal);
					const candidates: Candidate[] = [];
					const unreachable: ThingId[] = [];
					for (const machine of machines) {
						const answer = await machineAnswer(things, pi, machine, caller, ctx);
						if (!machineAvailable(caller, answer)) continue;
						const reached = await reachMachine(things, keep.value, pi, machine, ctx);
						if (reached === undefined) {
							unreachable.push(machine);
							continue;
						}
						candidates.push(...(await readMachine(reached.env, machine, PROVIDER_TYPES, ctx)));
					}
					const found = dedupe(candidates, thisDevice.thing.value, machines);
					kept = { ...found, at: Date.now() };
					return { rows: [...found.rows], unreachable };
				},
				hold: async ({ picks }, ctx) => {
					const found = kept !== undefined && Date.now() - kept.at < KEPT_MS ? kept : undefined;
					// Used once: what was read goes now, picked or not.
					kept = undefined;
					// Admitted by `admitOwner`: the caller is a person.
					const { person } = principal as Extract<P4Principal, { kind: "person" }>;
					const signIns = await ctx.get(CredentialSignIns, { person });
					const held: Held[] = [];
					for (const { row, option } of picks) {
						const providerType = found?.rows.find((r) => r.row === row)?.providerType;
						const credential = found?.credentials.get(row)?.get(option);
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
function kindOf(providerType: string): (typeof BUILT_IN_MODEL_PROVIDERS)[number] {
	// The rows' providers are `PROVIDER_TYPES`' own: `readMachine` reads no other.
	return BUILT_IN_MODEL_PROVIDERS[PROVIDER_TYPES.indexOf(providerType)]!;
}
