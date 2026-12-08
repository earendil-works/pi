// This Pi's two overviews for its owners (target §20 "This Pi"; groups mock 7, 8): All groups, every group in the Pi
// with the place that manages it (`useAllGroups`), a group's row opening its page; and All invite links, every open
// link by the place it was made in (`useAllInviteLinks`), each row the same as Share's, opening the same sheet with who
// came through it and Revoke. Each a row of "This Pi", its list in a sheet (Back closes it).

import type { GroupId, PiGroupRow, PiLinkRow, WorkspaceId } from "@earendil-works/p4/v1";
import { withTicks } from "@earendil-works/p4/v1";
import {
	GroupIcon,
	LinkIcon,
	RowHeading,
	RowList,
	RowNote,
	SheetFrame,
	useAllGroups,
	useAllInviteLinks,
	useMessages,
	useViewHost,
	useWorkspace,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { useMemo, useState } from "react";
import { ActionError } from "./action-error.tsx";
import { useDialog } from "./dialog.ts";
import { LinkRowView, LinkSheet } from "./link-rows.tsx";
import { page } from "./page-messages.ts";

/** "All groups ›": every group in the Pi, in a sheet. */
export function AllGroupsRow({ pi }: { readonly pi: WorkspaceId }) {
	const { t } = useMessages(page);
	const [open, setOpen] = useState(false);
	return (
		<>
			<ValueRow
				data={{ "data-things-all-groups-open": "" }}
				Icon={GroupIcon}
				label={t("allGroups")}
				onChoose={() => setOpen(true)}
			/>
			{open ? <AllGroupsSheet onClose={() => setOpen(false)} pi={pi} /> : null}
		</>
	);
}

/** The groups by name, each with the place that manages it; a row opens the group's page there. */
function AllGroupsSheet({ pi, onClose }: { readonly pi: WorkspaceId; readonly onClose: () => void }) {
	const { t } = useMessages(page);
	const host = useViewHost();
	const { sheet, open } = useDialog(onClose);
	const listed = useAllGroups();
	const rows = useMemo(
		() => (listed.kind === "ready" ? [...listed.rows].sort((a, b) => a.name.localeCompare(b.name)) : undefined),
		[listed],
	);
	if (!open) return null;
	const manager = (row: PiGroupRow) => (row.managedBy.kind === "workspace" ? row.place : t("managedByOwnersShort"));
	const at = (row: PiGroupRow): WorkspaceId => (row.managedBy.kind === "workspace" ? row.managedBy.workspace : pi);
	return (
		<SheetFrame onClose={sheet.close} title={t("allGroups")}>
			<RowNote>{t("allGroupsLine")}</RowNote>
			<ActionError failure={listed.kind === "failed" ? listed.error : undefined} />
			{rows !== undefined && rows.length === 0 ? <RowNote>{t("noGroupsYet")}</RowNote> : null}
			<RowList data={{ "data-things-all-groups": "" }}>
				{rows?.map((row) => (
					<ValueRow
						data={{ "data-things-all-group": row.group }}
						Icon={GroupIcon}
						key={row.group}
						label={row.name}
						onChoose={() => host.openTarget({ kind: "group", workspace: at(row), group: row.group as GroupId })}
						value={manager(row)}
					/>
				))}
			</RowList>
		</SheetFrame>
	);
}

/** "All invite links ›": every open link in the Pi, in a sheet. */
export function AllLinksRow() {
	const { t } = useMessages(page);
	const [open, setOpen] = useState(false);
	return (
		<>
			<ValueRow
				data={{ "data-things-all-links-open": "" }}
				Icon={LinkIcon}
				label={t("allLinks")}
				onChoose={() => setOpen(true)}
			/>
			{open ? <AllLinksSheet onClose={() => setOpen(false)} /> : null}
		</>
	);
}

/** The open links by the place they were made in (places by name), soonest to expire first in each. */
function AllLinksSheet({ onClose }: { readonly onClose: () => void }) {
	const { t } = useMessages(page);
	const { sheet, open } = useDialog(onClose);
	const listed = useAllInviteLinks();
	const rows = listed.kind === "ready" ? listed.rows : undefined;
	const places = useMemo(() => byPlace(rows ?? []), [rows]);
	// The link whose sheet is open, by its id (its row read live from the list).
	const [shown, setShown] = useState<PiLinkRow["invite"] | undefined>(undefined);
	if (!open) return null;
	const row = rows?.find((each) => each.invite === shown);
	return (
		<SheetFrame onClose={sheet.close} title={t("allLinks")}>
			<RowNote>{t("allLinksLine")}</RowNote>
			<ActionError failure={listed.kind === "failed" ? listed.error : undefined} />
			{rows !== undefined && rows.length === 0 ? <RowNote>{t("noLinksYet")}</RowNote> : null}
			{places.map(({ place, workspace, links }) => (
				<div data-things-all-links-place={workspace} key={workspace}>
					<RowHeading>{place}</RowHeading>
					<RowList>
						{links.map((each) => (
							<LinkRowView key={each.invite} link={each.link} onOpen={() => setShown(each.invite)} />
						))}
					</RowList>
				</div>
			))}
			{shown === undefined ? null : (
				<PlacedLinkSheet onClose={() => setShown(undefined)} row={row} workspace={row?.workspace} />
			)}
		</SheetFrame>
	);
}

/** A link's sheet, Revoke through the Share of the workspace it was made in. */
function PlacedLinkSheet({
	row,
	workspace,
	onClose,
}: {
	readonly row: PiLinkRow | undefined;
	readonly workspace: WorkspaceId | undefined;
	readonly onClose: () => void;
}) {
	// Kept once known: the row leaves the list when the link goes, the sheet then closes itself.
	const [at] = useState(workspace);
	const held = useWorkspace(at);
	const share = withTicks(held.kind === "ready" ? held.ref : undefined, "share");
	if (at === undefined) return null;
	return <LinkSheet link={row?.link} onClose={onClose} share={share} workspace={at} />;
}

/** The links by place: places by name, each place's links soonest to expire first. */
function byPlace(
	rows: readonly PiLinkRow[],
): readonly { place: string; workspace: WorkspaceId; links: readonly PiLinkRow[] }[] {
	const places = new Map<WorkspaceId, { place: string; links: PiLinkRow[] }>();
	for (const row of rows) {
		const at = places.get(row.workspace) ?? { place: row.place, links: [] };
		at.links.push(row);
		places.set(row.workspace, at);
	}
	return [...places.entries()]
		.map(([workspace, { place, links }]) => ({
			place,
			workspace,
			links: links.sort((a, b) => a.link.expiresAt - b.link.expiresAt || a.invite.localeCompare(b.invite)),
		}))
		.sort((a, b) => a.place.localeCompare(b.place));
}
