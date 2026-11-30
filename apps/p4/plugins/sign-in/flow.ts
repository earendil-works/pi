// What a provider calls once someone proved who they are (`SignInFlow`, ERNDL-1272): an identity (provider, subject)
// maps to one person through `sign-in.identities` (one person may have many identities); a new subject makes a person
// (`makes: "person"`) or is refused (`"none"`); with `groups`, the provider's group set of that person is replaced
// (only here: "changes only through the provider" by construction); then a sign-in is issued, and revoked again if a
// removal took the person meanwhile (a removal ends the sign-ins it sees after its commit, the flow checks after
// issuing, so none outlives both).

import { type Ctx, defineTable, type FacetHost, type P4Principal, str } from "@earendil-works/p4/v1";

/** How many sign-ins one read of an identity's takes; read whole, page after page. */
const PAGE = 100;

import { ThingsStore } from "../things/contract.server.ts";
import { SignInFlow, SignIns } from "./contract.server.ts";

/**
 * One row per identity: the provider, the subject it proved, the person it is. One whose person a removal took counts as
 * unknown at its next completion (its row replaced).
 */
export const Identities = defineTable("sign-in.identities", {
	version: 1,
	columns: { provider: str(), subject: str(), person: str() },
	key: ["provider", "subject"],
});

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
					let person =
						mapped !== undefined && (await store.persons.one.page({ person: mapped }, 1, ctx)).items.length > 0
							? mapped
							: undefined;
					if (person === undefined) {
						if (makes === "none") return { kind: "refused" as const, reason: "unknown" as const };
						person = await store.createPerson({ name, madeBy: { kind: "provider", name: provider } }, ctx);
						await self.tx(async (tx) => {
							tx.put(identities, { provider, subject, person: person! });
							return null;
						}, ctx);
					}
					if (groups !== undefined) await store.setProviderGroups({ provider, person, groups: [...groups] }, ctx);
					const [row] = (await store.persons.one.page({ person }, 1, ctx)).items;
					if (row === undefined) return { kind: "refused" as const, reason: "removed" as const };
					const principal = { kind: "person", id: person, name: row.name } as const;
					const issued = await signIns.issue({ principal, provider, subject, label, kind }, ctx);
					// A removal between the read above and the issue: its sign-outs may have run before this sign-in existed.
					if ((await store.persons.one.page({ person }, 1, ctx)).items.length === 0) {
						await signIns.revoke({ person, id: issued.id }, ctx);
						return { kind: "refused" as const, reason: "removed" as const };
					}
					return { kind: "signed-in" as const, person, issued };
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
				const theirs: { id: string; person: string }[] = [];
				let after: string | undefined;
				do {
					const page = await signIns.rows.ofIdentity.page(
						{ provider, subject },
						PAGE,
						ctx,
						after === undefined ? {} : { after },
					);
					for (const { id, principal } of page.items)
						if (principal.kind === "person") theirs.push({ id, person: principal.id });
					after = page.next;
				} while (after !== undefined);
				for (const { id, person } of theirs) await signIns.revoke({ person, id }, ctx);
				return null;
			},
		};
	});
}
