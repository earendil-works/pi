// The group page (target §10, §21; groups mock 5): the things plugin's view of groups, `pi.things.group`, on a group's
// address (`/w/<path>/g/<group>`) and in a host's tab, on the Settings frame's rows. The head: the group's icon, its
// name, who manages it ("Group · managed by Family"); read from the group's hold (`Group`, held with `useThingHold`
// naming its members, so its first answer carries them), so a group with no role anywhere yet opens for its manager
// too. Members: one row per person (their rows joined by id), how they came in under the name; a row opens its sheet
// (Open their page, Remove from <group> for the manager where a row of theirs `removeMember` takes); + Add member for
// its manager (the people picker's persons, one pick at a time). Used in: its role at the workspace it is seen from, a
// pick for a Share holder there (a group made without one gets it here), read only otherwise. A reader the group's
// admission refuses (present where it is put in, neither a member nor its manager nor an owner) reads that they can't
// see its members.

import { Heading } from "@earendil-works/elanor-react";
import type { Context, GroupId, PersonId, Reference, Rung, WorkspaceId } from "@earendil-works/p4/v1";
import { withTicks } from "@earendil-works/p4/v1";
import {
	ActionRow,
	AddIcon,
	ChevronRightIcon,
	GroupIcon,
	type GroupViewProps,
	PersonIcon,
	PersonRemoveIcon,
	PickRow,
	RowHeading,
	RowList,
	RowNote,
	RowSheet,
	SheetFrame,
	useAction,
	useLocate,
	useMessages,
	useNames,
	useViewHost,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { type ManagedBy, takenByRemoveMember } from "./contract.ts";
import { useDialog } from "./dialog.ts";
import { ErrorLine } from "./error-line.tsx";
import { Group, type GroupMember } from "./group.ts";
import { page, RUNG_WORD } from "./page-messages.ts";
import { PartyPicker } from "./party-picker.tsx";
import { type Joined, joinedBy, type PeopleTexts, useManagingWorkspace, usePeopleTexts } from "./people-lines.ts";
import { PersonRow } from "./person-row.tsx";
import { RUNGS } from "./rungs.ts";
import { useThingHold } from "./thing-page.ts";
import styles from "./thing-settings.module.css";
import titles from "./thing-title.module.css";

/** The group's hold names its members: the first answer carries them. */
const MEMBERS = { follow: ["members"] } as const;

/** Group `group` as seen from `workspace`. */
export function GroupScreen({ workspace, group }: GroupViewProps) {
	const { t } = useMessages(page);
	const texts = usePeopleTexts();
	const held = useThingHold(Group, { group }, MEMBERS);
	const ref = held.kind === "ready" ? held.ref : undefined;
	const info = useWatch(ref?.info);
	return (
		<div className={styles.face} data-things-group={group}>
			{info === undefined ? null : (
				<div className={styles.head}>
					<span className={styles.kindIcon}>
						<GroupIcon />
					</span>
					<div className={styles.headText}>
						<Heading className={titles.title} data-things-name="" level={2}>
							{info.name}
						</Heading>
						<ManagerLine managedBy={info.managedBy} texts={texts} />
					</div>
				</div>
			)}
			{held.kind === "denied" ? (
				<RowNote data={{ "data-things-members-hidden": "" }}>{t("membersHidden")}</RowNote>
			) : ref === undefined ? null : (
				<>
					<Members group={ref} texts={texts} workspace={workspace} />
					<UsedIn group={group} workspace={workspace} />
				</>
			)}
		</div>
	);
}

/** "Group · managed by <place>" (a component of its own: its hook holds the managing workspace). */
function ManagerLine({ managedBy, texts }: { readonly managedBy: ManagedBy; readonly texts: PeopleTexts }) {
	const { t } = useMessages(page);
	const named = useManagingWorkspace(managedBy);
	return (
		<span className={styles.line} data-things-group-manager="">
			{managedBy.kind === "workspace" && named !== undefined
				? t("groupManagedBy", named)
				: texts.manager(managedBy, named)}
		</span>
	);
}

/** The held group's members as rows, each opening its sheet; + Add member for its manager. */
function Members({
	group,
	texts,
	workspace,
}: {
	readonly group: Reference<typeof Group>;
	readonly texts: PeopleTexts;
	readonly workspace: WorkspaceId;
}) {
	const { t } = useMessages(page);
	const info = useWatch(group.info);
	const members = useWatch(group.members);
	const change = withTicks(group, "change");
	const [adding, setAdding] = useState(false);
	// The member whose sheet is open, by person.
	const [open, setOpen] = useState<PersonId | undefined>(undefined);
	if (members === undefined || info === undefined) return null;
	const joined = joinedBy(members.rows, (row) => row.person);
	const shown = joined.find((each) => each.row.person === open);
	// The picker where the manager passes its admission: a workspace-managed group's own workspace (Share there makes
	// its manager), else this one (a people-managed group's manager is an owner).
	const pickerAt = info.managedBy.kind === "workspace" ? info.managedBy.workspace : workspace;
	return (
		<>
			<RowHeading>{t("members")}</RowHeading>
			<RowList data={{ "data-things-members": "" }}>
				{joined.map((each) => (
					<PersonRow
						data={{ "data-things-member": each.row.person }}
						key={each.row.person}
						name={each.row.name}
						onChoose={() => setOpen(each.row.person)}
						person={each.row.person}
						value={texts.sources(each.sources)}
					/>
				))}
				{change === undefined ? null : (
					<ActionRow
						data={{ "data-things-add-member": "" }}
						Icon={AddIcon}
						label={t("addMember")}
						onChoose={() => setAdding(true)}
					/>
				)}
			</RowList>
			{joined.length === 0 ? <RowNote>{t("noMembers")}</RowNote> : null}
			{shown === undefined ? null : (
				<MemberSheet
					group={info.name}
					joined={shown}
					onClose={() => setOpen(undefined)}
					onRemove={
						change === undefined || !shown.sources.some(takenByRemoveMember)
							? undefined
							: (ctx) => change.removeMember({ person: shown.row.person }, ctx)
					}
					sources={texts.sources(shown.sources)}
					workspace={workspace}
				/>
			)}
			{change !== undefined && adding ? (
				<AddMember
					onAdd={(person, ctx) => change.addMember({ person }, ctx)}
					onClose={() => setAdding(false)}
					workspace={pickerAt}
				/>
			) : null}
		</>
	);
}

/** A member's sheet: Open their page, Remove from <group> (where the manager may), its line saying what it does. */
function MemberSheet({
	joined,
	group,
	sources,
	workspace,
	onRemove,
	onClose,
}: {
	readonly joined: Joined<GroupMember>;
	readonly group: string;
	readonly sources: string;
	readonly workspace: WorkspaceId;
	readonly onRemove: ((ctx: Context) => Promise<unknown>) | undefined;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const host = useViewHost();
	const action = useAction();
	const person = joined.row.person;
	return (
		<RowSheet
			data={{ "data-things-member-sheet": person }}
			Icon={PersonIcon}
			line={sources}
			note={onRemove === undefined ? undefined : t("removeMemberNote", joined.row.name, group)}
			onClose={onClose}
			title={joined.row.name}
		>
			{({ close }) => (
				<>
					<RowList>
						<ActionRow
							data={{ "data-things-member-open": person }}
							Icon={ChevronRightIcon}
							label={t("openPage", joined.row.name)}
							onChoose={() => host.openTarget({ kind: "person", workspace, person })}
							plain
						/>
						{onRemove === undefined ? null : (
							<ActionRow
								danger
								data={{ "data-things-member-remove": person }}
								Icon={PersonRemoveIcon}
								label={t("removeFromGroup", group)}
								onChoose={() =>
									action.run(async (ctx) => {
										await onRemove(ctx);
										close();
									})
								}
							/>
						)}
					</RowList>
					<ErrorLine text={action.error} />
				</>
			)}
		</RowSheet>
	);
}

/**
 * Used in: the group's role at `workspace` ("Role in Family"), as Share shows it there (`Locate`'s people row; none
 * yet: "No role"); a Share holder there picks it (a rung, or none to take it away), others read it.
 */
function UsedIn({ group, workspace }: { readonly group: GroupId; readonly workspace: WorkspaceId }) {
	const { t } = useMessages(page);
	const located = useLocate({ workspace, group });
	const held = useWorkspace(workspace);
	const ref = held.kind === "ready" ? held.ref : undefined;
	const info = useWatch(ref?.info);
	const names = useNames();
	const place = info === undefined ? "" : names.place(info.kind, info.name);
	const share = withTicks(ref, "share");
	const action = useAction();
	const row = located.kind === "ready" && located.placement === "people" ? located.row : undefined;
	const role: Rung | typeof NONE = row === undefined ? NONE : row.role;
	const options = [
		...RUNGS.map((rung) => ({ value: rung as string, label: t(RUNG_WORD[rung]) })),
		{ value: NONE, label: t("noRole") },
	];
	return (
		<>
			<RowHeading>{t("usedIn")}</RowHeading>
			<RowList data={{ "data-things-group-used-in": workspace }}>
				<PickRow
					data={{ "data-things-group-role": role }}
					label={t("roleInPlace", place)}
					onPick={
						share === undefined
							? undefined
							: (value) =>
									action.run((ctx) =>
										share.setRole(
											{
												party: { kind: "group", group },
												role: value === NONE ? "none" : (value as Rung),
												extras: [],
											},
											ctx,
										),
									)
					}
					options={options}
					value={role}
				/>
			</RowList>
			<ErrorLine text={action.error} />
		</>
	);
}

/** No role here: the pick that takes it away. */
const NONE = "none";

/**
 * The Add member sheet: the persons the people picker offers in `workspace`; a pick is added and the sheet closes (it
 * ends without navigating, so `close`). One pick at a time: while it is on its way no other row takes a pick, and a
 * refusal (shown) lets the person pick again.
 */
function AddMember({
	workspace,
	onAdd,
	onClose,
}: {
	readonly workspace: WorkspaceId;
	readonly onAdd: (person: PersonId, ctx: Context) => Promise<unknown>;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const { sheet, open } = useDialog(onClose);
	const action = useAction();
	if (!open) return null;
	return (
		<SheetFrame onClose={sheet.close} title={t("addMember")}>
			<div data-things-add-member-sheet="">
				<PartyPicker
					disabled={action.pending}
					label={t("search")}
					onPick={(row) =>
						action.run(async (ctx) => {
							// Narrows only: with `parties="persons"` the picker offers persons alone.
							if (row.party.kind !== "person") return;
							await onAdd(row.party.person, ctx);
							sheet.close();
						})
					}
					parties="persons"
					purpose="people"
					workspace={workspace}
				/>
				<ErrorLine text={action.error} />
			</div>
		</SheetFrame>
	);
}
