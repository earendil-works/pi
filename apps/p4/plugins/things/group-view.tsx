// The group page (target §10, §21; groups mock 5): the things plugin's view of groups, `pi.things.group`, on a group's
// address (`/w/<path>/g/<group>`) and in a host's tab, on the Settings frame's rows. The head: the group's icon, its
// name (renamed in place by its manager, `renameGroup`: the one rule of every rename, `TitleInPlace`), who manages it
// ("Group · managed by Family"); read from the group's hold (`Group`, held with `useHeld` reading its members, so
// its first answer carries them), so the view itself needs no role row of the group's (its address neither: `Locate`
// places a group by its row on the path, and at its home, the managing workspace or Pi, as itself for its manager, its
// members and the owners). Members: one row per person (their rows joined by id), how they came in under the name; a
// row opens its sheet (Open their page where `Locate` places them from here, Remove from <group> for the manager where
// a row of theirs `removeMember` takes); + Add member for its manager (the people picker's persons at the place its
// manager acts from, one pick at a time). For its manager with Share at that place (the managing workspace; for a group
// the owners manage, the place it is seen from): Invite link, waiting until the group's role there is known, then the
// invite sheet with this group and that role chosen to begin with (Participant without one), and the open links of that
// place joining the group, each opening its sheet with Revoke. Used in: its role at the workspace it is seen from ("No
// role" at its home without one: a normal state), a pick for a Share holder there, read only otherwise; left out for a
// reader not present there (a member at its home), who can't see that place's people. Last, under Manage, for its
// manager: Delete… asking first once its members are known (`removeGroup`: its roles and open links go, its members
// stay persons), then the Settings of the place it was seen from. A reader the group's admission refuses (present where
// it is put in, neither a member nor its manager nor an owner) reads that they can't see its members.

import type { Context, GroupId, PathRow, PersonId, Rung, WorkspaceId } from "@earendil-works/p4/v1";
import { Group, type GroupMember, type ManagedBy, RUNGS } from "@earendil-works/p4/v1";
import {
	ActionRow,
	AddIcon,
	ChevronRightIcon,
	DeleteIcon,
	GroupIcon,
	type GroupViewProps,
	type Held,
	LinkIcon,
	PersonIcon,
	PersonRemoveIcon,
	PickRow,
	RowHeading,
	RowList,
	RowNote,
	RowSheet,
	SheetFrame,
	useAction,
	useHeld,
	useLinks,
	useLocate,
	useMessages,
	useNames,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { useDialog } from "@earendil-works/p4/v1/web/kit";
import { useMemo, useState } from "react";
import { ErrorLine } from "./error-line.tsx";
import { Invite } from "./invite-dialog.tsx";
import { LinkRows } from "./link-rows.tsx";
import { page, RUNG_WORD } from "./page-messages.ts";
import { PartyPicker } from "./party-picker.tsx";
import { type Joined, joinedBy, type PeopleTexts, usePeopleTexts } from "./people-lines.ts";
import { PersonRow } from "./person-row.tsx";
import { ConfirmSheet } from "./row-sheet.tsx";
import { SETTINGS } from "./settings-up.tsx";
import { useShareTicks } from "./share-ticks.ts";
import styles from "./thing-settings.module.css";
import { TitleInPlace } from "./title-in-place.tsx";
import { INFO } from "./workspace-info.ts";

/** What the group's parts read: its info and its members (the first answer carries them). */
const GROUP = ["info", "members"] as const;

/** What the group's head reads: its info alone, so a membership change renders only the parts reading members. */
const HEAD = ["info"] as const;

/** The group as its parts read it. */
type HeldGroup = Held<typeof Group, typeof GROUP>;

/**
 * Group `group` as seen from `workspace`: its head (reading its info) and its parts (`GroupParts`, reading its members
 * too), both mounted at once on the page's one reference, so its first hold names the members.
 */
export function GroupScreen({ workspace, group }: GroupViewProps) {
	const texts = usePeopleTexts();
	const held = useHeld(Group, { group }, HEAD);
	const ready = held.kind === "ready" ? held.held : undefined;
	const info = ready?.data.info;
	const change = ready?.can.change;
	// The page's own answer for the group here (one hold per page): its path names the managing workspace at its home.
	const located = useLocate({ kind: "group", workspace, group });
	return (
		<div className={styles.face} data-things-group={group}>
			{info === undefined ? null : (
				<div className={styles.head}>
					<span className={styles.kindIcon}>
						<GroupIcon />
					</span>
					<div className={styles.headText}>
						<TitleInPlace
							name={info.name}
							onRename={change === undefined ? undefined : (name, ctx) => change.renameGroup({ name }, ctx)}
						/>
						<ManagerLine
							managedBy={info.managedBy}
							path={located.kind === "ready" ? located.path : undefined}
							texts={texts}
						/>
					</div>
				</div>
			)}
			<GroupParts group={group} texts={texts} workspace={workspace} />
		</div>
	);
}

/**
 * The group's members, its invites and its removal (its manager's, where the manager acts: the managing workspace, or,
 * for a group the owners manage, the place it is seen from, their Share being everywhere), or the line saying its
 * members are hidden.
 */
function GroupParts({
	group,
	texts,
	workspace,
}: {
	readonly group: GroupViewProps["group"];
	readonly texts: PeopleTexts;
	readonly workspace: WorkspaceId;
}) {
	const { t } = useMessages(page);
	const held = useHeld(Group, { group }, GROUP);
	// Not let in: its members are hidden; a read that broke says why, never that they are hidden.
	if (held.kind === "failed") return <ErrorLine text={held.error} />;
	if (held.kind === "unavailable")
		return <RowNote data={{ "data-things-members-hidden": "" }}>{t("membersHidden")}</RowNote>;
	if (held.kind !== "ready") return null;
	const { info } = held.held.data;
	const change = held.held.can.change;
	const place = info.managedBy.kind === "workspace" ? info.managedBy.workspace : workspace;
	return (
		<>
			<Members group={held.held} place={place} texts={texts} workspace={workspace} />
			{change === undefined ? null : <GroupInvites at={place} group={held.held} />}
			<UsedIn group={group} workspace={workspace} />
			{change === undefined ? null : <DeleteGroup at={place} group={held.held} workspace={workspace} />}
		</>
	);
}

/**
 * "Group · managed by <place>": the managing workspace named by its row of `path`, the group's answer here. The view
 * draws only once `Locate` placed the group (the view order waits for it, on an address and in a host's tab), and a
 * workspace-managed group is placed only within its managing workspace's subtree (at its home, or where a row of its
 * own sits, which stays in that subtree), so the row is there; its name is on the reader's own path, also where they
 * aren't present.
 */
function ManagerLine({
	managedBy,
	path,
	texts,
}: {
	readonly managedBy: ManagedBy;
	readonly path: readonly PathRow[] | undefined;
	readonly texts: PeopleTexts;
}) {
	const { t } = useMessages(page);
	const names = useNames();
	const onPath =
		managedBy.kind === "workspace" ? path?.find((row) => row.workspace === managedBy.workspace) : undefined;
	const named = onPath === undefined ? undefined : names.place(onPath.kind, onPath.name);
	return (
		<span className={styles.line} data-things-group-manager="">
			{managedBy.kind === "workspace" && named !== undefined
				? t("groupManagedBy", named)
				: texts.manager(managedBy, named)}
		</span>
	);
}

/**
 * The held group's members as rows, each opening its sheet; + Add member for its manager, picking from the persons the
 * picker offers at `place`, where the manager acts.
 */
function Members({
	group,
	place,
	texts,
	workspace,
}: {
	readonly group: HeldGroup;
	readonly place: WorkspaceId;
	readonly texts: PeopleTexts;
	readonly workspace: WorkspaceId;
}) {
	const { t } = useMessages(page);
	const { info, members } = group.data;
	const change = group.can.change;
	const [adding, setAdding] = useState(false);
	// The member whose sheet is open, by person.
	const [open, setOpen] = useState<PersonId | undefined>(undefined);
	// Joined once per change of the members, not at every render.
	const joined = useMemo(() => joinedBy(members.rows, (row) => row.person), [members.rows]);
	const shown = joined.find((each) => each.row.person === open);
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
					// Another source (a provider's, a thing's) keeps them in after the removal.
					kept={members.rows.some((row) => row.person === shown.row.person && !row.removable)}
					onRemove={
						change === undefined || !members.rows.some((row) => row.person === shown.row.person && row.removable)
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
					workspace={place}
				/>
			) : null}
		</>
	);
}

/**
 * A member's sheet: Open their page (where `Locate` places them from `workspace`: a member of a group with no role
 * there may be placed nowhere here; disabled while it loads, so nothing below it moves), Remove from <group> (where
 * the manager may; one press while it is out), its line saying what it does (with `kept`, that another source keeps
 * them in); offering neither, one line saying where their page opens.
 */
function MemberSheet({
	joined,
	group,
	sources,
	workspace,
	kept,
	onRemove,
	onClose,
}: {
	readonly joined: Joined<GroupMember>;
	readonly group: string;
	readonly sources: string;
	readonly workspace: WorkspaceId;
	readonly kept: boolean;
	readonly onRemove: ((ctx: Context) => Promise<unknown>) | undefined;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const links = useLinks();
	const action = useAction();
	const person = joined.row.person;
	const located = useLocate({ kind: "person", workspace, person });
	const opens = located.kind !== "unavailable" && located.kind !== "failed";
	// Nothing to offer: one line says where their page opens, in place of an empty list.
	const note =
		onRemove !== undefined
			? t(kept ? "removeMemberKeptNote" : "removeMemberNote", joined.row.name, group)
			: opens
				? undefined
				: t("memberNoPage");
	return (
		<RowSheet
			data={{ "data-things-member-sheet": person }}
			Icon={PersonIcon}
			line={sources}
			note={note}
			onClose={onClose}
			title={joined.row.name}
		>
			{({ close }) => (
				<>
					{!opens && onRemove === undefined ? null : (
						<RowList>
							{!opens ? null : (
								<ActionRow
									data={{ "data-things-member-open": person }}
									disabled={located.kind === "loading"}
									Icon={ChevronRightIcon}
									label={t("openPage", joined.row.name)}
									onChoose={() => links.open({ kind: "person", workspace, person })}
									plain
								/>
							)}
							{onRemove === undefined ? null : (
								<ActionRow
									danger
									data={{ "data-things-member-remove": person }}
									disabled={action.pending}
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
					)}
					<ErrorLine text={action.error} />
				</>
			)}
		</RowSheet>
	);
}

/**
 * Used in: the group's role at `workspace` ("Role in Family"), as Share shows it there (`Locate`'s people row; none,
 * the group at its home with no role there: "No role"); a Share holder there picks it (a rung, or none to take it
 * away), others read it. Nothing while `Locate` loads, nor for a reader not present there (its path ends inert: a member
 * at its home).
 */
function UsedIn({ group, workspace }: { readonly group: GroupId; readonly workspace: WorkspaceId }) {
	const { t } = useMessages(page);
	const located = useLocate({ kind: "group", workspace, group });
	const held = useWorkspace(workspace, INFO);
	const ready = held.kind === "ready" ? held.held : undefined;
	const info = ready?.data.info;
	const names = useNames();
	const place = info === undefined ? "" : names.place(info.kind, info.name);
	const share = ready?.can.share;
	const action = useAction(share);
	// Nothing guessed before the answer; nothing for a reader not present there.
	if (located.kind === "loading" || (located.kind === "ready" && located.path.at(-1)?.present === false)) return null;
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
									action.overlap((ctx) =>
										share.setRole(
											{
												party: { kind: "group", group },
												role: value === NONE ? "none" : (value as Rung),
												// A rung changes the rung only: the plugin roles of the row stay.
												extras: value === NONE || row === undefined ? [] : [...row.extras],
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

/**
 * Invite link into held group `group` at workspace `at`, for a Share holder there: the invite sheet with the group and
 * its role at `at` chosen to begin with (`Locate`'s row; Participant when it answered none or None there), then the
 * open links of `at` joining the group. The row waits, disabled, until `Locate` answered there: a sheet opened before
 * would start from a role the group may not have. Nothing for anyone without Share at `at`.
 */
function GroupInvites({ at, group }: { readonly at: WorkspaceId; readonly group: HeldGroup }) {
	const { t } = useMessages(page);
	const { info } = group.data;
	const share = useShareTicks(at, true);
	const located = useLocate({ kind: "group", workspace: at, group: info.group });
	const [inviting, setInviting] = useState(false);
	if (share === undefined) return null;
	const role = located.kind === "ready" && located.placement === "people" ? located.row.role : NONE;
	return (
		<>
			<RowList>
				<ActionRow
					data={{ "data-things-group-invite": at }}
					disabled={located.kind === "loading"}
					Icon={LinkIcon}
					label={t("inviteLinkOpen")}
					onChoose={() => setInviting(true)}
				/>
			</RowList>
			<LinkRows group={info.group} share={share} thing={undefined} workspace={at} />
			{inviting ? (
				<Invite
					group={{ group: info.group, name: info.name }}
					onClose={() => setInviting(false)}
					role={role === NONE ? "participant" : role}
					workspace={at}
				/>
			) : null}
		</>
	);
}

/**
 * Delete… under Manage, for the held group's manager with Share at `at` (where its manager acts), asking first
 * (`ConfirmSheet`, once its members are known: they stay in the Pi, its roles and open links go;
 * `Workspace.removeGroup` there, as a removal ends the group's own hold); once it is gone, the Settings of
 * `workspace`, the place it was seen from.
 */
function DeleteGroup({
	group,
	at,
	workspace,
}: {
	readonly group: HeldGroup;
	readonly at: WorkspaceId;
	readonly workspace: WorkspaceId;
}) {
	const { t } = useMessages(page);
	const links = useLinks();
	const { info, members } = group.data;
	const share = useShareTicks(at, true);
	const [asking, setAsking] = useState(false);
	if (share === undefined) return null;
	return (
		<>
			<RowHeading>{t("manage")}</RowHeading>
			<RowList>
				<ActionRow
					danger
					data={{ "data-things-group-delete": "" }}
					Icon={DeleteIcon}
					label={t("deleteOpen")}
					onChoose={() => setAsking(true)}
				/>
			</RowList>
			{asking ? (
				<ConfirmSheet
					act={t("delete")}
					data={{ "data-things-group-delete-confirm": "" }}
					onClose={() => setAsking(false)}
					onConfirm={async (ctx) => {
						await share.removeGroup({ group: info.group }, ctx);
						// The question ended under it (Back): the person is elsewhere now.
						if (ctx.abortSignal?.aborted !== true) links.open({ kind: "workspace", workspace }, SETTINGS);
					}}
					// Counted while the question shows, not at every render of the page.
					text={t("deleteGroupText", info.name, joinedBy(members.rows, (row) => row.person).length)}
					title={t("deleteTitle", info.name)}
				/>
			) : null}
		</>
	);
}
