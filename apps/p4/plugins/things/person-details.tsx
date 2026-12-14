// `PersonDetails` and `PersonName` (target §10, §18; the tokens are `/v1/web`'s): a person's name and details as they
// and the owners see them, on the person page and on `/me`, on the Settings frame's rows. `PersonName`: their name as
// the head's title, renamed in place by themself (`renamePerson`, given by the tick `rename`). `PersonDetails`: their
// groups, one row per group (its rows joined by id), each with who manages it and how they came in, opening the group's
// page at its home (the row's `home`: its managing workspace, else Pi, whether or not they are present there); for an
// owner reading another person, their roles by place above and below their sign-ins, Make owner or Remove as owner, End
// sign-ins and Remove from this Pi (`person-manage.tsx`). The owner flag is everyone's to see, so the pages' heads say
// it ("Owner"), not this part. Both hold `Person` only for the person themself or an owner (`useMe`), whom it admits,
// and draw nothing for anyone else. A page showing both holds the person once for them (`PersonHeld`), so the one hold
// follows the groups from its first answer whichever part renders first.

import type { Person, PersonGroup, PersonId } from "@earendil-works/p4/v1";
import {
	GroupIcon,
	type Held,
	type Hold,
	RowHeading,
	RowList,
	RowNote,
	useLinks,
	useMe,
	useMessages,
	useNames,
	usePerson,
	useTargetNames,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { useAllPeople } from "@earendil-works/p4/v1/web/kit";
import { PANE_OPENS } from "@earendil-works/p4/v1/web/layout";
import { createContext, memo, type ReactNode, useContext, useMemo } from "react";
import { ErrorLine } from "./error-line.tsx";
import { page } from "./page-messages.ts";
import { type Joined, joinedBy, type PeopleTexts, usePeopleTexts } from "./people-lines.ts";
import { PersonActs, PersonRoles, signInsOf, useSignInsByPerson } from "./person-manage.tsx";
import { TitleInPlace } from "./title-in-place.tsx";

/** What the person's hold reads: their info and groups (the first answer carries them). */
const GROUPS = ["info", "groups"] as const;

/** What the name reads alone: the person's info. */
const NAME = ["info"] as const;

/** The person a page holds for its name and details parts, with that hold. */
type PageHold = { readonly person: PersonId; readonly hold: Hold<typeof Person, typeof GROUPS> };

/** The hold of `PersonHeld` around the parts, if any. */
const PageHeld = createContext<PageHold | undefined>(undefined);

/** Holds person `person` once for the name and details parts in `children` (what they read together). */
export function PersonHeld({ person, children }: { readonly person: PersonId; readonly children: ReactNode }) {
	const hold = usePerson(useAdmitted(person), GROUPS);
	const value = useMemo(() => ({ person, hold }), [person, hold]);
	return <PageHeld.Provider value={value}>{children}</PageHeld.Provider>;
}

/** Person `person`'s details, for themself and the owners. */
export function PersonDetails({ person }: { readonly person: PersonId }) {
	const shared = usePageHold(person);
	const own = usePerson(useAdmitted(shared === undefined ? person : undefined), GROUPS);
	const hold = shared ?? own;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	return hold.kind === "ready" ? <Details person={hold.held} /> : null;
}

/** Person `person`'s name as the head's title, renamed in place by themself; nothing for anyone else. */
export function PersonName({ person }: { readonly person: PersonId }) {
	const shared = usePageHold(person);
	// Alone, the info is all it reads: a group change renders no name.
	const own = usePerson(useAdmitted(shared === undefined ? person : undefined), NAME);
	const hold = shared ?? own;
	return hold.kind === "ready" ? <NamePart info={hold.held.data.info} rename={hold.held.can.rename} /> : null;
}

/** `PersonHeld`'s hold when it holds `person`. */
function usePageHold(person: PersonId): PageHold["hold"] | undefined {
	const shared = useContext(PageHeld);
	return shared?.person === person ? shared.hold : undefined;
}

/** `person` while the reader is them or an owner (whom `Person` admits), else `undefined`: nothing held. */
function useAdmitted(person: PersonId | undefined): PersonId | undefined {
	const me = useMe();
	return me?.kind === "person" && (me.person === person || me.owner) ? person : undefined;
}

/** The person's name as the title; for themself (`rename`, the tick giving `renamePerson`) renamed in place. */
const NamePart = memo(function NamePart({
	info,
	rename,
}: {
	readonly info: Held<typeof Person, typeof NAME>["data"]["info"];
	readonly rename: Held<typeof Person>["can"]["rename"];
}) {
	return (
		<TitleInPlace
			name={info.name}
			onRename={rename === undefined ? undefined : (name, ctx) => rename.renamePerson({ name }, ctx)}
		/>
	);
});

/** The groups of the held person `person`. */
function Details({ person }: { readonly person: Held<typeof Person, typeof GROUPS> }) {
	const { t } = useMessages(page);
	const texts = usePeopleTexts();
	const me = useMe();
	const { info, groups } = person.data;
	// Joined once per change of the groups, not at every render.
	const joined = useMemo(() => joinedBy(groups.rows, (row) => row.group), [groups.rows]);
	// The workspaces managing them, named in one call over the list (a workspace off the reader's paths stays unnamed).
	const managers = useMemo(
		() => [
			...new Set(joined.flatMap(({ row }) => (row.managedBy.kind === "workspace" ? [row.managedBy.workspace] : []))),
		],
		[joined],
	);
	const managing = useTargetNames({ workspaces: managers });
	const names = useNames();
	const managerName = (managedBy: PersonGroup["managedBy"]) => {
		const row = managedBy.kind === "workspace" ? managing.workspaces.get(managedBy.workspace) : undefined;
		return row === undefined ? undefined : names.place(row.kind, row.name);
	};
	const groupsPart = (
		<>
			<RowHeading>{t("groups")}</RowHeading>
			{groups.rows.length === 0 ? (
				<RowNote data={{ "data-things-person-groups": "" }}>{t("noGroups")}</RowNote>
			) : (
				<RowList data={{ "data-things-person-groups": "" }}>
					{joined.map((joined) => (
						<GroupRow
							joined={joined}
							key={joined.row.group}
							manager={managerName(joined.row.managedBy)}
							texts={texts}
						/>
					))}
				</RowList>
			)}
		</>
	);
	const owning = me?.kind === "person" && me.owner && me.person !== info.person;
	return (
		<div data-things-person-details={info.person}>
			{owning ? <Managed groups={groupsPart} id={info.person} /> : groupsPart}
		</div>
	);
}

/**
 * The person as an owner reading another sees them: their roles by place, their groups (`groups`), then their sign-ins
 * and the acts (Make owner or Remove as owner; End sign-ins and Remove from this Pi for a person who is no owner), from
 * their row of `AllPeople` (held while shown) and `PeopleSignIns` (`person-manage.tsx`).
 */
function Managed({ id, groups }: { readonly id: PersonId; readonly groups: ReactNode }) {
	const { t } = useMessages(page);
	const listed = useAllPeople();
	const signIns = useSignInsByPerson();
	const row = listed.kind === "ready" ? listed.rows.find((each) => each.person === id) : undefined;
	return (
		<>
			{/* Their row or their sign-ins refused: why, where the roles and acts would be. */}
			<ErrorLine text={listed.kind === "failed" ? listed.error : undefined} />
			<ErrorLine text={signIns.kind === "failed" ? signIns.error : undefined} />
			{row === undefined ? null : (
				<div data-things-person-manage={id}>
					<RowHeading>{t("roles")}</RowHeading>
					<PersonRoles row={row} />
				</div>
			)}
			{groups}
			{row === undefined ? null : (
				<div data-things-person-acts={id}>
					<PersonActs row={row} signIns={signInsOf(signIns, id)} />
				</div>
			)}
		</>
	);
}

/**
 * One of the person's groups: its name, who manages it (`manager`: the managing workspace's name, `undefined` off the
 * reader's paths or while it loads) and how they came in; it opens the group's page at its home.
 */
const GroupRow = memo(function GroupRow({
	joined,
	manager,
	texts,
}: {
	readonly joined: Joined<PersonGroup>;
	readonly manager: string | undefined;
	readonly texts: PeopleTexts;
}) {
	const links = useLinks();
	const { group, home } = joined.row;
	return (
		<ValueRow
			data={{ "data-things-person-group": group }}
			Icon={GroupIcon}
			label={joined.row.name}
			onChoose={() => links.open({ kind: "group", workspace: home, group })}
			value={`${texts.manager(joined.row.managedBy, manager)} · ${texts.sources(joined.sources)}`}
		/>
	);
});
