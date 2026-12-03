// The group page (target §10, §21): the things plugin's view of groups, `things.group`, on a group's address
// (`/w/<path>/g/<group>`) and in a host's tab. Its header is the group's row as Who is here shows it from the workspace
// (`Locate`'s `people` row, the hold the page host reads too): its name, where it comes from, "Hidden here" for a Manage
// people holder, and who manages it. Its members come from `Group` for whoever its admission lets see them (its
// managers, an owner, a member present where it is put in), whole, one row per person (their rows joined by id), each
// name opening the person's page through the view host; for its manager (the tick `change`) Remove on a person with a
// row of their own to take (a provider's and a share's stay: theirs to rewrite) and Add member, a sheet with the people
// picker's persons. A reader the group's row shows to but its admission refuses reads that they can't see its members.

import { Button, Chip, Heading, PageHeader, Table } from "@earendil-works/elanor-react";
import { type Context, type Reference, withTicks } from "@earendil-works/p4/v1";
import {
	FromLabel,
	type GroupViewProps,
	SheetFrame,
	useAction,
	useLocate,
	useMessages,
	useViewHost,
	useWatch,
} from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { ActionError } from "./action-error.tsx";
import type { ManagedBy, Source } from "./contract.ts";
import { useDialog } from "./dialog.ts";
import { Group, type GroupMember } from "./group.ts";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";
import { PartyPicker } from "./party-picker.tsx";
import { type Joined, joinedById, useManagerText, useSourcesText } from "./people-lines.ts";
import pages from "./people-pages.module.css";
import { useThingHold } from "./thing-page.ts";

/** Group `group` as seen from `workspace`. */
export function GroupView({ workspace, group }: GroupViewProps) {
	const { t } = useMessages(page);
	const located = useLocate({ workspace, group });
	const held = useThingHold(Group, { group });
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
					{ref === undefined ? null : <Manager group={ref} />}
				</PageHeader.Description>
			</PageHeader.Root>
			{held.kind === "denied" ? (
				<p className={styles.faded} data-things-members-hidden="">
					{t("membersHidden")}
				</p>
			) : ref === undefined ? null : (
				<Members group={ref} workspace={workspace} />
			)}
		</div>
	);
}

/** Who manages the held group, in words. */
function Manager({ group }: { readonly group: Reference<typeof Group> }) {
	const info = useWatch(group.info);
	return info === undefined ? null : <ManagerText managedBy={info.managedBy} />;
}

/** Who manages a group (a separate component: its hook holds the managing workspace). */
function ManagerText({ managedBy }: { readonly managedBy: ManagedBy }) {
	return <span data-things-group-manager="">{useManagerText(managedBy)}</span>;
}

/** The held group's members, with Remove and Add member for its manager. */
function Members({ group, workspace }: { readonly group: Reference<typeof Group>; readonly workspace: string }) {
	const { t } = useMessages(page);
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
							{joinedById(members.rows).map((joined) => (
								<MemberRow
									joined={joined}
									key={joined.row.id}
									onRemove={
										change === undefined || !joined.sources.some(removable)
											? undefined
											: () => action.run((ctx) => change.removeMember({ person: joined.row.id }, ctx))
									}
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

/** Whether `source`'s row is one `removeMember` takes: a provider's and a share's stay (theirs to rewrite). */
function removable(source: Source): boolean {
	return source.kind !== "provider" && source.kind !== "thing";
}

/** One member: their name (opening their page here), how they came in, and Remove where it may be. */
function MemberRow({
	joined,
	workspace,
	onRemove,
}: {
	readonly joined: Joined<GroupMember>;
	readonly workspace: string;
	readonly onRemove: (() => void) | undefined;
}) {
	const { t } = useMessages(page);
	const host = useViewHost();
	const sources = useSourcesText();
	const person = joined.row.id;
	return (
		<Table.Row data-things-member={person}>
			<Table.Cell>
				<Table.CellPrimary>
					<Button
						data-things-member-open={person}
						density="compact"
						hierarchy="tertiary"
						onClick={() => host.openTarget({ kind: "person", workspace, person })}
					>
						{joined.row.name}
					</Button>
				</Table.CellPrimary>
				<Table.CellSecondary>{sources(joined.sources)}</Table.CellSecondary>
			</Table.Cell>
			{onRemove === undefined ? null : (
				<Table.Cell className={pages.action}>
					<Button data-things-member-remove={person} hierarchy="tertiary" onClick={onRemove}>
						{t("removeMember")}
					</Button>
				</Table.Cell>
			)}
		</Table.Row>
	);
}

/**
 * The Add member sheet: the persons the people picker offers in `workspace`; a pick is added and the sheet closes (it
 * ends without navigating, so `close`).
 */
function AddMember({
	workspace,
	onAdd,
	onClose,
}: {
	readonly workspace: string;
	readonly onAdd: (person: string, ctx: Context) => Promise<unknown>;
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
					label={t("search")}
					onPick={(row) =>
						action.run(async (ctx) => {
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
