// An owner's management of one person (target §10, §20 "This Pi"; the one rule of row sheets): the rows of the
// person's sheet in All people (`PersonManageRows`) and, roles and acts, of their page for an owner (`PersonRoles`,
// `PersonActs`; the page lists their groups itself). Their roles by place (from `AllPeople`'s row), each
// opening a question that removes that role through the place's Share (they stay in the Pi); their groups, each
// opening the group's page; their sign-ins in a few words (`PeopleSignIns`); then, for a person who is no owner
// (`Person`'s tick `manage`), End sign-ins and Remove from this Pi last in the danger colour, each through a question
// saying what it does. An owner's rows show the same, without the acts.

import type { PersonSignIns, PiPersonRow, Reference, WithTicks } from "@earendil-works/p4/v1";
import { PeopleSignIns, type PersonId, withTicks } from "@earendil-works/p4/v1";
import {
	ActionRow,
	RowHeading,
	RowList,
	RowNote,
	useHeld,
	useMessages,
	useViewHost,
	useWatch,
	useWorkspace,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { useMemo, useState } from "react";
import { page, RUNG_WORD } from "./page-messages.ts";
import type { Person } from "./person.ts";
import { ConfirmSheet } from "./row-sheet.tsx";

/** What an owner may do with a person who is no owner: remove them, end their sign-ins. */
export type ManageTicks = WithTicks<typeof Person, ["manage"]>;

/** The held person's `manage` ticks, when the reader holds them (an owner, on a person who is no owner). */
export function manageOf(person: Reference<typeof Person> | undefined): ManageTicks | undefined {
	return withTicks(person, "manage");
}

/** Every person's sign-ins by person (`PeopleSignIns`, live, owners only); empty until it is there. */
export function useSignInsByPerson(): ReadonlyMap<PersonId, PersonSignIns> {
	const people = useWatch(useHeld(PeopleSignIns, {})?.people);
	return useMemo(() => new Map((people ?? []).map((each) => [each.person, each])), [people]);
}

/** One role row of the person's (see `PiPersonRow`). */
type RoleRow = PiPersonRow["roles"][number];

/** The rows of `row`'s person in their sheet (see the file's head): roles, groups, sign-ins and acts. */
export function PersonManageRows(props: PersonPartProps & { readonly manage: ManageTicks | undefined }) {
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

/** What the person's parts draw: their row of `AllPeople` and their sign-ins (`undefined`: none). */
type PersonPartProps = { readonly row: PiPersonRow; readonly signIns: PersonSignIns | undefined };

/**
 * The person's roles by place (under the caller's heading), by place's name; each removable there for a person who is
 * no owner.
 */
export function PersonRoles({ row }: { readonly row: PiPersonRow }) {
	const { t } = useMessages(page);
	const roles = [...row.roles].sort(
		(a, b) => a.place.localeCompare(b.place) || (a.thing?.name ?? "").localeCompare(b.thing?.name ?? ""),
	);
	if (roles.length === 0) return <RowNote>{t("noRoles")}</RowNote>;
	return (
		<RowList data={{ "data-things-person-roles": String(roles.length) }}>
			{roles.map((role) => (
				<RoleValueRow
					key={`${role.workspace}/${role.thing?.thing ?? ""}`}
					name={row.name}
					person={row.person}
					removable={!row.owner}
					role={role}
				/>
			))}
		</RowList>
	);
}

/** The person's groups by name, each opening the group's page (where its manager removes members). */
function PersonGroups({ row }: { readonly row: PiPersonRow }) {
	const { t } = useMessages(page);
	const host = useViewHost();
	// Pi's id: where a group no workspace manages opens.
	const held = useWorkspace(undefined);
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	const pi = info?.present === true ? info.workspace : undefined;
	if (row.groups.length === 0) return null;
	const groups = [...row.groups].sort((a, b) => a.name.localeCompare(b.name));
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
							onChoose={
								at === undefined ? undefined : () => host.openTarget({ kind: "group", workspace: at, group })
							}
						/>
					);
				})}
			</RowList>
		</>
	);
}

/**
 * The person's sign-ins in a few words, then for a person who is no owner End sign-ins and Remove from this Pi, each
 * through its question; an owner's a line saying neither is offered.
 */
export function PersonActs({ row, signIns, manage }: PersonPartProps & { readonly manage: ManageTicks | undefined }) {
	const { t } = useMessages(page);
	const [asking, setAsking] = useState<"end" | "remove" | undefined>(undefined);
	return (
		<>
			<RowList>
				<ValueRow
					data={{ "data-things-person-sign-ins": String(signIns?.count ?? 0) }}
					label={t("signIns")}
					value={signIns === undefined ? t("noSignIns") : t("signInsLine", signIns.count, signIns.lastUsedAt)}
				/>
				{manage === undefined || signIns === undefined ? null : (
					<ActionRow
						data={{ "data-things-person-end": row.person }}
						label={`${t("endSignIns")}…`}
						onChoose={() => setAsking("end")}
					/>
				)}
				{manage === undefined ? null : (
					<ActionRow
						danger
						data={{ "data-things-person-remove": row.person }}
						label={`${t("removeFromPi")}…`}
						onChoose={() => setAsking("remove")}
					/>
				)}
			</RowList>
			{row.owner ? <RowNote>{t("ownerNotManaged")}</RowNote> : null}
			{asking === "end" && manage !== undefined ? (
				<ConfirmSheet
					act={t("endSignInsAct")}
					data={{ "data-things-end-sign-ins": row.person }}
					onClose={() => setAsking(undefined)}
					onConfirm={(ctx) => manage.endSignIns(ctx)}
					text={t("endSignInsText", row.name)}
					title={t("endSignInsTitle", row.name)}
				/>
			) : null}
			{asking === "remove" && manage !== undefined ? (
				<ConfirmSheet
					act={t("removeAct")}
					data={{ "data-things-remove-person": row.person }}
					onClose={() => setAsking(undefined)}
					onConfirm={(ctx) => manage.removePerson(ctx)}
					text={t("removeFromPiText", row.name)}
					title={t("removeFromPiTitle", row.name)}
				/>
			) : null}
		</>
	);
}

/**
 * One role of the person's: the place (and thing) and the role; for a person who is no owner, where the reader holds
 * Share there, pressing it asks whether to remove the role there.
 */
function RoleValueRow({
	role,
	person,
	name,
	removable,
}: {
	readonly role: RoleRow;
	readonly person: PersonId;
	readonly name: string;
	readonly removable: boolean;
}) {
	const { t } = useMessages(page);
	const held = useWorkspace(removable ? role.workspace : undefined);
	const share = withTicks(held.kind === "ready" ? held.ref : undefined, "share");
	const [asking, setAsking] = useState(false);
	const place = role.thing === null ? role.place : t("roleOnThing", role.place, role.thing.name);
	const thing = role.thing?.thing;
	return (
		<>
			<ValueRow
				data={{ "data-things-person-role": `${role.workspace}/${thing ?? ""}` }}
				label={place}
				onChoose={share === undefined ? undefined : () => setAsking(true)}
				value={role.role === "none" ? t("roleNone") : t(RUNG_WORD[role.role])}
			/>
			{asking && share !== undefined ? (
				<ConfirmSheet
					act={t("removeAct")}
					data={{ "data-things-remove-role": `${role.workspace}/${thing ?? ""}` }}
					onClose={() => setAsking(false)}
					onConfirm={(ctx) =>
						share.unsetRole({ party: { kind: "person", person }, ...(thing === undefined ? {} : { thing }) }, ctx)
					}
					text={t("removeFromPlaceText", name)}
					title={t("removeFromPlace", name, place)}
				/>
			) : null}
		</>
	);
}
