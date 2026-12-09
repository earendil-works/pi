// A thing row's sheet on a place's Settings face (target §20; the one rule for every row, groups mock 10, 11, 15): Open
// first, then what the reader may do with it here, its removal last in the danger colour with a line saying what it
// does.
// - A thing living here: Open, Rename (its name in place, Rename's tick), Move… and Delete (Move's tick, behind a
//   question); a fixed thing (This device, the vault) no Move or Delete, its line saying why.
// - A thing from above: Open, Override here (an override kind: the add sheet on its form, starting from this one),
//   Hide here (Hide's tick: hidden here and below; it stays where it lives; for an override kind none of the kind
//   from above applies here and below, its note in the kind's words: `thingPage`'s `hiddenLine`).

import { type KindName, type ManagedRow, type WorkspaceId, withTicks } from "@earendil-works/p4/v1";
import {
	ActionRow,
	AddThing,
	ChevronRightIcon,
	DeleteIcon,
	EditIcon,
	MoveDialog,
	MoveUpIcon,
	RowList,
	RowSheet,
	useAction,
	useHeld,
	useKindIcon,
	useMessages,
	useMessageText,
	useNames,
	useRegistry,
	useWatch,
	useWorkspace,
	VisibilityOffIcon,
} from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { ErrorLine } from "./error-line.tsx";
import { ThingKindsView } from "./kinds-view.ts";
import { page } from "./page-messages.ts";
import { ConfirmSheet } from "./row-sheet.tsx";
import { ThingPages, WorkspacePages } from "./thing-page.ts";
import { useOpenThing } from "./use-view-order.ts";

/** `row`'s sheet at `workspace`, `from` the name of the place it comes from (or lives in). */
export function ThingRowSheet({
	workspace,
	row,
	from,
	onClose,
}: {
	readonly workspace: WorkspaceId;
	readonly row: ManagedRow;
	readonly from: string;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const names = useNames();
	const icon = useKindIcon();
	const openThing = useOpenThing();
	const held = useWorkspace(workspace);
	const ref = held.kind === "ready" ? held.ref : undefined;
	const kinds = useWatch(useHeld(ThingKindsView, {})?.kinds);
	const rename = withTicks(ref, "rename");
	const move = withTicks(ref, "move");
	const hide = withTicks(ref, "hide");
	const action = useAction();
	const [open, setOpen] = useState<"move" | "delete" | "override" | undefined>(undefined);
	const name = names.thing(row.kind, row.name);
	const kind = names.kind(row.kind);
	const here = row.from === null;
	const override = !here && kinds?.[row.kind]?.override === true;
	const fixedLine = useFixedLine(workspace);
	const hiddenLine = useHiddenLine(row.kind);
	const note = here
		? row.fixed
			? fixedLine
			: move === undefined
				? undefined
				: t("deleteNote")
		: hide === undefined
			? undefined
			: override
				? hiddenLine
				: t("hideNote", from);
	return (
		<RowSheet
			data={{ "data-things-thing-sheet": row.thing }}
			Icon={icon(row.kind)}
			// A name that is its kind's title says the kind already: the line says only where.
			line={
				here
					? name === kind
						? t("livesIn", from)
						: t("kindLivesIn", kind, from)
					: name === kind
						? t("fromPlace", from)
						: t("kindFrom", kind, from)
			}
			note={note}
			onClose={onClose}
			onRename={
				here && row.letIn && rename !== undefined
					? (next, ctx) => rename.renameThing({ thing: row.thing, name: next }, ctx)
					: undefined
			}
			title={name}
		>
			{({ close, rename: startRename }) => (
				<>
					<RowList>
						{row.letIn ? (
							<ActionRow
								data={{ "data-things-row-open": row.thing }}
								Icon={ChevronRightIcon}
								label={t("open")}
								// In the view its row's facts pick, named by the address: one wave, no `Locate` first.
								onChoose={() => openThing(workspace, row.thing, row)}
								plain
							/>
						) : null}
						{here && row.letIn && rename !== undefined ? (
							<ActionRow
								data={{ "data-things-row-rename": row.thing }}
								Icon={EditIcon}
								label={t("rename")}
								onChoose={startRename}
								plain
							/>
						) : null}
						{here && !row.fixed && row.letIn && move !== undefined ? (
							<ActionRow
								data={{ "data-things-row-move": row.thing }}
								Icon={MoveUpIcon}
								label={t("moveOpen")}
								onChoose={() => setOpen("move")}
								plain
							/>
						) : null}
						{override && !row.hidden ? (
							<ActionRow
								data={{ "data-things-row-override": row.thing }}
								Icon={EditIcon}
								label={t("overrideHere")}
								onChoose={() => setOpen("override")}
								plain
							/>
						) : null}
						{here && !row.fixed && move !== undefined ? (
							<ActionRow
								danger
								data={{ "data-things-row-delete": row.thing }}
								Icon={DeleteIcon}
								label={t("delete")}
								onChoose={() => setOpen("delete")}
							/>
						) : null}
						{!here && hide !== undefined ? (
							<ActionRow
								danger
								data={{ "data-things-row-hide": row.thing }}
								Icon={VisibilityOffIcon}
								label={t("hideHere")}
								onChoose={() =>
									action.run(async (ctx) => {
										await hide.hideThing({ thing: row.thing, shown: false }, ctx);
										close();
									})
								}
							/>
						) : null}
					</RowList>
					<ErrorLine text={action.error} />
					{open === "move" ? (
						<MoveDialog
							from={workspace}
							moving="thing"
							name={name}
							onClose={() => setOpen(undefined)}
							thing={row.thing}
						/>
					) : null}
					{open === "delete" && move !== undefined ? (
						<ConfirmSheet
							act={t("delete")}
							data={{ "data-things-confirm-delete": row.thing }}
							onClose={() => setOpen(undefined)}
							onConfirm={async (ctx) => {
								await move.removeThing({ thing: row.thing }, ctx);
								close();
							}}
							text={t("deleteNote")}
							title={t("deleteTitle", name)}
						/>
					) : null}
					{open === "override" ? (
						<AddThing
							onAdded={() => {
								setOpen(undefined);
								close();
							}}
							onClose={() => setOpen(undefined)}
							start={{ kind: row.kind, overrides: row.thing }}
							workspace={workspace}
						/>
					) : null}
				</>
			)}
		</RowSheet>
	);
}

/** What hiding one of override kind `kind` from above means here: its kind's words (`hiddenLine`), else the generic. */
function useHiddenLine(kind: KindName): string {
	const { t } = useMessages(page);
	const text = useMessageText();
	const line = useRegistry(ThingPages)?.get(kind)?.value.hiddenLine;
	return line === undefined ? t("hiddenOverride") : text(line);
}

/** Why a fixed thing has no Move or Delete: its workspace kind's words (`fixedLine`), else the things layer's. */
function useFixedLine(workspace: WorkspaceId): string {
	const { t } = useMessages(page);
	const text = useMessageText();
	const pages = useRegistry(WorkspacePages);
	const held = useWorkspace(workspace);
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	const line = info === undefined ? undefined : pages?.get(info.kind)?.value.fixedLine;
	return line === undefined ? t("fixedLine") : text(line);
}
