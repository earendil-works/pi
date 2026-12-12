// `PersonDetails` and `PersonName` (target §10, §18; the tokens are `/v1/web`'s): a person's name and details as they
// and the owners see them, on the person page and on `/me`, on the Settings frame's rows. `PersonName`: their name as
// the head's title, renamed in place by themself (`renamePerson`, given by the tick `rename`). `PersonDetails`: their
// groups, one row per group (its rows joined by id), each with who manages it and how they came in, opening the group's
// page at its home (the row's `home`: its managing workspace, else Pi, whether or not they are present there); for an
// owner reading another person, their roles by place above and their sign-ins with End sign-ins and Remove from this Pi
// below (`person-manage.tsx`). The owner flag is everyone's to see, so the pages' heads say it ("Owner"), not this
// part. Both hold `Person` only for the person themself or an owner (`useMe`), whom it admits, and draw nothing for
// anyone else.

import { type Person, type PersonGroup, type PersonId, type Reference, withTicks } from "@earendil-works/p4/v1";
import {
	GroupIcon,
	RowHeading,
	RowList,
	RowNote,
	useAllPeople,
	useMe,
	useMessages,
	usePerson,
	useViewHost,
	useWatch,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import type { ReactNode } from "react";
import { page } from "./page-messages.ts";
import { type Joined, joinedBy, type PeopleTexts, useManagingWorkspace, usePeopleTexts } from "./people-lines.ts";
import { PersonActs, PersonRoles, useSignInsByPerson } from "./person-manage.tsx";
import { TitleInPlace } from "./title-in-place.tsx";

/** The person's hold names their groups: the first answer carries them. */
const GROUPS = { follow: ["groups"] } as const;

/** Person `person`'s details, for themself and the owners. */
export function PersonDetails({ person }: { readonly person: PersonId }) {
	const ref = usePerson(useAdmitted(person), GROUPS);
	return ref === undefined ? null : <Details person={ref} />;
}

/** Person `person`'s name as the head's title, renamed in place by themself; nothing for anyone else. */
export function PersonName({ person }: { readonly person: PersonId }) {
	// The details' hold, the same one: its first answer carries the groups, and nothing more is followed for the name.
	const ref = usePerson(useAdmitted(person), GROUPS);
	return ref === undefined ? null : <NamePart person={ref} />;
}

/** `person` while the reader is them or an owner (whom `Person` admits), else `undefined`: nothing held. */
function useAdmitted(person: PersonId): PersonId | undefined {
	const me = useMe();
	return me?.kind === "person" && (me.person === person || me.owner) ? person : undefined;
}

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
	const me = useMe();
	const info = useWatch(person.info);
	const groups = useWatch(person.groups);
	if (info === undefined || groups === undefined) return null;
	const groupsPart = (
		<>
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
		</>
	);
	const managing = me?.kind === "person" && me.owner && me.person !== info.person;
	return (
		<div data-things-person-details={info.person}>
			{managing ? <Managed groups={groupsPart} id={info.person} /> : groupsPart}
		</div>
	);
}

/**
 * The person as an owner reading another sees them: their roles by place, their groups (`groups`), then their sign-ins
 * with End sign-ins and Remove from this Pi for a person who is no owner, from their row of `AllPeople` (held while
 * shown) and `PeopleSignIns` (`person-manage.tsx`).
 */
function Managed({ id, groups }: { readonly id: PersonId; readonly groups: ReactNode }) {
	const { t } = useMessages(page);
	const listed = useAllPeople();
	const signIns = useSignInsByPerson();
	const row = listed.kind === "ready" ? listed.rows.find((each) => each.person === id) : undefined;
	return (
		<>
			{row === undefined ? null : (
				<div data-things-person-manage={id}>
					<RowHeading>{t("roles")}</RowHeading>
					<PersonRoles row={row} />
				</div>
			)}
			{groups}
			{row === undefined ? null : (
				<div data-things-person-acts={id}>
					<PersonActs row={row} signIns={signIns.get(id)} />
				</div>
			)}
		</>
	);
}

/** One of the person's groups: its name, who manages it and how they came in; it opens the group's page at its home. */
function GroupRow({ joined, texts }: { readonly joined: Joined<PersonGroup>; readonly texts: PeopleTexts }) {
	const host = useViewHost();
	const workspace = useManagingWorkspace(joined.row.managedBy);
	const { group, home } = joined.row;
	return (
		<ValueRow
			data={{ "data-things-person-group": group }}
			Icon={GroupIcon}
			label={joined.row.name}
			onChoose={() => host.openTarget({ kind: "group", workspace: home, group })}
			value={`${texts.manager(joined.row.managedBy, workspace)} · ${texts.sources(joined.sources)}`}
		/>
	);
}
