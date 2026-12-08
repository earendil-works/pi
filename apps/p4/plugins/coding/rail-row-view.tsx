// The coding app's default `RailRowView` (target §20, "The rail"): one row over the rail's model. A workspace row: its
// fold (a present place, or with things on a present session), its icon (its kind's `CodingRailRows` look, else the
// kind's own), its name as a link (`hrefOf`: a plain click navigates, a modified or middle click is the browser's), the
// app it opens in when its own Opens with names another app ("Opens in <App>"), its line, and on hover or focus ⚙
// (Settings) and "+" ("+ New" there, what it made opening in the app); an inert row is its name alone. A thing row: its
// icon, its name as a link, a lock on a fixed one, greyed with where it comes from when it comes from above. Every row
// has its menu (`rail-menu.tsx`). The model's derived values go to a memoized line, so a model computed again for
// another row's change renders this row's line only for its own.

import { IconButton, SideNavigation, Tooltip } from "@earendil-works/elanor-react";
import type { MessageData } from "@earendil-works/p4/v1";
import {
	ExpandLessIcon,
	ExpandMoreIcon,
	FromLabel,
	followLink,
	LockIcon,
	NewButton,
	SettingsIcon,
	useLinkHref,
	useMessages,
	useMessageText,
	useNarrowViewport,
} from "@earendil-works/p4/v1/web";
import { type ComponentType, type MouseEvent, memo } from "react";
import type { RailRow } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./rail.module.css";
import { RowActions, RowMenuModel } from "./rail-menu.tsx";
import type { RailModel, RowLook } from "./rail-model.ts";

/** One rail row over `model` (see the file's head). */
export function RailRowViewImpl({ row, model }: { readonly row: RailRow; readonly model: RailModel }) {
	const key = row.kind === "workspace" ? row.workspace : row.thing;
	const opens = model.opensIn(row);
	const look = model.look(row);
	return (
		<RowMenuModel model={model}>
			<RowLine
				Line={look.Line}
				appIcon={opens?.own === true ? opens.Icon : undefined}
				appTitle={opens?.own === true ? opens.title : undefined}
				folds={model.folds(row)}
				href={model.hrefOf(row)}
				// The look's parts, not the look object (new per call): the line stays memoized.
				kindIcon={look.icon.kind === "kind" ? look.icon.Icon : undefined}
				rowIcon={look.icon.kind === "row" ? look.icon.Icon : undefined}
				newIn={model.newIn(row)}
				open={row.kind === "workspace" && model.expanded(row.workspace)}
				row={row}
				selected={model.selected === key}
				settings={model.settingsOf(row)}
				toggle={model.toggle}
			/>
		</RowMenuModel>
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
	settings,
	toggle,
}: {
	readonly row: RailRow;
	readonly href: string | undefined;
	readonly rowIcon: ComponentType<{ readonly row: RailRow }> | undefined;
	readonly kindIcon: ComponentType | undefined;
	readonly Line: RowLook["Line"];
	readonly appIcon: ComponentType | undefined;
	readonly appTitle: MessageData | undefined;
	readonly folds: boolean;
	readonly open: boolean;
	readonly selected: boolean;
	readonly newIn: boolean;
	readonly settings: string | undefined;
	readonly toggle: RailModel["toggle"];
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const narrow = useNarrowViewport();
	const linkHref = useLinkHref();
	if (row.kind === "workspace" && row.presence.kind === "inert")
		return (
			<span className={styles.inert} data-coding-inert={row.workspace}>
				{row.name}
			</span>
		);
	const marker = row.kind === "workspace" ? { "data-coding-row": row.workspace } : { "data-coding-thing": row.thing };
	return (
		<RowActions name={row.name} narrow={narrow} row={row}>
			{folds && row.kind === "workspace" ? (
				<IconButton
					aria-expanded={open}
					aria-label={open ? t("collapse", row.name) : t("expand", row.name)}
					className={narrow ? styles.touch : undefined}
					data-coding-fold={row.workspace}
					density="compact"
					hierarchy="tertiary"
					onClick={() => toggle(row.workspace, !open)}
				>
					{open ? <ExpandLessIcon /> : <ExpandMoreIcon />}
				</IconButton>
			) : (
				<span className={styles.foldSpace} />
			)}
			<SideNavigation.Link
				active={selected}
				className={row.kind === "thing" && row.from !== null ? styles.fromAbove : styles.link}
				// No link while the app it opens in isn't known (`hrefOf`): one given before would name the wrong app.
				data-coding-link-pending={href === undefined ? "" : undefined}
				href={href === undefined ? undefined : linkHref(href)}
				iconStart={<RowIcon kindIcon={kindIcon} row={row} rowIcon={rowIcon} />}
				onClick={href === undefined ? undefined : (event: MouseEvent) => followLink(event, href)}
				{...marker}
			>
				<span className={styles.name}>{row.name}</span>
			</SideNavigation.Link>
			{row.kind === "thing" && row.fixed ? (
				<span aria-label={t("fixed")} className={styles.mark} data-coding-fixed="" role="img" title={t("fixed")}>
					<LockIcon />
				</span>
			) : null}
			{row.kind === "thing" && row.from !== null ? (
				<span className={styles.from}>
					<FromLabel from={row.from} />
				</span>
			) : null}
			{AppIcon === undefined || appTitle === undefined ? null : (
				<OpensIn Icon={AppIcon} label={t("opensIn", text(appTitle))} />
			)}
			{Line === undefined ? null : <Line row={row} />}
			{settings === undefined ? null : (
				<IconButton
					aria-label={t("settingsOf", row.name)}
					className={`${styles.hover} ${narrow ? styles.touch : ""}`}
					data-coding-row-settings=""
					density="compact"
					hierarchy="tertiary"
					onClick={(event: MouseEvent) => followLink(event, settings)}
				>
					<SettingsIcon />
				</IconButton>
			)}
			{newIn && row.kind === "workspace" ? (
				<span className={styles.hover}>
					<NewButton look="icon" opens workspace={row.workspace} />
				</span>
			) : null}
		</RowActions>
	);
});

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

/** The other app a place opens in: its icon, labelled and with a tooltip. */
function OpensIn({ Icon, label }: { readonly Icon: ComponentType; readonly label: string }) {
	return (
		<Tooltip.Root>
			<Tooltip.Trigger
				render={<span aria-label={label} className={styles.mark} data-coding-opens-in="" role="img" />}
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
