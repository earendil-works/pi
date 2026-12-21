// The menu's pages over a place, a session or any other workspace (target §21, "Commands and keys"), behind the token
// `PlacePage` so another plugin's handlers answer them too (the coding app's project commands), each over the call the
// coding rail's menu makes. A handler answers one only where the reader may do it (`usePlaceActs`), so no pick here is
// refused for a missing tick; a call the server still refuses runs through the page's action, and the pick answers its
// promise, so the base's failure notice says why (the menu has closed by then). Rename: the query typed is the new
// name; under a heading naming the place as it is, one choice once a name is typed, "Rename to “…”"
// (`Workspace.setName`, Rename's). Archive: one choice, "Archive “…”", through the parent's Move (`archiveWorkspace`);
// the archived place goes from the page, which then shows the nearest place above. Delete: one choice, "Delete “…”…",
// opening the one confirm (`ConfirmSheet`), drawn by a page hold (`PlaceCommandsHold`) from a page slot the pick sets,
// since the menu's page goes as the menu closes; its act removes the place through its parent's Move
// (`removeWorkspace`). Restore: the archived workspaces of one kind below Global a restore brings back (`useArchived`,
// the archive list the rail's Archive reads, its first page), the one shown first, each "in <place>"; a pick restores
// it through its place's Move and opens it. An archived workspace is "Not available" to its reader, so the page lists
// them all, wherever the menu opened.

import { type ArchivedRow, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import {
	ArchiveIcon,
	ConfirmSheet,
	DeleteIcon,
	EditIcon,
	plugin,
	slotOf,
	UnarchiveIcon,
	useAction,
	useArchived,
	useErrorText,
	useHost,
	useLinks,
	useMessages,
	useNames,
	usePageSlot,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { CommandGroup, CommandItem, useCommandMenuQuery } from "@earendil-works/pi-roam/v1/web/commands";
import type { PlacePageProps } from "./contract.web.ts";
import { messages } from "./messages.ts";

/** `PlacePage`'s implementation: the page of `props.action` (see the file's head). */
export function PlacePageView(props: PlacePageProps) {
	switch (props.action) {
		case "rename":
			return <RenamePage place={props.place} />;
		case "archive":
			return <ArchivePage place={props.place} />;
		case "delete":
			return <DeletePage place={props.place} />;
		case "restore":
			return <RestorePage kind={props.kind} shown={props.shown} />;
	}
}

/** What the pages read of a place: its name and its parent. */
const INFO = ["info"] as const;

/** What a page reads of a parent: nothing, only its ticks. */
const NO_READ = [] as const;

/** Rename's page: the place renamed to the query. */
function RenamePage({ place }: { readonly place: WorkspaceId }) {
	const hold = useWorkspace(place, INFO);
	const query = useCommandMenuQuery();
	const { t } = useMessages(messages);
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	if (hold.kind !== "ready") return null;
	const { held } = hold;
	const name = query.trim();
	const rename = held.can.rename;
	return (
		<CommandGroup title={messages.message("renameNamed", held.data.info.name)}>
			{name === "" || rename === undefined ? null : (
				<CommandItem
					icon={EditIcon}
					onPick={() => action.run((ctx) => rename.setName({ name }, ctx))}
					title={t("renameTo", name)}
				/>
			)}
		</CommandGroup>
	);
}

/** The place and its parent's Move, once both answered: what Archive and Delete act through. */
function useParentMove(place: WorkspaceId) {
	const hold = useWorkspace(place, INFO);
	const info = hold.kind === "ready" ? hold.held.data.info : undefined;
	const above = useWorkspace(info?.parent ?? undefined, NO_READ);
	const held = above.kind === "ready" ? above.held : undefined;
	const action = useAction(held);
	if (info === undefined || info.parent === null || held?.can.move === undefined) return undefined;
	return { info, parent: info.parent, move: held.can.move, action };
}

/** Archive's page: the one choice archiving the place through its parent. */
function ArchivePage({ place }: { readonly place: WorkspaceId }) {
	const found = useParentMove(place);
	const { t } = useMessages(messages);
	if (found === undefined) return null;
	const { info, move, action } = found;
	return (
		<CommandGroup title={messages.message("archiveHeading")}>
			<CommandItem
				icon={ArchiveIcon}
				onPick={() =>
					action.run((ctx) => move.archiveWorkspace({ workspace: info.workspace, archived: true }, ctx))
				}
				title={t("archiveNamed", info.name)}
			/>
		</CommandGroup>
	);
}

/** What the confirm of a delete is opened with: the place, its parent, its name. */
type Deleting = { readonly workspace: WorkspaceId; readonly parent: WorkspaceId; readonly name: string };

/** The delete a pick asked to confirm: none while none is asked. */
const DeletingSlot = plugin("pi.sessions").pageSlot<Deleting | undefined>("deleting", { initial: undefined });

/** Delete's page: the one choice asking to delete the place, its confirm opening once the menu closed. */
function DeletePage({ place }: { readonly place: WorkspaceId }) {
	const found = useParentMove(place);
	const host = useHost();
	const { t } = useMessages(messages);
	if (found === undefined) return null;
	const { info, parent } = found;
	return (
		<CommandGroup title={messages.message("deleteHeading")}>
			<CommandItem
				icon={DeleteIcon}
				onPick={() => {
					slotOf(host, DeletingSlot).set({ workspace: info.workspace, parent, name: info.name });
				}}
				title={t("deleteNamed", info.name)}
			/>
		</CommandGroup>
	);
}

/** The page hold of the pages over a place: the confirm a delete's pick asked for, for the page's life. */
export function PlaceCommandsHold() {
	const [deleting, setDeleting] = usePageSlot(DeletingSlot);
	return deleting === undefined ? null : <DeleteConfirm deleting={deleting} onClose={() => setDeleting(undefined)} />;
}

/** The one confirm of a delete: its act removes the place through its parent's Move. */
function DeleteConfirm({ deleting, onClose }: { readonly deleting: Deleting; readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	const above = useWorkspace(deleting.parent, NO_READ);
	const move = above.kind === "ready" ? above.held.can.move : undefined;
	if (move === undefined) return null;
	return (
		<ConfirmSheet
			act={t("deleteAct")}
			onClose={onClose}
			onConfirm={(ctx) => move.removeWorkspace({ workspace: deleting.workspace }, ctx)}
			text={t("deleteText")}
			title={t("deleteTitle", deleting.name)}
		/>
	);
}

/** What Restore reads of Global: its id (a list's params name Pi by its id, not by the `PI_WORKSPACE` stand-in). */
const PI_INFO = ["info"] as const;

/** Restore's page: the archived ones of `kind` below Global, `shown` first. */
function RestorePage({ kind, shown }: Omit<Extract<PlacePageProps, { action: "restore" }>, "action">) {
	const hold = useWorkspace(PI_WORKSPACE, PI_INFO);
	const pi = hold.kind === "ready" ? hold.held.data.info.workspace : undefined;
	return pi === undefined ? null : <Archived kind={kind} pi={pi} shown={shown} />;
}

/** The archived workspaces of `kind` below Global matching the query, `shown` first. */
function Archived({
	pi,
	kind,
	shown,
}: {
	readonly pi: WorkspaceId;
	readonly kind: string;
	readonly shown: WorkspaceId | undefined;
}) {
	const archived = useArchived(pi);
	const query = useCommandMenuQuery();
	const errorText = useErrorText();
	if (archived.kind === "loading" || archived.kind === "unavailable") return null;
	if (archived.kind === "failed")
		return <CommandGroup title={messages.message("errorText", errorText(archived.error))}>{null}</CommandGroup>;
	const rows = archived.rows
		.filter((row) => row.kind === kind && rankLabel(query, row.name) > 0)
		.sort((a, b) => Number(b.workspace === shown) - Number(a.workspace === shown));
	return (
		<CommandGroup title={messages.message(rows.length === 0 ? "nothingArchived" : "archivedHeading")}>
			{rows.map((row) => (
				<ArchivedItem key={row.workspace} pi={pi} row={row} />
			))}
		</CommandGroup>
	);
}

/** An archived workspace: "in <place>" below Global, a pick restoring it through its place's Move, then opening it. */
function ArchivedItem({ row, pi }: { readonly row: ArchivedRow; readonly pi: WorkspaceId }) {
	const place = useWorkspace(row.parent, INFO);
	const { t } = useMessages(messages);
	const names = useNames();
	const links = useLinks();
	const held = place.kind === "ready" ? place.held : undefined;
	const action = useAction(held);
	const info = held?.data.info;
	const move = held?.can.move;
	if (move === undefined) return null;
	const restore = async (ctx: Parameters<typeof move.archiveWorkspace>[1]) => {
		await move.archiveWorkspace({ workspace: row.workspace, archived: false }, ctx);
		links.open({ kind: "workspace", workspace: row.workspace });
	};
	return (
		<CommandItem
			hint={row.parent === pi || info === undefined ? undefined : t("archivedIn", names.place(info.kind, info.name))}
			icon={UnarchiveIcon}
			onPick={() => action.run(restore)}
			title={row.name}
		/>
	);
}
