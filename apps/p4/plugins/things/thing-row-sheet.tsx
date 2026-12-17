// A thing row's sheet on a place's Settings face (target §20): the row's ⋯ opens it, its tap the thing's Settings face.
// The ⋯ shows only where the sheet holds an action for the reader (`row-actions.ts`, the rule its rows are drawn by).

import type { ConfigLayer, KeptFrom, KindName, ManagedRow, MessageData, WorkspaceId } from "@earendil-works/p4/v1";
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
	useKindIcon,
	useMessages,
	useMessageText,
	useNames,
	useRegistry,
	useWorkspace,
	VisibilityOffIcon,
} from "@earendil-works/p4/v1/web";
import { ThingPages, useOpenThing, WorkspacePages } from "@earendil-works/p4/v1/web/kit";
import { type ComponentProps, useMemo, useState } from "react";
import type { ThingRowActions } from "./contract.web.ts";
import { ErrorLine } from "./error-line.tsx";
import { type LockedSeeds, useLockedSeeds } from "./file-policy-lines.tsx";
import { useKindsData } from "./kinds-data.ts";
import { page } from "./page-messages.ts";
import { useSheetActions } from "./row-actions.ts";
import { ConfirmSheet } from "./row-sheet.tsx";
import { INFO } from "./workspace-info.ts";

export function ThingRowActionsView(props: ComponentProps<typeof ThingRowActions>) {
	const locked = useLockedSeeds();
	return <ThingRowSheet {...props} destination="view" locked={locked} />;
}

/**
 * `row`'s sheet at `workspace`, `from` the name of the place it comes from (or lives in). `destination`, where the
 * row's own tap goes: the thing's Settings face (`"settings"`: Open only for a kind with a view of its own, a
 * configuration kind's Settings face being all it opens to) or the thing (`"view"`: Open for every thing let in).
 */
export function ThingRowSheet({
	workspace,
	row,
	locked,
	destination,
	from,
	onClose,
	onOpen,
}: {
	readonly workspace: WorkspaceId;
	readonly row: ManagedRow;
	readonly locked: LockedSeeds;
	readonly destination: "settings" | "view";
	readonly from: string;
	readonly onClose: () => void;
	readonly onOpen?: () => void;
}) {
	const { t } = useMessages(page);
	const names = useNames();
	const icon = useKindIcon();
	const openThing = useOpenThing();
	const pageOfKind = useRegistry(ThingPages)?.get(row.kind)?.value;
	const held = useWorkspace(workspace, NO_READ);
	const ready = held.kind === "ready" ? held.held : undefined;
	const rename = ready?.can.rename;
	const move = ready?.can.move;
	const hide = ready?.can.hide;
	// What the sheet offers, by the rule a row asks before giving its ⋯.
	const asked = useMemo(() => [row], [row]);
	const shows = useSheetActions(workspace, asked, destination, locked)(row);
	// The note follows the kind, not the offer: one of an `override` kind hides its kind also where Override here isn't
	// offered (session defaults in a session).
	const overrides = useKindsData(KINDS)?.kinds[row.kind]?.override === true;
	const action = useAction(ready);
	const [open, setOpen] = useState<"move" | "delete" | "override" | undefined>(undefined);
	const name = names.thing(row.kind, row.name);
	const kind = names.kind(row.kind);
	const here = row.from === null;
	const fixedLine = useFixedLine(workspace);
	const text = useMessageText();
	const hiddenLine = pageOfKind?.hiddenLine === undefined ? t("hiddenOverride") : text(pageOfKind.hiddenLine);
	const note =
		row.blocked !== null
			? text(blockedLine(row.blocked))
			: here
				? row.fixed
					? fixedLine?.line
					: row.kept !== null
						? text(keptLine(row.kept))
						: move === undefined
							? undefined
							: t("deleteNote")
				: !shows.hide
					? undefined
					: overrides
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
				shows.rename && rename !== undefined
					? (next, ctx) => rename.renameThing({ thing: row.thing, name: next }, ctx)
					: undefined
			}
			title={name}
		>
			{({ close, rename: startRename }) => (
				<>
					<RowList>
						{shows.open ? (
							<ActionRow
								data={{ "data-things-row-view": row.thing }}
								Icon={ChevronRightIcon}
								label={t("open")}
								// In the view its row's facts pick, named by the address: one wave, no `Locate` first.
								onChoose={() => {
									if (onOpen === undefined) openThing(workspace, row.thing, row);
									else {
										close();
										onOpen();
									}
								}}
								plain
							/>
						) : null}
						{shows.rename ? (
							<ActionRow
								data={{ "data-things-row-rename": row.thing }}
								Icon={EditIcon}
								label={t("rename")}
								onChoose={startRename}
								plain
							/>
						) : null}
						{shows.move ? (
							<ActionRow
								data={{ "data-things-row-move": row.thing }}
								Icon={MoveUpIcon}
								label={t("moveOpen")}
								onChoose={() => setOpen("move")}
								plain
							/>
						) : null}
						{shows.override ? (
							<ActionRow
								data={{ "data-things-row-override": row.thing }}
								Icon={EditIcon}
								label={t("overrideHere")}
								onChoose={() => setOpen("override")}
								plain
							/>
						) : null}
						{shows.remove ? (
							<ActionRow
								danger
								data={{ "data-things-row-delete": row.thing }}
								Icon={DeleteIcon}
								label={t("delete")}
								onChoose={() => setOpen("delete")}
							/>
						) : null}
						{shows.hide && hide !== undefined ? (
							<ActionRow
								danger
								data={{ "data-things-row-hide": row.thing }}
								disabled={action.pending}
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

/**
 * Why a fixed thing of `workspace` has no Move or Delete (target §8, "Things a workspace is made with"): worded by the
 * kind of `workspace`, the workspace it belongs to (`workspacePage`'s `fixedLine`), else the things layer's generic
 * one, with that kind; `undefined` until the kind is known, so the line never changes its words. The row sheet's note
 * and the thing's Settings face both say it so.
 */
export function useFixedLine(workspace: WorkspaceId): { readonly kind: KindName; readonly line: string } | undefined {
	const { t } = useMessages(page);
	const text = useMessageText();
	const pages = useRegistry(WorkspacePages);
	const held = useWorkspace(workspace, INFO);
	const info = held.kind === "ready" ? held.held.data.info : undefined;
	if (info === undefined || pages === undefined) return undefined;
	const line = pages.get(info.kind)?.value.fixedLine;
	return { kind: info.kind, line: line === undefined ? t("fixedLine") : text(line) };
}

/**
 * Why a kept thing has no Move or Delete (target §8, "Kept things"): where it is set, by the layer of its file's entry,
 * and to edit the file. The row sheet's note and the thing's Settings face both say it so.
 */
export function keptLine(kept: KeptFrom): MessageData {
	return page.message(KEPT_LINE[kept.layer], kept.file);
}

/** Why device policy holds a row's thing back (a list row's `blocked`). */
export type RowBlock = NonNullable<ManagedRow["blocked"]>;

/**
 * Why device policy holds a thing back (target §4, "Device policy"), as a manager's row and its Settings face say it:
 * not allowed by a layer, being checked or applied, a lock that can't be applied or that keeps another thing, or its
 * plugin missing.
 */
export function blockedLine(block: RowBlock): MessageData {
	const by = block.by ?? "";
	switch (block.reason) {
		case "noMake":
		case "notListed":
		case "notAllowed":
		case "invalid":
			return page.message("blockedByPolicy", by);
		case "checking":
			return page.message("blockedChecking");
		case "applying":
			return page.message("blockedApplying");
		case "unapplied":
			return page.message("blockedUnapplied", by);
		case "locked":
			return page.message("blockedNotAppliedHere", by);
		case "unregistered":
		case "gone":
			return page.message("notAvailable");
	}
}

/** A kept thing's line, by its layer. */
const KEPT_LINE = {
	admin: "keptAdmin",
	organization: "keptOrganization",
	pi: "keptPi",
} as const satisfies Readonly<Record<ConfigLayer, string>>;

/** A hold reading no member. */
const NO_READ = [] as const;

/** What the sheet reads of the kinds' data: whether a row's kind overrides. */
const KINDS = ["kinds"] as const;
