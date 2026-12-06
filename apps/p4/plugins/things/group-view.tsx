// The group page (target §10, §21): the things plugin's view of groups, `@earendil-works/p4-things.group`, on a group's
// address (`/w/<path>/g/<group>`) and in a host's tab. Its header is the group's row as Who is here shows it from the
// workspace (`Locate`'s `people` row, the hold the page host reads too): its name, where it comes from, "Hidden here"
// for a Manage people holder, and who manages it. Its members come from `Group` (held with `useThingHold` naming them,
// so its first answer carries them; it tells a denial from loading) for whoever its admission lets see them (its
// managers, an owner, a member present where it is put in), whole, one row per person (their rows joined by id), each
// name opening the person's page through the view host; for its manager (the tick `change`) Remove on a person with a
// row `removeMember` takes and Add member, a sheet with the people picker's persons that takes one pick at a time. A
// reader the group's row shows to but its admission refuses (a hidden group, for a Manage people holder) reads that
// they can't see its members. On a phone a member's Remove sits under their name, a long name wraps, and both are 48 px
// touch targets.

import { Button, Chip, Heading, PageHeader, Table } from "@earendil-works/elanor-react";
import { type Context, type PersonId, type Reference, type WorkspaceId, withTicks } from "@earendil-works/p4/v1";
import {
	FromLabel,
	type GroupViewProps,
	SheetFrame,
	useAction,
	useLocate,
	useMessages,
	useNarrowViewport,
	useViewHost,
	useWatch,
} from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { ActionError } from "./action-error.tsx";
import { type ManagedBy, takenByRemoveMember } from "./contract.ts";
import { useDialog } from "./dialog.ts";
import { Group, type GroupMember } from "./group.ts";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";
import { PartyPicker } from "./party-picker.tsx";
import { type Joined, joinedBy, type PeopleTexts, useManagingWorkspace, usePeopleTexts } from "./people-lines.ts";
import pages from "./people-pages.module.css";
import { useThingHold } from "./thing-page.ts";

/** The group's hold names its members: the first answer carries them. */
const MEMBERS = { follow: ["members"] } as const;

/** Group `group` as seen from `workspace`. */
export function GroupView({ workspace, group }: GroupViewProps) {
	const { t } = useMessages(page);
	const texts = usePeopleTexts();
	const located = useLocate({ workspace, group });
	const held = useThingHold(Group, { group }, MEMBERS);
	if (located.kind !== "ready" || located.placement !== "people") return null;
	const { row } = located;
	const ref = held.kind === "ready" ? held.ref : undefined;
	return (
		<div className={pages.page} data-things-group={group}>
			<PageHeader.Root>
				<Heading level={1} size={3}>
					<span className={pages.title}>
						{row.name}
						{row.hidden ? (
							<Chip.Root data-things-group-mark="hidden" density="compact" variant="soft">
								<Chip.Label>{t("hiddenHere")}</Chip.Label>
							</Chip.Root>
						) : null}
					</span>
				</Heading>
				<PageHeader.Description>
					{row.from === null ? null : <FromLabel from={row.from} />}
					{ref === undefined ? null : <Manager group={ref} texts={texts} />}
				</PageHeader.Description>
			</PageHeader.Root>
			{held.kind === "denied" ? (
				<p className={styles.faded} data-things-members-hidden="">
					{t("membersHidden")}
				</p>
			) : ref === undefined ? null : (
				<Members group={ref} texts={texts} workspace={workspace} />
			)}
		</div>
	);
}

/** Who manages the held group, in words. */
function Manager({ group, texts }: { readonly group: Reference<typeof Group>; readonly texts: PeopleTexts }) {
	const info = useWatch(group.info);
	return info === undefined ? null : <ManagerText managedBy={info.managedBy} texts={texts} />;
}

/** Who manages a group (a component of its own: its hook holds the managing workspace). */
function ManagerText({ managedBy, texts }: { readonly managedBy: ManagedBy; readonly texts: PeopleTexts }) {
	return <span data-things-group-manager="">{texts.manager(managedBy, useManagingWorkspace(managedBy))}</span>;
}

/** The held group's members, with Remove and Add member for its manager. */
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
	const narrow = useNarrowViewport();
	const info = useWatch(group.info);
	const members = useWatch(group.members);
	const change = withTicks(group, "change");
	const action = useAction();
	const [adding, setAdding] = useState(false);
	if (members === undefined || info === undefined) return null;
	// The picker where the manager passes its admission: a workspace-managed group's own workspace (Manage people
	// there makes its manager), else this one (a people-managed group's manager is an owner).
	const pickerAt = info.managedBy.kind === "workspace" ? info.managedBy.workspace : workspace;
	return (
		<section className={styles.part} data-things-members="">
			<div className={styles.head}>
				<Heading level={2} size={5}>
					{t("members")}
				</Heading>
				{change === undefined ? null : (
					<Button data-things-add-member="" hierarchy="secondary" onClick={() => setAdding(true)}>
						{t("addMember")}
					</Button>
				)}
			</div>
			<ActionError text={action.error} />
			{members.rows.length === 0 ? (
				<p className={styles.faded}>{t("noMembers")}</p>
			) : (
				<Table.Container>
					<Table.Root>
						<Table.Body>
							{joinedBy(members.rows, (row) => row.person).map((joined) => (
								<MemberRow
									joined={joined}
									key={joined.row.person}
									narrow={narrow}
									onRemove={
										change === undefined || !joined.sources.some(takenByRemoveMember)
											? undefined
											: () => action.run((ctx) => change.removeMember({ person: joined.row.person }, ctx))
									}
									sources={texts.sources(joined.sources)}
									workspace={workspace}
								/>
							))}
						</Table.Body>
					</Table.Root>
				</Table.Container>
			)}
			{change !== undefined && adding ? (
				<AddMember
					onAdd={(person, ctx) => change.addMember({ person }, ctx)}
					onClose={() => setAdding(false)}
					workspace={pickerAt}
				/>
			) : null}
		</section>
	);
}

/**
 * One member: their name (opening their page here), how they came in (`sources`, in words), and Remove where it may be:
 * at the row's end on a wide viewport, under the name on a phone.
 */
function MemberRow({
	joined,
	sources,
	narrow,
	workspace,
	onRemove,
}: {
	readonly joined: Joined<GroupMember>;
	readonly sources: string;
	readonly narrow: boolean;
	readonly workspace: WorkspaceId;
	readonly onRemove: (() => void) | undefined;
}) {
	const { t } = useMessages(page);
	const host = useViewHost();
	const person = joined.row.person;
	const remove =
		onRemove === undefined ? null : (
			<Button
				className={narrow ? pages.touch : undefined}
				data-things-member-remove={person}
				density="compact"
				hierarchy="tertiary"
				onClick={onRemove}
			>
				{t("removeMember")}
			</Button>
		);
	return (
		<Table.Row data-things-member={person}>
			<Table.Cell>
				<Table.CellPrimary>
					<Button
						className={narrow ? `${pages.name} ${pages.touch}` : pages.name}
						data-things-member-open={person}
						density="compact"
						hierarchy="tertiary"
						onClick={() => host.openTarget({ kind: "person", workspace, person })}
					>
						{joined.row.name}
					</Button>
				</Table.CellPrimary>
				<Table.CellSecondary>{sources}</Table.CellSecondary>
				{narrow ? remove : null}
			</Table.Cell>
			{narrow || remove === null ? null : <Table.Cell className={pages.action}>{remove}</Table.Cell>}
		</Table.Row>
	);
}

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
			<div className={styles.fields} data-things-add-member-sheet="">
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
				<ActionError text={action.error} />
			</div>
		</SheetFrame>
	);
}
