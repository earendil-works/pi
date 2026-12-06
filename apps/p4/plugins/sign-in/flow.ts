// What a provider calls once someone proved who they are (`SignInFlow`, ERNDL-1272): an identity (provider, subject)
// maps to one person through `@earendil-works/p4-sign-in.identities` (one person may have many identities); a new
// subject makes a person (`makes: "person"`) or is refused (`"none"`); with `groups`, the provider's group set of that
// person is replaced (only here: "changes only through the provider" by construction); then a sign-in is issued, and
// revoked again if a removal took the person meanwhile (a removal ends the sign-ins it sees after its commit, the flow
// checks after issuing, so none outlives both).

import { type Ctx, type FacetHost, type P4Principal, PersonId, type SignInId, str } from "@earendil-works/p4/v1";
import { ThingsStore } from "../things/contract.server.ts";
import { SignInFlow, SignIns } from "./contract.server.ts";
import { signInPlugin } from "./plugin.ts";

/**
 * One row per identity: the provider, the subject it proved, the person it is. One whose person a removal took counts
 * as unknown at its next completion (its row replaced).
 */
export const Identities = signInPlugin.table("identities", {
	version: 1,
	columns: { provider: str(), subject: str(), person: PersonId },
	key: ["provider", "subject"],
});

/** How many sign-ins one read of an identity's takes; read whole, page after page. */
const PAGE = 100;

/** Serves `SignInFlow` on `host`. */
export function serveFlow(host: FacetHost<P4Principal>): void {
	host.serve(SignInFlow, (_params, self) => {
		const identities = self.table(Identities);
		const signIns = self.get(SignIns, {});
		const store = self.get(ThingsStore, {});
		// One completion per identity at a time: two first sign-ins of one subject make one person.
		const completing = new Map<string, Promise<unknown>>();
		const one = <T>(key: string, run: () => Promise<T>): Promise<T> => {
			const before = completing.get(key) ?? Promise.resolve();
			const next = before.then(run, run);
			const settled = next.then(
				() => undefined,
				() => undefined,
			);
			completing.set(key, settled);
			void settled.then(() => completing.get(key) === settled && completing.delete(key));
			return next;
		};
		const personOf = async (provider: string, subject: string, ctx: Ctx<P4Principal>) =>
			self.tx(async (tx) => (await tx.get(identities, { provider, subject }))?.person, ctx);
		return {
			complete: ({ provider, subject, name, makes, groups, label, kind }, ctx) =>
				one(`${provider}\n${subject}`, async () => {
					const mapped = await personOf(provider, subject, ctx);
					// An identity whose person is gone (a removal took them) is unknown again.
					const [row] =
						mapped === undefined ? [] : (await store.persons.one.page({ person: mapped }, 1, ctx)).items;
					let person: { readonly person: PersonId; readonly name: string };
					if (row !== undefined) person = { person: row.person, name: row.name };
					else {
						if (makes === "none") return { kind: "refused" as const, reason: "unknown" as const };
						const made = await store.createPerson({ name, madeBy: { kind: "provider", name: provider } }, ctx);
						await self.tx(async (tx) => {
							tx.put(identities, { provider, subject, person: made });
							return null;
						}, ctx);
						person = { person: made, name };
					}
					if (groups !== undefined) {
						await store.setProviderGroups({ provider, person: person.person, groups: [...groups] }, ctx);
					}
					const issued = await signIns.issue({ ...person, provider, subject, label, kind }, ctx);
					// A removal since the read above (or since the person was made): its sign-outs (`revokeOf`) may
					// have run before this sign-in existed, so it is ended here.
					if ((await store.persons.one.page({ person: person.person }, 1, ctx)).items.length === 0) {
						await signIns.revoke({ person: person.person, signIn: issued.signIn }, ctx);
						return { kind: "refused" as const, reason: "removed" as const };
					}
					return { kind: "signed-in" as const, person: person.person, issued };
				}),
			identify: async ({ provider, subject, person }, ctx) => {
				await self.tx(async (tx) => {
					tx.put(identities, { provider, subject, person });
					return null;
				}, ctx);
				return null;
			},
			revokeIdentity: async ({ provider, subject }, ctx) => {
				// Read whole, page after page (an identity's sign-ins are its devices: few), then each revoked.
				const theirs: { signIn: SignInId; person: PersonId }[] = [];
				let after: string | undefined;
				do {
					const page = await signIns.rows.ofIdentity.page(
						{ provider, subject },
						PAGE,
						ctx,
						after === undefined ? {} : { after },
					);
					for (const { signIn, principal } of page.items)
						if (principal.kind === "person") theirs.push({ signIn, person: principal.person });
					after = page.next;
				} while (after !== undefined);
				for (const { signIn, person } of theirs) await signIns.revoke({ person, signIn }, ctx);
				return null;
			},
		};
	});
}
