// The coding app's default `RailRowView` (target §20, "The rail"): one line over the rail's model.
// A present place's row holds its own `Workspace` while it shows (the app it opens in). The model's
// derived values go to a memoized line, so a model computed again for another row's change renders this row's line
// only for its own. A row's link dragged carries the row's mention (`RailModel.mentionOf`), where it has one.
import { IconButton, SideNavigation, Tooltip } from "@earendil-works/elanor-react";
import type { MessageData } from "@earendil-works/p4/v1";
import type { MentionPart } from "@earendil-works/p4/v1/mentions";
import {
	ExpandLessIcon,
	ExpandMoreIcon,
	LockIcon,
	useMessages,
	useMessageText,
	useNarrowViewport,
} from "@earendil-works/p4/v1/web";
import { dragMentions } from "@earendil-works/p4/v1/web/mentions";
import { type ComponentType, type DragEvent, memo, useMemo } from "react";
import type { RailRow } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./rail.module.css";
import { RowActions } from "./rail-menu.tsx";
import type { RailMenus, RailModel, RowLook } from "./rail-model.ts";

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
			mention={model.mentionOf(row)}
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
	toggle,
	menus,
	mention,
}: {
	readonly row: RailRow;
	readonly href: string;
	readonly mention: MentionPart | undefined;
	readonly rowIcon: ComponentType<{ readonly row: RailRow }> | undefined;
	readonly kindIcon: ComponentType | undefined;
	readonly Line: RowLook["line"];
	readonly appIcon: ComponentType | undefined;
	readonly appTitle: MessageData | undefined;
	readonly folds: boolean;
	readonly open: boolean;
	readonly selected: boolean;
	readonly toggle: RailModel["toggle"];
	readonly menus: RailMenus;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const narrow = useNarrowViewport();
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
		<RowActions Icon={SheetIcon} menus={menus} name={row.name} narrow={narrow} row={row}>
			<SideNavigation.Link
				active={selected}
				className={row.kind === "thing" && row.from !== null ? styles.fromAbove : styles.link}
				href={href}
				onDragStart={mention === undefined ? undefined : (event) => dragRow(event, row, mention, href)}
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
		</RowActions>
	);
});

/**
 * Puts `row`'s mention on a drag of its link starting (target §18, "Mentions on a drag"): a conversation's view takes it
 * as a chip; any other target its full address, as text and as a link.
 */
function dragRow(event: DragEvent, row: RailRow, mention: MentionPart, href: string): void {
	const address = new URL(href, location.href).href;
	dragMentions(event.dataTransfer, { from: row.workspace, mentions: [mention] }, address);
	event.dataTransfer.setData("text/uri-list", address);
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
