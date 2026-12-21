// The session's elevations in its dock (target §11 "Elevations", §20 "The session frame"): a button next to Share
// while the session's agents hold any, with how many (a bolt and its count); a popover on a desktop and a sheet on a
// phone listing each (its place, who gave it, until when), Take back on each where the reader holds Share there, and
// Take back all where they hold it on more than one. The list is the World's (`useSessionElevations`), held while the
// dock shows; a sheet stays open while its last row goes, so Back still closes what is shown.

import { Button } from "@earendil-works/elanor-react";
import {
	type AgentElevation,
	NO_TIME,
	SessionElevations,
	type SessionId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	ActionRow,
	BoltIcon,
	ErrorLine,
	type PlainAccess,
	Popover,
	RowList,
	SheetFrame,
	useAction,
	useHeld,
	useMessages,
	useNarrowViewport,
	usePopup,
	useSheet,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";

/** The elevations of session `session`'s agents, in its dock (see the file's head). */
export function SessionElevated({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const sheet = useSheet();
	const popup = usePopup();
	const held = useHeld(SessionElevations, { workspace: session }, ELEVATIONS);
	const listed = held.kind === "ready" ? held.held.data.elevations.rows : undefined;
	const rows = useMemo(() => (listed === undefined ? NONE : byPlace(listed)), [listed]);
	// The held access itself, never one of its members: an action keeps what it owns (`useAction`), so a plugin apply
	// between two Take backs can't release it mid-way.
	const access = held.kind === "ready" ? held.held.plain : undefined;
	const open = sheet.isOpen(SHEET);
	if (rows.length === 0 && !open) return null;
	const label = t("elevatedCount", rows.length);
	const list = <ElevationList access={access} rows={rows} />;
	const inSheet = narrow || open;
	const trigger = (
		<Button
			aria-label={label}
			className={styles.elevatedButton}
			data-coding-elevated={String(rows.length)}
			density="compact"
			hierarchy="tertiary"
			iconStart={<BoltIcon />}
			onClick={inSheet ? () => sheet.open(SHEET) : undefined}
		>
			{rows.length}
		</Button>
	);
	if (inSheet)
		return (
			<>
				{rows.length === 0 ? null : trigger}
				{open ? (
					<SheetFrame onClose={sheet.close} title={t("elevatedTitle")}>
						{list}
					</SheetFrame>
				) : null}
			</>
		);
	return (
		<Popover.Root popup={popup}>
			<Popover.Trigger render={trigger} />
			<Popover.Portal>
				{/* Above the button: the composer is below it. */}
				<Popover.Positioner align="end" side="top" sideOffset={4}>
					<Popover.Popup
						aria-label={t("elevatedTitle")}
						className={styles.thingsPopup}
						data-coding-elevated-popup=""
					>
						{list}
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/** What the dock reads of its hold: the list. */
const ELEVATIONS = ["elevations"] as const;

/** The dock's hold of its list, whose `takeBack` takes one back (`SessionElevations`). */
type Elevations = PlainAccess<typeof SessionElevations>;

/** The list's sheet on a phone. */
const SHEET = "elevated";

/** No elevations: one array every empty list shares. */
const NONE: readonly AgentElevation[] = [];

/** `rows` by place name, the places the reader can't see last. */
function byPlace(rows: readonly AgentElevation[]): readonly AgentElevation[] {
	return rows.toSorted(
		(a, b) => Number(a.place === "") - Number(b.place === "") || a.place.localeCompare(b.place) || cmp(a.at, b.at),
	);
}

/** Two places' ids in their order: the tie-break of two of one name. */
function cmp(a: WorkspaceId, b: WorkspaceId): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * One row per elevation (its place, who gave it and until when), Take back where the reader holds Share there, Take
 * back all where they do at more than one; one write at a time, its refusal shown below.
 */
function ElevationList({
	rows,
	access,
}: {
	readonly rows: readonly AgentElevation[];
	readonly access: Elevations | undefined;
}) {
	const { t } = useMessages(messages);
	const action = useAction(access);
	const back = (workspaces: readonly WorkspaceId[]) =>
		access === undefined
			? undefined
			: action.run(async (ctx) => {
					for (const workspace of workspaces) await access.takeBack({ workspace }, ctx);
				});
	const mine = rows.filter((row) => row.takeBack).map((row) => row.at);
	return (
		<>
			<RowList data={{ "data-coding-elevated-list": "" }}>
				{rows.map((row) => (
					<ValueRow
						control={
							row.takeBack ? (
								<Button
									data-coding-elevated-take-back={row.at}
									density="compact"
									disabled={action.pending}
									hierarchy="secondary"
									onClick={() => back([row.at])}
								>
									{t("elevatedTakeBack")}
								</Button>
							) : undefined
						}
						data={{ "data-coding-elevated-row": row.at }}
						description={t.render(givenLine(row))}
						key={row.at}
						label={t("elevatedAt", row.place)}
					/>
				))}
				{mine.length > 1 ? (
					<ActionRow
						danger
						data={{ "data-coding-elevated-take-back-all": "" }}
						disabled={action.pending}
						label={t("elevatedTakeBackAll")}
						onChoose={() => back(mine)}
					/>
				) : null}
			</RowList>
			<ErrorLine text={action.error} />
		</>
	);
}

/** Who gave `row` and until when, a message per shape: a giver the reader may not know (`by` ""), no end time. */
function givenLine(row: AgentElevation) {
	if (row.until === NO_TIME)
		return row.by === "" ? messages.message("elevatedOpen") : messages.message("elevatedByOpen", row.by);
	return row.by === ""
		? messages.message("elevatedUntil", row.until)
		: messages.message("elevatedByUntil", row.by, row.until);
}
