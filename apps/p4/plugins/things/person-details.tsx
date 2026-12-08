// `PersonDetails` and `PersonName` (target §10, §18; the tokens are `/v1/web`'s): a person's name and details as they
// and the owners see them, on the person page and on `/me`, on the Settings frame's rows. `PersonName`: their name as
// the head's title, renamed in place by themself (`renamePerson`, given by the tick `rename`). `PersonDetails`: their
// groups, one row per group (its rows joined by id), each with who manages it and how they came in. The owner flag is
// everyone's to see, so the pages' heads say it ("Owner"), not this part. Both hold `Person` only for the person
// themself or an owner (`useMe`), whom it admits, and draw nothing for anyone else.

import { type PersonId, type Reference, withTicks } from "@earendil-works/p4/v1";
import {
	GroupIcon,
	RowHeading,
	RowList,
	RowNote,
	useMe,
	useMessages,
	usePerson,
	useWatch,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { page } from "./page-messages.ts";
import { type Joined, joinedBy, type PeopleTexts, useManagingWorkspace, usePeopleTexts } from "./people-lines.ts";
import type { Person, PersonGroup } from "./person.ts";
import { TitleInPlace } from "./title-in-place.tsx";

/** Person `person`'s details, for themself and the owners. */
export function PersonDetails({ person }: { readonly person: PersonId }) {
	const ref = usePerson(useAdmitted(person), GROUPS);
	return ref === undefined ? null : <Details person={ref} />;
}

/** Person `person`'s name as the head's title, renamed in place by themself; nothing for anyone else. */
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

/** The held person's name as the title; for themself (the tick `rename` gives `renamePerson`) renamed in place. */
function NamePart({ person }: { readonly person: Reference<typeof Person> }) {
	const info = useWatch(person.info);
	const rename = withTicks(person, "rename");
	if (info === undefined) return null;
	return (
		<TitleInPlace
			name={info.name}
			onRename={rename === undefined ? undefined : (name, ctx) => rename.renamePerson({ name }, ctx)}
		/>
	);
}

/** The groups of the held person `person`. */
function Details({ person }: { readonly person: Reference<typeof Person> }) {
	const { t } = useMessages(page);
	const texts = usePeopleTexts();
	const info = useWatch(person.info);
	const groups = useWatch(person.groups);
	if (info === undefined || groups === undefined) return null;
	return (
		<div data-things-person-details={info.person}>
			<RowHeading>{t("groups")}</RowHeading>
			{groups.rows.length === 0 ? (
				<RowNote data={{ "data-things-person-groups": "" }}>{t("noGroups")}</RowNote>
			) : (
				<RowList data={{ "data-things-person-groups": "" }}>
					{joinedBy(groups.rows, (row) => row.group).map((joined) => (
						<GroupRow joined={joined} key={joined.row.group} texts={texts} />
					))}
				</RowList>
			)}
		</div>
	);
}

/** One of the person's groups: its name, who manages it and how they came in. */
function GroupRow({ joined, texts }: { readonly joined: Joined<PersonGroup>; readonly texts: PeopleTexts }) {
	const workspace = useManagingWorkspace(joined.row.managedBy);
	return (
		<ValueRow
			data={{ "data-things-person-group": joined.row.group }}
			Icon={GroupIcon}
			label={joined.row.name}
			value={`${texts.manager(joined.row.managedBy, workspace)} · ${texts.sources(joined.sources)}`}
		/>
	);
}
