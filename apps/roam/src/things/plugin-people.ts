// Enrollment in a plugin's verified rosters, separate from the roles and identities of the people it enrolls.

import { and, eq, inArray, type PersonId, query, type Static, type Tx } from "@earendil-works/pi-roam/v1";
import type { Cleanup } from "./cleanup.ts";
import type { PluginPeopleSnapshot, PluginRosterScope } from "./contract.server.ts";
import { sourceKey } from "./contract.ts";
import { enrollmentSource, type PeopleTables, type PeopleWrites, PluginPeople } from "./people.ts";
import type { Changes } from "./tables.ts";

type EnrollmentTables = Pick<PeopleTables, "enrollments" | "owner" | "persons">;

/** Reconciles one roster in the same commit as its people. A failed fetch never reaches this write. */
export async function syncPluginPeople(
	tx: Tx,
	changes: Changes,
	tables: EnrollmentTables,
	people: PeopleWrites,
	cleanup: Cleanup,
	{ source, exclude, members }: Static<typeof PluginPeopleSnapshot>,
): Promise<{ subject: string; person: PersonId }[]> {
	const { enrollments, owner, persons } = tables;
	// The store makes the owner mark before reconciling any rosters.
	const machineOwner = (await tx.get(owner, { mark: "owner" }))!.person;
	const { plugin, provider, scope } = source;
	const madeBy = enrollmentSource(plugin);
	const maker = sourceKey(madeBy);
	const here = await enrolledIn(tx, tables, source);
	const enrolling = new Map<string, PersonId>();
	const retired = new Set<PersonId>();
	for (const member of members) {
		const { subject, name } = member;
		if (subject === exclude || enrolling.has(subject)) continue;
		const previous = here.get(subject);
		// An old remote owner sign-in could map this subject to the machine's owner. Keep its actual enrollment
		// instead, so that sign-in does not replace the enrolled person and take their grants with them.
		const mapped =
			member.person === undefined || member.person === machineOwner
				? undefined
				: await tx.get(persons, { person: member.person });
		const found = mapped ?? (await enrolledPerson(tx, tables, source, subject, previous, machineOwner));
		const person = found?.person ?? (await people.createPerson(tx, { name, madeBy }));
		if (found !== undefined && found.owner === 0 && found.madeByKey === maker && found.name !== name) {
			await people.renamePerson(tx, { person, name });
		}
		if (previous !== person) tx.put(enrollments, { plugin, provider, scope, subject, person });
		if (previous !== undefined && previous !== person) retired.add(previous);
		enrolling.set(subject, person);
	}
	for (const [subject, person] of here) {
		if (subject === exclude || enrolling.has(subject)) continue;
		tx.delete(enrollments, { plugin, provider, scope, subject });
		retired.add(person);
	}
	// Reads see the rows before our writes. Only retained rows in this scope and the other scopes keep someone.
	for (const person of enrolling.values()) retired.delete(person);
	const excluding = exclude === undefined ? undefined : here.get(exclude);
	if (excluding !== undefined) retired.delete(excluding);
	if (retired.size !== 0) {
		for await (const row of tx.rows(
			enrollments,
			query(PluginPeople).where((r) => inArray(r.person, [...retired])),
		)) {
			if (row.scope !== scope || row.provider !== provider || row.plugin !== plugin) retired.delete(row.person);
		}
		const removing: PersonId[] = [];
		for (const person of retired) {
			const row = await tx.get(persons, { person });
			if (row !== undefined && row.owner === 0 && row.madeByKey === maker) removing.push(person);
		}
		if (removing.length > 0) await cleanup.removePeople(tx, changes, removing);
	}
	return [...enrolling].map(([subject, person]) => ({ subject, person }));
}

/** Reads the persons by subject in one scope, using the prefix of the enrollments' key. */
export async function enrolledIn(
	tx: Tx,
	{ enrollments }: Pick<PeopleTables, "enrollments">,
	{ plugin, provider, scope }: PluginRosterScope,
): Promise<Map<string, PersonId>> {
	const persons = new Map<string, PersonId>();
	for await (const { subject, person } of tx.rows(
		enrollments,
		query(PluginPeople).where((r) => and(eq(r.plugin, plugin), eq(r.provider, provider), eq(r.scope, scope))),
	)) {
		persons.set(subject, person);
	}
	return persons;
}

/** The person enrolled for a subject, if still present, first in this scope and then in another. */
async function enrolledPerson(
	tx: Tx,
	{ enrollments, persons }: EnrollmentTables,
	{ plugin, provider }: PluginRosterScope,
	subject: string,
	previous: PersonId | undefined,
	machineOwner: PersonId,
) {
	if (previous !== undefined && previous !== machineOwner) {
		const row = await tx.get(persons, { person: previous });
		if (row !== undefined) return row;
	}
	for await (const { person } of tx.rows(
		enrollments,
		query(PluginPeople).where((r) => and(eq(r.plugin, plugin), eq(r.provider, provider), eq(r.subject, subject))),
	)) {
		if (person === machineOwner) continue;
		const row = await tx.get(persons, { person });
		if (row !== undefined) return row;
	}
	return undefined;
}
