// What a provider calls once someone proved who they are (`SignInFlow`): an identity to a person, a sign-in issued.
// A provider's group set of a person is replaced only here: "changes only through the provider" by construction.
// A sign-in is revoked again if a removal took the person meanwhile: a removal ends the sign-ins it sees after its
// commit and the flow checks after issuing, so none outlives both.

import {
	and,
	type Ctx,
	eq,
	type FacetHost,
	inArray,
	PersonId,
	type PiRoamPrincipal,
	query,
	type SignInId,
	str,
	type Tx,
} from "@earendil-works/pi-roam/v1";
import { People } from "@earendil-works/pi-roam/v1/server";
import { SignInFlow, SignIns } from "./contract.server.ts";
import { nameIssued } from "./names.ts";
import { signInPlugin } from "./plugin.ts";

/**
 * One row per identity: the provider, the subject it proved, the person it is, and a person's identities by
 * `by_person`. One whose person a removal took counts as unknown at its next completion (its row replaced).
 */
export const Identities = signInPlugin.table("identities", {
	version: 1,
	columns: { provider: str(), subject: str(), person: PersonId },
	key: ["provider", "subject"],
	indexes: { by_person: ["person", "provider", "subject"] },
});

/**
 * Provider `provider`'s source, a named source of the sign-in plugin's (`plugin/pi.sign-in/<provider>`): who made the
 * people it signs in first, and the groups it puts them in.
 */
function providerSource(provider: string) {
	return { kind: "plugin", plugin: signInPlugin.name, name: provider } as const;
}

/** How many sign-ins one read of an identity's takes; read whole, page after page. */
const PAGE = 100;

/** Serves `SignInFlow` on `host`. */
export function serveFlow(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(SignInFlow, (_params, self) => {
		const identities = self.table(Identities);
		const signIns = self.get(SignIns, {});
		const people = self.get(People, {});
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
		const personsOf = async (tx: Tx, provider: string, subjects: readonly string[]) => {
			const mapped = new Map<string, PersonId>();
			for await (const { subject, person } of tx.rows(
				identities,
				query(Identities).where((r) => and(eq(r.provider, provider), inArray(r.subject, subjects))),
			)) {
				mapped.set(subject, person);
			}
			return mapped;
		};
		const personOf = async (provider: string, subject: string, ctx: Ctx<PiRoamPrincipal>) =>
			self.tx(async (tx) => (await tx.get(identities, { provider, subject }))?.person, ctx);
		return {
			identities: self.queries(
				identities,
				{ map: ({ provider, subject, person }) => ({ provider, subject, person }) },
				{
					// The key, one provider's range.
					ofProvider: ({ provider }: { provider: string }) =>
						query(Identities)
							.where((r) => eq(r.provider, provider))
							.orderBy((r) => r.subject, "asc"),
					// `by_person`, one person's range.
					ofPerson: ({ person }: { person: PersonId }) =>
						query(Identities)
							.where((r) => eq(r.person, person))
							.orderBy((r) => r.provider, "asc")
							.orderBy((r) => r.subject, "asc"),
				},
			),
			complete: ({ provider, subject, name, makes, groups, label, kind }, ctx) =>
				one(`${provider}\n${subject}`, async () => {
					const mapped = await personOf(provider, subject, ctx);
					// An identity whose person is gone (a removal took them) is unknown again.
					const row = mapped === undefined ? null : await people.named({ person: mapped }, ctx);
					let person: { readonly person: PersonId; readonly name: string };
					if (row !== null) person = row;
					else {
						if (makes === "none") return { kind: "refused" as const, reason: "unknown" as const };
						const made = await people.createPerson({ name, madeBy: providerSource(provider) }, ctx);
						await self.tx(async (tx) => {
							tx.put(identities, { provider, subject, person: made });
							return null;
						}, ctx);
						person = { person: made, name };
					}
					if (groups !== undefined) {
						await people.setSourceGroups(
							{ source: providerSource(provider), person: person.person, groups: [...groups] },
							ctx,
						);
					}
					const issued = await signIns.issue({ ...person, provider, subject, label, kind }, ctx);
					// A removal since the read above (or since the person was made): its sign-outs (`revokeOf`) may
					// have run before this sign-in existed, so it is ended here.
					const now = () => people.named({ person: person.person }, ctx);
					if ((await nameIssued(person.name, now, signIns, ctx)) === null) {
						await signIns.revoke({ person: person.person, signIn: issued.signIn }, ctx);
						return { kind: "refused" as const, reason: "removed" as const };
					}
					return { kind: "signed-in" as const, person: person.person, issued };
				}),
			personOf: async ({ provider, subject }, ctx) => {
				const mapped = await personOf(provider, subject, ctx);
				// An identity whose person is gone counts as unknown, as at its next completion.
				return mapped === undefined ? null : ((await people.named({ person: mapped }, ctx))?.person ?? null);
			},
			identify: async ({ provider, subject, person }, ctx) => {
				await self.tx(async (tx) => {
					tx.put(identities, { provider, subject, person });
					return null;
				}, ctx);
				return null;
			},
			syncPeople: async ({ source, exclude, members }, ctx) => {
				const { provider } = source;
				const subjects = members.map(({ subject }) => subject);
				const before = await self.tx((tx) => personsOf(tx, provider, subjects), ctx);
				const enrolled = await people.syncPluginPeople(
					{
						source,
						...(exclude === undefined ? {} : { exclude }),
						members: members.map((member) => {
							const person = before.get(member.subject);
							return person === undefined ? member : { ...member, person };
						}),
					},
					ctx,
				);
				const changed = enrolled.filter(({ subject, person }) => before.get(subject) !== person);
				if (changed.length === 0) return null;
				return self.tx(async (tx) => {
					const current = await personsOf(
						tx,
						provider,
						changed.map(({ subject }) => subject),
					);
					for (const { subject, person } of changed) {
						// A sign-in may have associated this subject while the roster was being applied.
						if (current.get(subject) === before.get(subject)) tx.put(identities, { provider, subject, person });
					}
					return null;
				}, ctx);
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
