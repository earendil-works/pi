// An owner's management of one person (target §10, §20 "This Pi"; the one rule of row sheets): the rows of the person's
// sheet in All people (`PersonManageRows`) and, roles and acts, of their page for an owner (`PersonRoles`,
// `PersonActs`; the page lists their groups itself). Their roles by place (`PersonRoles`, held for the one person while
// shown), each opening a question that removes that role through the place's Share (they stay in the Pi); their groups
// (`Person.groups`, held likewise), each opening the group's page; their sign-ins in a few words (`PeopleSignIns`);
// then the acts, each through a question saying what it does: Make owner or Remove as owner (`OwnerAct`, `AllPeople`'s
// `setOwner`; Share's person sheet has it too), then for a person who is no owner End sign-ins (`PeopleSignIns`'
// method) and Remove from this Pi last in the danger colour (`RemovePersonAct`, `AllPeople`'s method: a call over the
// person's own `Person` could not answer once the removal ends every hold of them; Share's person sheet has it too). No act on the reader's own row; the machine's
// owner's a line saying they stay one; another owner's a line saying they are removed as owner first.

import { AllPeople, type PersonId, type PersonRoleRow, PI_WORKSPACE, type PiPersonRow } from "@earendil-works/p4/v1";
import { PeopleSignIns, type PersonSignIns } from "@earendil-works/p4/v1/sign-in";
import {
	ActionRow,
	type Held,
	RowHeading,
	RowList,
	RowNote,
	useHeld,
	useLinks,
	useMe,
	useMessages,
	usePerson,
	useWorkspace,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { comparePersonRoles, usePersonRoles, usePlaceAt } from "@earendil-works/p4/v1/web/kit";
import { useMemo, useState } from "react";
import { ErrorLine } from "./error-line.tsx";
import { HoldError } from "./hold-error.tsx";
import { page, RUNG_WORD } from "./page-messages.ts";
import { joinedBy, usePeopleTexts } from "./people-lines.ts";
import { ConfirmSheet } from "./row-sheet.tsx";
import { INFO } from "./workspace-info.ts";

/** Every person's sign-ins (`PeopleSignIns`, live, owners only): loading, its refusal in words, or by person. */
export type SignInsByPerson =
	| { readonly kind: "loading" }
	| { readonly kind: "failed"; readonly error: string }
	| { readonly kind: "ready"; readonly byPerson: ReadonlyMap<PersonId, PersonSignIns> };

/** Every person's sign-ins (see `SignInsByPerson`): one answer per change of the list. */
export function useSignInsByPerson(): SignInsByPerson {
	const hold = useHeld(PeopleSignIns, {}, PEOPLE);
	const people = hold.kind === "ready" ? hold.held.data.people.rows : undefined;
	const error = hold.kind === "failed" ? hold.error : hold.kind === "unavailable" ? (hold.why ?? "") : undefined;
	return useMemo((): SignInsByPerson => {
		if (people !== undefined) return { kind: "ready", byPerson: new Map(people.map((each) => [each.person, each])) };
		return error === undefined ? SIGN_INS_LOADING : { kind: "failed", error };
	}, [people, error]);
}

const SIGN_INS_LOADING: SignInsByPerson = { kind: "loading" };

/**
 * `person`'s sign-ins as `answer` tells them: theirs, `null` for none, `undefined` while not known (loading or refused:
 * never shown as "Not signed in").
 */
export function signInsOf(answer: SignInsByPerson, person: PersonId): PersonSignIns | null | undefined {
	return answer.kind === "ready" ? (answer.byPerson.get(person) ?? null) : undefined;
}

/** What the sign-ins' overview reads. */
const PEOPLE = ["people"] as const;

/** What a person's groups read of them. */
const GROUPS = ["groups"] as const;

/** A hold reading no member. */
const NO_READ = [] as const;

/** The rows of `row`'s person in their sheet (see the file's head): roles, groups, sign-ins and acts. */
export function PersonManageRows(props: PersonPartProps) {
	const { t } = useMessages(page);
	return (
		<>
			<RowHeading>{t("roles")}</RowHeading>
			<PersonRoles row={props.row} />
			<PersonGroups row={props.row} />
			<PersonActs {...props} />
		</>
	);
}

/** What the person's parts draw: their row of `AllPeople` and their sign-ins (`null`: none; `undefined`: not known). */
type PersonPartProps = { readonly row: PiPersonRow; readonly signIns: PersonSignIns | null | undefined };

/**
 * The person's roles by place (under the caller's heading; `PersonRoles`, held while shown), by place's name; each
 * removable there for a person who is no owner.
 */
export function PersonRoles({ row }: { readonly row: PiPersonRow }) {
	const { t } = useMessages(page);
	const placeAt = usePlaceAt();
	const held = usePersonRoles(row.person);
	const rows = held.kind === "ready" ? held.rows : undefined;
	// In the order of the summary's first role (`comparePersonRoles`), then named, once per change of the roles.
	const roles = useMemo(
		() => rows?.toSorted(comparePersonRoles).map((role) => ({ ...role, place: placeAt(role.workspace, role.place) })),
		[rows, placeAt],
	);
	if (roles === undefined) return <HoldError hold={held} />;
	if (roles.length === 0) return <RowNote>{t("noRoles")}</RowNote>;
	return (
		<RowList data={{ "data-things-person-roles": String(roles.length) }}>
			{roles.map((role) => (
				<RoleValueRow key={role.at} name={row.name} person={row.person} removable={!row.owner} role={role} />
			))}
		</RowList>
	);
}

/**
 * The person's groups by name (`Person.groups`, held while shown; a group they are in through several sources once),
 * each opening the group's page (where its manager removes members).
 */
function PersonGroups({ row }: { readonly row: PiPersonRow }) {
	const { t } = useMessages(page);
	const links = useLinks();
	// Pi's id: where a group no workspace manages opens.
	const held = useWorkspace(PI_WORKSPACE, INFO);
	const info = held.kind === "ready" ? held.held.data.info : undefined;
	const pi = info?.present === true ? info.workspace : undefined;
	const person = usePerson(row.person, GROUPS);
	const rows = person.kind === "ready" ? person.held.data.groups.rows : undefined;
	// Each group once, by name, once per change of the rows.
	const groups = useMemo(
		() =>
			rows === undefined
				? []
				: joinedBy(rows, (each) => each.group)
						.map(({ row: group }) => group)
						.sort((a, b) => a.name.localeCompare(b.name)),
		[rows],
	);
	if (person.kind === "failed") return <ErrorLine text={person.error} />;
	if (groups.length === 0) return null;
	return (
		<>
			<RowHeading>{t("groups")}</RowHeading>
			<RowList>
				{groups.map(({ group, name, managedBy }) => {
					const at = managedBy.kind === "workspace" ? managedBy.workspace : pi;
					return (
						<ValueRow
							data={{ "data-things-person-group-row": group }}
							key={group}
							label={name}
							href={at === undefined ? undefined : links.href({ kind: "group", workspace: at, group })}
						/>
					);
				})}
			</RowList>
		</>
	);
}

/** What `AllPeople` gives its holder, an owner: their acts on a person (`removePerson`, `setOwner`). */
type PeopleActs = Held<typeof AllPeople>["plain"];

/**
 * The person's sign-ins in a few words, then the acts, each through its question: Make owner or Remove as owner
 * (`OwnerAct`), and for a person who is no owner End sign-ins (`PeopleSignIns`') and Remove from this Pi
 * (`AllPeople`'s). None on the reader's own row; under them, for the machine's owner a line saying they stay an owner,
 * for another owner one saying they are removed as owner first.
 */
export function PersonActs({ row, signIns }: PersonPartProps) {
	const { t } = useMessages(page);
	const provider = useRosterTitle(row);
	const [asking, setAsking] = useState(false);
	const acts = usePeopleActs();
	const signInsHold = useHeld(PeopleSignIns, {}, NO_READ);
	const peopleSignIns = signInsHold.kind === "ready" ? signInsHold.held.plain : undefined;
	const me = useMe();
	const own = me?.kind === "person" && me.person === row.person;
	const people = own ? undefined : acts;
	const manage = row.owner ? undefined : people;
	return (
		<>
			<RowList>
				<ValueRow
					data={{ "data-things-person-sign-ins": String(signIns?.count ?? 0) }}
					label={t("signIns")}
					value={
						signIns === null
							? t("noSignIns")
							: signIns === undefined
								? undefined
								: t("signInsLine", signIns.count, signIns.lastUsedAt)
					}
				/>
				{people === undefined || row.machineOwner || provider !== undefined ? null : (
					<OwnerAct people={people} row={row} />
				)}
				{manage === undefined || signIns === undefined || signIns === null ? null : (
					<ActionRow
						data={{ "data-things-person-end": row.person }}
						label={`${t("endSignIns")}…`}
						onChoose={() => setAsking(true)}
					/>
				)}
				{people === undefined ? null : <RemovePersonAct people={people} row={row} />}
			</RowList>
			{provider === undefined ? null : <RowNote>{t("managedRosterPerson", provider)}</RowNote>}
			{own || !row.owner ? null : row.machineOwner ? (
				<MachineOwnerLine person={row.person} />
			) : (
				<RowNote>{t("ownerNotManaged")}</RowNote>
			)}
			{asking && manage !== undefined && peopleSignIns !== undefined ? (
				<ConfirmSheet
					act={t("endSignInsAct")}
					data={{ "data-things-end-sign-ins": row.person }}
					onClose={() => setAsking(false)}
					onConfirm={(ctx) => peopleSignIns.endSignIns({ person: row.person }, ctx)}
					text={t("endSignInsText", row.name)}
					title={t("endSignInsTitle", row.name)}
				/>
			) : null}
		</>
	);
}

/** The title of the plugin whose roster manages `row`'s person (Radius), `undefined` for a person no roster manages. */
function useRosterTitle(row: PiPersonRow): string | undefined {
	const roster = row.roster?.plugin;
	const texts = usePeopleTexts(useMemo(() => (roster === undefined ? [] : [roster]), [roster]));
	return roster === undefined ? undefined : texts.pluginTitle(roster);
}

/**
 * Remove from this Pi on `row`'s person (the danger colour), a row of its caller's `RowList`, through its question
 * (`people.removePerson`); for a person a roster manages, Revoke direct access instead (`people.revokeDirectAccess`,
 * only while they have roles of their own). Nothing for an owner. Its callers offer it to an owner, never on their own
 * row.
 */
export function RemovePersonAct({ row, people }: { readonly row: PiPersonRow; readonly people: PeopleActs }) {
	const { t } = useMessages(page);
	const provider = useRosterTitle(row);
	const [asking, setAsking] = useState(false);
	if (row.owner || (row.roster !== undefined && !row.roster.hasDirectGrants)) return null;
	const person = { person: row.person };
	return (
		<>
			<ActionRow
				danger
				data={
					provider === undefined
						? { "data-things-person-remove": row.person }
						: { "data-things-person-revoke": row.person }
				}
				label={`${t(provider === undefined ? "removeFromPi" : "revokeDirectAccess")}…`}
				onChoose={() => setAsking(true)}
			/>
			{asking ? (
				<ConfirmSheet
					act={t(provider === undefined ? "removeAct" : "revokeDirectAccess")}
					data={
						provider === undefined
							? { "data-things-remove-person": row.person }
							: { "data-things-revoke-person-access": row.person }
					}
					onClose={() => setAsking(false)}
					onConfirm={(ctx) =>
						provider === undefined ? people.removePerson(person, ctx) : people.revokeDirectAccess(person, ctx)
					}
					text={provider === undefined ? t("removeFromPiText", row.name) : t("revokeDirectAccessText", provider)}
					title={t(provider === undefined ? "removeFromPiTitle" : "revokeDirectAccessTitle", row.name)}
				/>
			) : null}
		</>
	);
}

/**
 * All people's acts on a person for its holder, an owner (`AllPeople` held for its methods); none until it is there.
 */
export function usePeopleActs(): PeopleActs | undefined {
	const owners = useHeld(AllPeople, {}, NO_READ);
	return owners.kind === "ready" ? owners.held.plain : undefined;
}

/**
 * Make owner (a person who is no owner) or Remove as owner (an owner, the danger colour) on `row`'s person, a row of
 * its caller's `RowList`, through its question (`people.setOwner`). Its callers offer it to an owner, never on their
 * own row nor on the machine's owner's (`MachineOwnerLine` instead): an owner steps down through another owner.
 */
export function OwnerAct({ row, people }: { readonly row: PiPersonRow; readonly people: PeopleActs }) {
	const { t } = useMessages(page);
	// The act asked, kept while its question is open: the row turns as the act commits, before the question closes.
	const [asking, setAsking] = useState<"make" | "remove" | undefined>(undefined);
	const offered = row.owner ? "remove" : "make";
	return (
		<>
			<ActionRow
				danger={offered === "remove"}
				data={{ "data-things-person-owner": offered }}
				label={`${t(offered === "make" ? "makeOwner" : "removeOwner")}…`}
				onChoose={() => setAsking(offered)}
			/>
			{asking === undefined ? null : (
				<ConfirmSheet
					act={t(asking === "make" ? "makeOwnerAct" : "removeOwnerAct")}
					danger={asking === "remove"}
					data={{ "data-things-set-owner": asking }}
					onClose={() => setAsking(undefined)}
					onConfirm={(ctx) => people.setOwner({ person: row.person, owner: asking === "make" }, ctx)}
					text={t(asking === "make" ? "makeOwnerText" : "removeOwnerText", row.name)}
					title={t(asking === "make" ? "makeOwnerTitle" : "removeOwnerTitle", row.name)}
				/>
			)}
		</>
	);
}

/** The line on the machine's owner `person`, in place of Remove as owner: they stay an owner. */
export function MachineOwnerLine({ person }: { readonly person: PersonId }) {
	const { t } = useMessages(page);
	return <RowNote data={{ "data-things-machine-owner": person }}>{t("machineOwnerLine")}</RowNote>;
}

/**
 * One role of the person's: the place (and thing) and the role; for a person who is no owner, pressing it asks whether
 * to remove the role there (the reader's Share there read by the question alone: no hold per role).
 */
function RoleValueRow({
	role,
	person,
	name,
	removable,
}: {
	readonly role: PersonRoleRow;
	readonly person: PersonId;
	readonly name: string;
	readonly removable: boolean;
}) {
	const { t } = useMessages(page);
	const [asking, setAsking] = useState(false);
	const place = role.thing === null ? role.place : t("roleOnThing", role.place, role.thing.name);
	const thing = role.thing?.thing;
	return (
		<>
			<ValueRow
				data={{ "data-things-person-role": `${role.workspace}/${thing ?? ""}` }}
				label={place}
				onChoose={removable ? () => setAsking(true) : undefined}
				value={role.role === "none" ? t("roleNone") : t(RUNG_WORD[role.role])}
			/>
			{asking ? (
				<RemoveRole name={name} onClose={() => setAsking(false)} person={person} place={place} role={role} />
			) : null}
		</>
	);
}

/**
 * The question removing `person`'s role `role` through the place's Share, shown once that place is held; where the
 * reader has no Share there (or the place is gone), its act says why instead.
 */
function RemoveRole({
	role,
	person,
	name,
	place,
	onClose,
}: {
	readonly role: PersonRoleRow;
	readonly person: PersonId;
	readonly name: string;
	readonly place: string;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const held = useWorkspace(role.workspace, NO_READ);
	if (held.kind === "loading") return null;
	const share = held.kind === "ready" ? held.held.can.share : undefined;
	const why = held.kind === "unavailable" ? held.why : held.kind === "failed" ? held.error : undefined;
	const thing = role.thing?.thing;
	return (
		<ConfirmSheet
			act={t("removeAct")}
			data={{ "data-things-remove-role": `${role.workspace}/${thing ?? ""}` }}
			onClose={onClose}
			onConfirm={async (ctx) => {
				if (share === undefined) throw new Error(why ?? t("noShareHere"));
				await share.unsetRole(
					{ party: { kind: "person", person }, ...(thing === undefined ? {} : { thing }) },
					ctx,
				);
			}}
			text={t("removeFromPlaceText", name)}
			title={t("removeFromPlace", name, place)}
		/>
	);
}
