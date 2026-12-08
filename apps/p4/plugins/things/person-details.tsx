// `PersonDetails` and `PersonName` (target §10, §18; the tokens are `/v1/web`'s): a person's details as they and the
// owners see them, on the person page and on `/me`. For the person themself, their name with Rename (`renamePerson`,
// given by the tick `rename`: `PersonName`, which the coding app's settings sheet draws alone as "You"); their groups,
// one row per group (its rows joined by id), each with who manages it and how they came in; for an owner reading
// another person, their roles by place above and their sign-ins with End sign-ins and Remove from this Pi below
// (`person-manage.tsx`). The owner flag is
// everyone's to see, so the pages' headers mark it ("Owner"), not this part. Both hold `Person` only for the person
// themself or an owner (`useMe`), whom it admits, and draw nothing for anyone else.

import { Heading, Stack, Table } from "@earendil-works/elanor-react";
import { type PersonId, type Reference, withTicks } from "@earendil-works/p4/v1";
import { useAllPeople, useMe, useMessages, usePerson, useWatch } from "@earendil-works/p4/v1/web";
import type { ReactNode } from "react";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";
import { type Joined, joinedBy, type PeopleTexts, useManagingWorkspace, usePeopleTexts } from "./people-lines.ts";
import type { Person, PersonGroup } from "./person.ts";
import { manageOf, PersonActs, PersonRoles, useSignInsByPerson } from "./person-manage.tsx";
import { RenameField } from "./rename-field.tsx";

/** Person `person`'s details, for themself and the owners. */
export function PersonDetails({ person }: { readonly person: PersonId }) {
	const ref = usePerson(useAdmitted(person), GROUPS);
	return ref === undefined ? null : <Details person={ref} />;
}

/** Person `person`'s name with Rename for themself (the name part of `PersonDetails`); nothing for anyone else. */
export function PersonName({ person }: { readonly person: PersonId }) {
	const ref = usePerson(useAdmitted(person));
	return ref === undefined ? null : <NamePart person={ref} />;
}

/** `person` while the reader is them or an owner (whom `Person` admits), else `undefined`: nothing held. */
function useAdmitted(person: PersonId): PersonId | undefined {
	const me = useMe();
	return me?.kind === "person" && (me.person === person || me.owner) ? person : undefined;
}

/** The person's hold names their groups: the first answer carries them. */
const GROUPS = { follow: ["groups"] } as const;

/** The held person's name with Rename, for themself (the tick `rename` gives `renamePerson`). */
function NamePart({ person }: { readonly person: Reference<typeof Person> }) {
	const info = useWatch(person.info);
	const rename = withTicks(person, "rename");
	if (info === undefined || rename === undefined) return null;
	return <RenameField name={info.name} onRename={(name, ctx) => rename.renamePerson({ name }, ctx)} />;
}

/** The details of the held person `person`. */
function Details({ person }: { readonly person: Reference<typeof Person> }) {
	const { t } = useMessages(page);
	const texts = usePeopleTexts();
	const me = useMe();
	const info = useWatch(person.info);
	const groups = useWatch(person.groups);
	if (info === undefined) return null;
	const groupsPart = (
		<section className={styles.part} data-things-person-groups="">
			<Heading level={2} size={5}>
				{t("groups")}
			</Heading>
			{groups === undefined ? null : groups.rows.length === 0 ? (
				<p className={styles.faded}>{t("noGroups")}</p>
			) : (
				<Table.Container>
					<Table.Root>
						<Table.Body>
							{joinedBy(groups.rows, (row) => row.group).map((joined) => (
								<GroupRow joined={joined} key={joined.row.group} texts={texts} />
							))}
						</Table.Body>
					</Table.Root>
				</Table.Container>
			)}
		</section>
	);
	const managing = me?.kind === "person" && me.owner && me.person !== info.person;
	return (
		<Stack data-things-person-details={info.person} gap="medium">
			<NamePart person={person} />
			{managing ? <Managed groups={groupsPart} id={info.person} person={person} /> : groupsPart}
		</Stack>
	);
}

/**
 * The person as an owner reading another sees them: their roles by place, their groups (`groups`), then their sign-ins
 * with End sign-ins and Remove from this Pi for a person who is no owner, from their row of `AllPeople` (held while
 * shown) and `PeopleSignIns` (`person-manage.tsx`).
 */
function Managed({
	person,
	id,
	groups,
}: {
	readonly person: Reference<typeof Person>;
	readonly id: PersonId;
	readonly groups: ReactNode;
}) {
	const { t } = useMessages(page);
	const listed = useAllPeople();
	const signIns = useSignInsByPerson();
	const row = listed.kind === "ready" ? listed.rows.find((each) => each.person === id) : undefined;
	return (
		<>
			{row === undefined ? null : (
				<section className={`${styles.part} ${styles.wide}`} data-things-person-manage={id}>
					<Heading level={2} size={5}>
						{t("roles")}
					</Heading>
					<PersonRoles row={row} />
				</section>
			)}
			{groups}
			{row === undefined ? null : (
				<section className={`${styles.part} ${styles.wide}`} data-things-person-acts={id}>
					<PersonActs manage={manageOf(person)} row={row} signIns={signIns.get(id)} />
				</section>
			)}
		</>
	);
}

/** One of the person's groups: its name, who manages it and how they came in. */
function GroupRow({ joined, texts }: { readonly joined: Joined<PersonGroup>; readonly texts: PeopleTexts }) {
	const workspace = useManagingWorkspace(joined.row.managedBy);
	return (
		<Table.Row data-things-person-group={joined.row.group}>
			<Table.Cell>
				<Table.CellPrimary>{joined.row.name}</Table.CellPrimary>
				<Table.CellSecondary>
					{`${texts.manager(joined.row.managedBy, workspace)} · ${texts.sources(joined.sources)}`}
				</Table.CellSecondary>
			</Table.Cell>
		</Table.Row>
	);
}
