// `PersonDetails` (target §10, §18; the token is `/v1/web`'s): a person's details as they and the owners see them, on
// the person page and on `/me`. For the person themself, their name with Rename (`renamePerson`, given by the tick
// `rename`); their groups, one row per group (its rows joined by id), each with who manages it and how they came in.
// The owner flag is everyone's to see, so the pages' headers mark it ("Owner"), not this part. It holds `Person` only
// for the person themself or an owner (`useMe`), whom it admits, and draws nothing for anyone else.

import { Heading, Stack, Table } from "@earendil-works/elanor-react";
import { type PersonId, type Reference, withTicks } from "@earendil-works/p4/v1";
import { useMe, useMessages, usePerson, useWatch } from "@earendil-works/p4/v1/web";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";
import { type Joined, joinedBy, type PeopleTexts, useManagingWorkspace, usePeopleTexts } from "./people-lines.ts";
import type { Person, PersonGroup } from "./person.ts";
import { RenameField } from "./rename-field.tsx";

/** Person `person`'s details, for themself and the owners. */
export function PersonDetails({ person }: { readonly person: PersonId }) {
	const me = useMe();
	const admitted = me?.kind === "person" && (me.person === person || me.owner);
	const ref = usePerson(admitted ? person : undefined, GROUPS);
	return ref === undefined ? null : <Details person={ref} />;
}

/** The person's hold names their groups: the first answer carries them. */
const GROUPS = { follow: ["groups"] } as const;

/** The details of the held person `person`. */
function Details({ person }: { readonly person: Reference<typeof Person> }) {
	const { t } = useMessages(page);
	const texts = usePeopleTexts();
	const info = useWatch(person.info);
	const groups = useWatch(person.groups);
	const rename = withTicks(person, "rename");
	if (info === undefined) return null;
	return (
		<Stack data-things-person-details={info.person} gap="medium">
			{rename === undefined ? null : (
				<RenameField name={info.name} onRename={(name, ctx) => rename.renamePerson({ name }, ctx)} />
			)}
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
		</Stack>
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
