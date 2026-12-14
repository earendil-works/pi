// The coding app's default `RailRowView` (target §20, "The rail"): one line over the rail's model. A workspace row: its
// icon (its kind's `CodingRailRows` look: a session's status mark; else the kind's own, a place's folder), its name as
// a link (`linkOf`, its target by id: the base's listener follows a plain click, a modified or middle click is the
// browser's), in the link after the name the other app it opens in, if any (that app's icon, small, "Opens in <App>":
// the name keeps its place, truncating first, and a tap on the mark is the link's), after it the fold (a present place,
// or with things on a present session), its line (a session's last activity), and for a place where the reader may make
// anything "+" (the add sheet there at Recommended, what it made opening in the app; no "+" on a session); an inert row
// is its name alone. A thing row: its icon, its name as a link, greyed when it comes from above (no mark of where it
// comes from: its menu and its Settings face say so), a fixed one with a lock after its name ("Fixed: it comes with this
// place"; its menu offers no Move or Delete). Every row has its menu (`rail-menu.tsx`). A
// present place's row holds its own `Workspace` while it shows (its "+" and the app it opens in:
// `RailModel.source.useFacts`). The model's derived values go to a memoized line, so a model computed again for another
// row's change renders this row's line only for its own. The fold after the name (`RowFold`) is every rail fold's that
// opens rows below a row: a place's, a session's, a group of things' (`rail-sections.tsx`).
import { IconButton, SideNavigation, Tooltip } from "@earendil-works/elanor-react";
import type { MessageData, WorkspaceId } from "@earendil-works/p4/v1";
import {
	AddIcon,
	AddThing,
	ExpandLessIcon,
	ExpandMoreIcon,
	LockIcon,
	useMessages,
	useMessageText,
	useNarrowViewport,
} from "@earendil-works/p4/v1/web";
import { type ComponentType, memo, useMemo, useState } from "react";
import type { RailRow } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./rail.module.css";
import { RowActions } from "./rail-menu.tsx";
import type { RailMenus, RailModel, RowLook } from "./rail-model.ts";
import { useNewSession } from "./start.tsx";

/** One rail row over `model` (see the file's head). */
export function RailRowViewImpl({ row, model }: { readonly row: RailRow; readonly model: RailModel }) {
	const answer = model.source.useFacts(model.holdsOwn(row) ? row.workspace : undefined);
	const own = answer.kind === "ready" ? answer.value : undefined;
	// This row's own answers: a click or a fold elsewhere renders it again only where they change.
	const selected = model.state.useSelected(row);
	const opening = model.state.useOpening(row.workspace);
	const opens = model.opensIn(row, own);
	const look = model.look(row);
	return (
		<RowLine
			Line={look.line}
			appIcon={opens?.icon}
			appTitle={opens?.title}
			folds={model.folds(row)}
			href={model.linkOf(row)}
			// The look's parts, not the look object (new per call): the line stays memoized.
			kindIcon={look.icon.kind === "kind" ? look.icon.component : undefined}
			menus={model.menus}
			// A place row's "+" waits for its own facts: its room kept meanwhile, so nothing after it moves when it comes
			// (refused or failed: no "+").
			newIn={
				model.holdsOwn(row) && answer.kind === "loading" ? "pending" : model.newIn(row, own) ? "offered" : "none"
			}
			open={row.kind === "workspace" && opening !== "folded"}
			row={row}
			rowIcon={look.icon.kind === "row" ? look.icon.component : undefined}
			selected={selected}
			toggle={model.toggle}
		/>
	);
}

/** A row's line, given what the model derived for it: rendered again only when one of them changes. */
const RowLine = memo(function RowLine({
	row,
	href,
	rowIcon,
	kindIcon,
	Line,
	appIcon: AppIcon,
	appTitle,
	folds,
	open,
	selected,
	newIn,
	toggle,
	menus,
}: {
	readonly row: RailRow;
	readonly href: string;
	readonly rowIcon: ComponentType<{ readonly row: RailRow }> | undefined;
	readonly kindIcon: ComponentType | undefined;
	readonly Line: RowLook["line"];
	readonly appIcon: ComponentType | undefined;
	readonly appTitle: MessageData | undefined;
	readonly folds: boolean;
	readonly open: boolean;
	readonly selected: boolean;
	/** "+": offered, not (`none`), or its row's facts not in yet (`pending`: its room kept, the button hidden). */
	readonly newIn: "offered" | "none" | "pending";
	readonly toggle: RailModel["toggle"];
	readonly menus: RailMenus;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const narrow = useNarrowViewport();
	const [adding, setAdding] = useState(false);
	// The row's icon as a component of its own, for its menu's sheet: one per row and look.
	const SheetIcon = useMemo(
		() =>
			function SheetIcon() {
				return <RowIcon kindIcon={kindIcon} row={row} rowIcon={rowIcon} />;
			},
		[row, kindIcon, rowIcon],
	);
	if (row.kind === "workspace" && row.presence.kind === "inert")
		return (
			<span className={styles.inert} data-coding-inert={row.workspace}>
				{row.name}
			</span>
		);
	const marker = row.kind === "workspace" ? { "data-coding-row": row.workspace } : { "data-coding-thing": row.thing };
	const opensIn = AppIcon === undefined || appTitle === undefined ? undefined : t("opensIn", text(appTitle));
	return (
		<>
			<RowActions Icon={SheetIcon} menus={menus} name={row.name} narrow={narrow} row={row}>
				<SideNavigation.Link
					active={selected}
					className={row.kind === "thing" && row.from !== null ? styles.fromAbove : styles.link}
					href={href}
					iconStart={<RowIcon kindIcon={kindIcon} row={row} rowIcon={rowIcon} />}
					// The mark's span is hidden from assistive technology: the link says where it opens.
					aria-description={opensIn}
					iconEnd={
						AppIcon === undefined || opensIn === undefined ? undefined : (
							<RowMark data={{ "data-coding-opens-in": "" }} Icon={AppIcon} label={opensIn} />
						)
					}
					{...marker}
				>
					<span className={styles.name} data-coding-row-name="">
						{row.name}
					</span>
				</SideNavigation.Link>
				{row.kind === "thing" && row.fixed ? (
					<RowMark data={{ "data-coding-fixed": "" }} Icon={LockIcon} label={t("fixed")} />
				) : null}
				{folds && row.kind === "workspace" ? (
					<RowFold
						data={{ "data-coding-fold": row.workspace }}
						name={row.name}
						narrow={narrow}
						onToggle={(next) => toggle(row.workspace, next)}
						open={open}
					/>
				) : null}
				<span className={styles.fill} />
				{Line === undefined ? null : <Line row={row} />}
				{newIn !== "none" && row.kind === "workspace" ? (
					<IconButton
						aria-hidden={newIn === "pending" ? true : undefined}
						aria-label={t("newInPlace", row.name)}
						className={`${narrow ? styles.touch : ""}${newIn === "pending" ? ` ${styles.pending}` : ""}`}
						data-coding-row-new={newIn === "offered" ? row.workspace : undefined}
						density="compact"
						disabled={newIn === "pending"}
						hierarchy="tertiary"
						onClick={() => setAdding(true)}
						tabIndex={newIn === "pending" ? -1 : undefined}
					>
						<AddIcon />
					</IconButton>
				) : null}
			</RowActions>
			{/* The sheet sits beside the row, not in it: its events never reach the row's menu triggers. */}
			{adding && row.kind === "workspace" ? (
				<AddAt onDone={() => setAdding(false)} workspace={row.workspace} />
			) : null}
		</>
	);
});

/**
 * The add sheet at a row's place, "New session" opening the start screen there: the start opener is read only while the
 * sheet shows (it changes with each move in the app, so a row reading it would render at every move).
 */
function AddAt({ workspace, onDone }: { readonly workspace: WorkspaceId; readonly onDone: () => void }) {
	const newSession = useNewSession();
	return <AddThing instead={newSession} onAdded={onDone} onClose={onDone} opens workspace={workspace} />;
}

/**
 * A row's fold, after its name: open (▴) or folded (▾), "Show what is in <name>" / "Hide what is in <name>";
 * `onToggle` gets the state it asks for.
 */
export function RowFold({
	name,
	open,
	narrow,
	onToggle,
	data,
}: {
	readonly name: string;
	readonly open: boolean;
	readonly narrow: boolean;
	readonly onToggle: (open: boolean) => void;
	readonly data: Readonly<Record<`data-${string}`, string>>;
}) {
	const { t } = useMessages(messages);
	return (
		<IconButton
			aria-expanded={open}
			aria-label={open ? t("collapse", name) : t("expand", name)}
			className={narrow ? styles.touch : undefined}
			density="compact"
			hierarchy="tertiary"
			onClick={() => onToggle(!open)}
			{...data}
		>
			{open ? <ExpandLessIcon /> : <ExpandMoreIcon />}
		</IconButton>
	);
}

/** A row's icon: its kind's `CodingRailRows` one, given the row, else the kind's own. */
function RowIcon({
	row,
	rowIcon: RowOwn,
	kindIcon: KindOwn,
}: {
	readonly row: RailRow;
	readonly rowIcon: ComponentType<{ readonly row: RailRow }> | undefined;
	readonly kindIcon: ComponentType | undefined;
}) {
	if (RowOwn !== undefined) return <RowOwn row={row} />;
	return KindOwn === undefined ? null : <KindOwn />;
}

/** A small mark on a row, with its label as its tooltip: the other app it opens in ("Opens in <App>"), a fixed thing. */
function RowMark({
	Icon,
	label,
	data,
}: {
	readonly Icon: ComponentType;
	readonly label: string;
	readonly data: Readonly<Record<`data-${string}`, string>>;
}) {
	return (
		<Tooltip.Root>
			<Tooltip.Trigger render={<span aria-label={label} className={styles.opensIn} role="img" {...data} />}>
				<Icon />
			</Tooltip.Trigger>
			<Tooltip.Portal>
				<Tooltip.Positioner>
					<Tooltip.Popup>{label}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}
