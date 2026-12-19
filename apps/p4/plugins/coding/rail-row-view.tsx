// The coding app's default `RailRowView` (target §20, "The rail"): one line over the rail's model, on the rail's row
// grid (rail.module.css: the lead the model decides, a place's fold, an icon or none; the name; the end, one cell of
// its words or its mark).
// A present place's row holds its own `Workspace` while it shows (the app it opens in). The model's derived values go
// to a memoized line, so a model computed again for another row's change renders this row's line only for its own. A
// row's link dragged carries the row's mention (`RailModel.mentionOf`), where it has one.
import { IconButton, SideNavigation, Tooltip } from "@earendil-works/elanor-react";
import type { MessageData, WorkspaceId } from "@earendil-works/p4/v1";
import type { MentionPart } from "@earendil-works/p4/v1/mentions";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	FolderIcon,
	FolderOpenIcon,
	KeyboardArrowDownIcon,
	useMessages,
	useMessageText,
	usePreHold,
} from "@earendil-works/p4/v1/web";
import { dragMentions } from "@earendil-works/p4/v1/web/mentions";
import {
	type ComponentType,
	type DragEvent,
	memo,
	type ReactNode,
	useCallback,
	useMemo,
	useRef,
	useState,
} from "react";
import type { RailRow } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./rail.module.css";
import { RailAccess } from "./rail-access.tsx";
import { usePendingRow } from "./rail-data.tsx";
import { RowActions } from "./rail-menu.tsx";
import type { LevelSource, RailMenus, RailModel, RowLook } from "./rail-model.ts";
import { SessionPress, useFailure } from "./session-rows.tsx";

/** One rail row over `model` (see the file's head). */
export function RailRowViewImpl({ row, model }: { readonly row: RailRow; readonly model: RailModel }) {
	const answer = model.source.useFacts(model.holdsOwn(row) ? row.workspace : undefined);
	const own = answer.kind === "ready" ? answer.value : undefined;
	// This row's own answers: a click or a fold elsewhere renders it again only where they change.
	const selected = model.state.useSelected(row);
	const opening = model.state.useOpening(row.workspace);
	const opens = model.opensIn(row, own);
	const look = model.look(row);
	const preHold = usePreHold();
	// A press, before its click: what the row's screen holds first is asked for already.
	const press = useCallback(() => model.press(row, preHold), [model, row, preHold]);
	return (
		<RowLine
			Line={look.line}
			Mark={look.mark}
			appIcon={opens?.icon}
			appTitle={opens?.title}
			address={model.addressOf}
			href={model.linkOf(row)}
			// A plugin may reuse this slot. A press belongs to the row, not the slot.
			key={row.kind === "workspace" ? row.workspace : row.thing}
			// The look's parts, not the look object (new per call): the line stays memoized.
			kindIcon={look.icon.kind === "kind" ? look.icon.component : undefined}
			lead={look.lead}
			menus={model.menus}
			mention={model.mentionOf(row)}
			// An inert place's level always shows below it.
			open={row.kind === "workspace" && (row.presence.kind === "inert" || opening !== "folded")}
			press={press}
			row={row}
			rowIcon={look.icon.kind === "row" ? look.icon.component : undefined}
			selected={selected}
			source={model.source}
			toggle={model.toggle}
		/>
	);
}

/** A row's line, given what the model derived for it: rendered again only when one of them changes. */
const RowLine = memo(function RowLine({
	row,
	href,
	address,
	rowIcon,
	kindIcon,
	Line,
	Mark,
	appIcon: AppIcon,
	appTitle,
	lead: leadKind,
	open,
	selected,
	toggle,
	menus,
	mention,
	source,
	press,
}: {
	readonly row: RailRow;
	readonly href: string;
	readonly press: () => void;
	readonly address: RailModel["addressOf"];
	readonly mention: MentionPart | undefined;
	readonly rowIcon: ComponentType<{ readonly row: RailRow }> | undefined;
	readonly kindIcon: ComponentType | undefined;
	readonly Line: RowLook["line"];
	readonly Mark: RowLook["mark"];
	readonly appIcon: ComponentType | undefined;
	readonly appTitle: MessageData | undefined;
	readonly lead: RowLook["lead"];
	readonly open: boolean;
	readonly selected: boolean;
	readonly toggle: RailModel["toggle"];
	readonly menus: RailMenus;
	readonly source: LevelSource;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const failure = useFailure(row);
	const pending = usePendingRow(row);
	const [pointer, setPointer] = useState<number>();
	const link = useRef<HTMLAnchorElement>(null);
	// An open place shows its icon's open form where it has one (a folder opened).
	const shownKind = open && kindIcon !== undefined ? (OPEN_FORMS.get(kindIcon) ?? kindIcon) : kindIcon;
	// The row's icon as a component of its own, for its menu's sheet: one per row and look.
	const SheetIcon = useMemo(
		() =>
			function SheetIcon() {
				return <RowIcon kindIcon={kindIcon} row={row} rowIcon={rowIcon} />;
			},
		[row, kindIcon, rowIcon],
	);
	const icon = <RowIcon kindIcon={shownKind} row={row} rowIcon={rowIcon} />;
	const lead = leadOf(leadKind, icon, row, open, toggle);
	if (row.kind === "workspace" && row.presence.kind === "inert") {
		// The link can go away mid-press. A later grant must not resume that press.
		if (pointer !== undefined) setPointer(undefined);
		return (
			<span className={`${styles.line} ${styles.inert}`} data-coding-inert={row.workspace}>
				{lead}
				<span className={styles.name}>{row.name}</span>
			</span>
		);
	}
	const marker = row.kind === "workspace" ? { "data-coding-row": row.workspace } : { "data-coding-thing": row.thing };
	const opensIn = AppIcon === undefined || appTitle === undefined ? undefined : t("opensIn", text(appTitle));
	// Where it opens, and a failed row's failure: ⋯ takes its mark's place on a hover, so its link says it too.
	const description = failure === null ? opensIn : opensIn === undefined ? failure : `${opensIn}. ${failure}`;
	return (
		<RowActions
			Icon={SheetIcon}
			link={link}
			lead={lead}
			away={opensIn !== undefined}
			end={<RowEnd Line={Line} row={row} source={source} />}
			menus={menus}
			row={row}
			status={Mark === undefined ? undefined : <Mark row={row} />}
		>
			{(events) => (
				<SideNavigation.Link
					{...events}
					active={selected}
					ref={link}
					className={styles.link}
					href={href}
					onDragStart={mention === undefined ? undefined : (event) => dragRow(event, row, mention, address(href))}
					// Keyboard and assistive activation click the link without a pointer press.
					onClick={(event) => {
						events.onClick?.(event);
						if (event.detail !== 0 || event.defaultPrevented || event.button !== 0) return;
						if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
						press();
					}}
					// The primary button's or a touch's press: the click that follows opens the row.
					onPointerDown={(event) => {
						events.onPointerDown?.(event);
						if (event.button !== 0) return;
						press();
						if (event.isPrimary && row.kind === "workspace" && row.workspaceKind === SessionWorkspace.name)
							setPointer(event.pointerId);
					}}
					// The mark's span is hidden from assistive technology: the link says where it opens.
					aria-description={description}
					iconEnd={
						AppIcon === undefined || opensIn === undefined ? undefined : (
							<OpensIn Icon={AppIcon} label={opensIn} />
						)
					}
					{...marker}
				>
					{pointer === undefined ? null : (
						<SessionPress pointer={pointer} setPointer={setPointer} workspace={row.workspace} />
					)}
					{/* The name, then the place's own access right after it (a lock, people), never pushed off by a long name. */}
					{/* The link's own aria-busy is for Rename: it tells the incoming composer not to take focus. */}
					<span className={styles.nameLine} aria-busy={pending || undefined}>
						<span className={styles.name} data-coding-row-name="">
							{row.name}
						</span>
						{row.kind === "workspace" && row.access !== undefined ? <RailAccess access={row.access} /> : null}
					</span>
				</SideNavigation.Link>
			)}
		</RowActions>
	);
});

/** Icons with an open form, drawn while their row is open. */
const OPEN_FORMS: ReadonlyMap<ComponentType, ComponentType> = new Map([[FolderIcon, FolderOpenIcon]]);

/** A row's lead as the model decided it (`RowLead`): its fold around `icon`, `icon` alone, or nothing. */
function leadOf(
	lead: RowLook["lead"],
	icon: ReactNode,
	row: RailRow,
	open: boolean,
	toggle: RailModel["toggle"],
): ReactNode {
	switch (lead) {
		case "fold":
			return (
				<FoldLead
					data={{ "data-coding-fold": row.workspace }}
					name={row.name}
					onToggle={(next) => toggle(row.workspace, next)}
					open={open}
				>
					{icon}
				</FoldLead>
			);
		case "icon":
			return <span className={styles.lead}>{icon}</span>;
		case "none":
			return null;
	}
}

/**
 * Puts `row`'s mention on a drag of its link starting (target §18, "Mentions on a drag"): a conversation's view takes it
 * as a chip; any other target its full `address` (`RailModel.addressOf`), as text and as a link.
 */
function dragRow(event: DragEvent, row: RailRow, mention: MentionPart, address: string): void {
	dragMentions(event.dataTransfer, { from: row.workspace, mentions: [mention] }, address);
	event.dataTransfer.setData("text/uri-list", address);
}

/**
 * A place's lead as its fold: its icon at rest, a chevron (› folded, ⌄ open) while the row is hovered or the fold has
 * the keyboard's focus, and always on a device without hover (rail.module.css). "Show what is in <name>" / "Hide what
 * is in <name>"; `onToggle` gets the state it asks for.
 */
function FoldLead({
	name,
	open,
	onToggle,
	data,
	children,
}: {
	readonly name: string;
	readonly open: boolean;
	readonly onToggle: (open: boolean) => void;
	readonly data: Readonly<Record<`data-${string}`, string>>;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	return (
		<IconButton
			aria-expanded={open}
			aria-label={open ? t("collapse", name) : t("expand", name)}
			className={styles.foldLead}
			density="compact"
			hierarchy="tertiary"
			onClick={() => onToggle(!open)}
			{...data}
		>
			<span className={styles.leadIcon}>{children}</span>
			<span aria-hidden className={styles.chevron}>
				<KeyboardArrowDownIcon />
			</span>
		</IconButton>
	);
}

/**
 * A row's end: its kind's line (a session's time), else a thing's kind where its name alone doesn't tell it from
 * another's, and where it comes from unless that is Pi ("Global": where most come from, said by the "Inherited" fold
 * already): "Model provider · p3"; else nothing.
 */
function RowEnd({
	row,
	Line,
	source,
}: {
	readonly row: RailRow;
	readonly Line: RowLook["line"];
	readonly source: LevelSource;
}) {
	if (Line !== undefined) return <Line row={row} />;
	if (row.kind !== "thing") return null;
	const kind = row.kindTitle === undefined ? null : <span data-coding-thing-kind="">{row.kindTitle}</span>;
	return row.from !== null && row.from !== row.path[0] ? <Origin from={row.from} kind={kind} source={source} /> : kind;
}

/**
 * The place an inherited thing comes from, by its name (its name alone held: `useName`), after its kind (if shown); its
 * kind alone until the name is in, or where it can't be read.
 */
function Origin({
	from,
	kind,
	source,
}: {
	readonly from: WorkspaceId;
	readonly kind: ReactNode;
	readonly source: LevelSource;
}) {
	const answer = source.useName(from);
	if (answer.kind !== "ready") return kind;
	return (
		<>
			{kind}
			{kind === null ? null : " · "}
			<span data-coding-thing-from={from}>{answer.value}</span>
		</>
	);
}

/** A row's icon (its lead, its sheet's head): its kind's `CodingRailRows` one, given the row, else the kind's own. */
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

/** The other app a row opens in ("Opens in <App>"): its icon after the name, its label as its tooltip. */
function OpensIn({ Icon, label }: { readonly Icon: ComponentType; readonly label: string }) {
	return (
		<Tooltip.Root>
			<Tooltip.Trigger
				render={<span aria-label={label} className={styles.opensIn} data-coding-opens-in="" role="img" />}
			>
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
