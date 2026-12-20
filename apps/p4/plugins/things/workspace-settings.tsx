// A workspace's Settings face (target §18 `Settings`, §20 "Workspace Settings"): one screen, every control applying
// at once.
// The face reads the management listing whole and groups and filters it on the page; which groups are open is the
// face's own state, never stored or in the address. A reader inert here (only on the path to where they are present)
// sees nothing.

import { Button } from "@earendil-works/elanor-react";
import {
	compareNames,
	type KindName,
	type KindView,
	type ManagedRow,
	type OpensWith,
	type ThingId,
	ThingKindsView,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import {
	ActionRow,
	AddIcon,
	AddThing,
	ArchiveIcon,
	ChevronRightIcon,
	ChoiceRow,
	DeleteIcon,
	GroupIcon,
	groupRows,
	LockIcon,
	MoveDialog,
	overrideStateOf,
	type PiSetting,
	PiSettings,
	RowHeading,
	RowList,
	RowNote,
	RowSheet,
	SettingsIcon,
	type SettingsManage,
	SwitchRow,
	useAction,
	useHeld,
	useKindGrouping,
	useKindIcon,
	useLinks,
	useLocate,
	useManagedThings,
	useMe,
	useMessages,
	useMessageText,
	useNames,
	useNarrowViewport,
	useRegistry,
	useWorkspace,
	ValueRow,
	VisibilityOffIcon,
} from "@earendil-works/p4/v1/web";
import {
	type KindGroup,
	type RowData,
	useOpenThing,
	type WorkspaceFaceShown,
	WorkspacePages,
	workspaceFaceOf,
} from "@earendil-works/p4/v1/web/kit";
import { type ComponentProps, memo, type ReactNode, useMemo, useState } from "react";
import { AccountRows } from "./account-rows.tsx";
import type { WorkspaceSettingsPane } from "./contract.web.ts";
import { ErrorLine } from "./error-line.tsx";
import { type LockedSeeds, useLockedSeeds } from "./file-policy-lines.tsx";
import { OpensWithRow, useOpensWithChoices } from "./opens-with-choice.tsx";
import { page } from "./page-messages.ts";
import { AllGroupsRow, AllLinksRow, AllPeopleRow } from "./pi-overviews.tsx";
import { useSheetActions } from "./row-actions.ts";
import { ConfirmSheet } from "./row-sheet.tsx";
import { FoldRow, type RowAct } from "./rows.tsx";
import { SETTINGS, SettingsUp } from "./settings-up.tsx";
import { ShareRows } from "./share-rows.tsx";
import { ThingRowMenu, ThingRowSheet } from "./thing-row-sheet.tsx";
import styles from "./thing-settings.module.css";
import { PlaceName } from "./thing-title.tsx";
import { TitleInPlace } from "./title-in-place.tsx";
import { PageHeader } from "./titled-page.tsx";
import { INFO } from "./workspace-info.ts";

/** Workspace `workspace`'s Settings face, its Manage rows those `manage` names (see the file's head). */
export function WorkspaceSettings({
	workspace,
	titled,
	manage,
}: {
	readonly workspace: WorkspaceId;
	readonly titled?: "host";
	readonly manage: readonly SettingsManage[];
}) {
	// Another workspace is another face.
	return <Face key={workspace} manage={manage} titled={titled} workspace={workspace} />;
}

type PaneProps = ComponentProps<typeof WorkspaceSettingsPane>;

/** Reuses the workspace's Settings parts in a flat list or a Manage detail. */
export function WorkspaceSettingsPaneView({ page, workspace, manage, omitKinds }: PaneProps) {
	return <Face key={workspace} manage={manage} omitKinds={omitKinds} pane={page} workspace={workspace} />;
}

/** The face (see the file's head). */
function Face({
	workspace,
	titled,
	manage,
	pane,
	omitKinds,
}: {
	readonly workspace: WorkspaceId;
	readonly titled?: "host";
	readonly manage: readonly SettingsManage[];
	readonly pane?: PaneProps["page"];
	readonly omitKinds?: PaneProps["omitKinds"];
}) {
	const { t } = useMessages(page);
	const names = useNames();
	const held = useWorkspace(workspace, INFO);
	const ready = held.kind === "ready" ? held.held : undefined;
	const info = ready?.data.info;
	const managed = useManagedThings(workspace);
	// The same path as Opens with, not another Workspace hold per origin.
	const located = useLocate({ kind: "workspace", workspace });
	const origins = useMemo(() => {
		if (located.kind !== "ready") return undefined;
		return new Map(located.path.map((step) => [step.workspace, names.place(step.kind, step.name)]));
	}, [located, names]);
	const kindsView = useHeld(ThingKindsView, {}, KINDS);
	// Hide needs the locks, but their hold needs no row: send it with the lists, not a round trip later.
	const locked = useLockedSeeds();
	const kinds = kindsView.kind === "ready" ? kindsView.held.data.kinds : undefined;
	const pages = useRegistry(WorkspacePages);
	const me = useMe();
	const links = useLinks();
	const [adding, setAdding] = useState(false);
	// The lists below are memo parts given values made once per change of what they are made of (the rows, the kinds,
	// the face), never of the place's `info`: a rename renders the head alone.
	const managedRows = managed.kind === "ready" ? managed.rows : undefined;
	const rows = useMemo(
		() => (omitKinds === undefined ? managedRows : managedRows?.filter((row) => !omitKinds.has(row.kind))),
		[managedRows, omitKinds],
	);
	const kind = info?.kind;
	const face = useMemo(
		() => (pages === undefined || kind === undefined ? undefined : workspaceFaceOf(pages.get(kind)?.value)),
		[pages, kind],
	);
	// What the face and the host both offer.
	const offered = useMemo(() => face?.manage.filter((item) => manage.includes(item)) ?? [], [face, manage]);
	const shown = useMemo(
		() => (rows === undefined || kinds === undefined ? undefined : inEffect(rows, kinds)),
		[rows, kinds],
	);
	const hidden = useMemo(() => rows?.filter((row) => row.from !== null && row.hidden) ?? [], [rows]);
	if (info?.present !== true || face === undefined) return null;
	const pi = info.parent === null;
	// The parent, named from the face's path (Pi down to here), not a hold of its own.
	const parent = located.kind === "ready" ? located.path.at(-2) : undefined;
	const parentName = parent === undefined ? undefined : names.place(parent.kind, parent.name);
	const owner = me?.kind === "person" && me.owner;
	const things =
		shown === undefined ? null : (
			<KindGroups
				desktopMenus={pane?.kind === "things" || (pi && pane === undefined)}
				order={pane?.kind === "things" ? "flat" : "name"}
				origins={origins}
				idle={shown.idle}
				locked={locked}
				place={names.place(info.kind, info.name)}
				rows={shown.rows}
				workspace={workspace}
			/>
		);
	const newHere =
		shown === undefined || ready?.can.make === undefined ? null : (
			<ActionRow
				data={{ "data-things-new-here": "" }}
				Icon={AddIcon}
				label={t("newHere")}
				onChoose={() => setAdding(true)}
			/>
		);
	const inherit = offered.includes("inheritThings") ? (
		<InheritThings parent={parentName} workspace={workspace} />
	) : null;
	const error = (
		<ErrorLine
			text={managed.kind === "failed" ? managed.error : kindsView.kind === "failed" ? kindsView.error : undefined}
		/>
	);
	const add = adding ? (
		<AddThing
			onAdded={(added) => {
				setAdding(false);
				if (added.kind === "thing") links.open({ kind: "thing", workspace, thing: added.thing }, SETTINGS);
				else links.open(added);
			}}
			onClose={() => setAdding(false)}
			workspace={workspace}
		/>
	) : null;
	if (pane?.kind === "manage")
		return (
			<div className={styles.face}>
				<Head parent={parentName} workspace={workspace} />
				{inherit}
				<Manage offered={offered} workspace={workspace} />
			</div>
		);
	if (pane?.kind === "things")
		return (
			<div className={styles.face} data-things-workspace-settings={workspace}>
				<PageHeader Icon={SettingsIcon} title={<TitleInPlace name={pane.title} onRename={undefined} />} />
				{error}
				<RowHeading>{t("things")}</RowHeading>
				<RowList data={{ "data-things-list": "" }}>
					{things}
					{hidden.length === 0 ? null : (
						<HiddenHere appearance="flat" origins={origins} rows={hidden} workspace={workspace} />
					)}
					{face.share ? (
						<ValueRow
							data={{ "data-things-pane-share": "" }}
							Icon={GroupIcon}
							label={t("share")}
							onChoose={pane.share}
						/>
					) : null}
					<ValueRow
						data={{ "data-things-pane-manage": "" }}
						Icon={SettingsIcon}
						label={t("manage")}
						onChoose={pane.manage}
					/>
					{newHere}
				</RowList>
				{add}
			</div>
		);
	return (
		<div className={styles.face} data-things-workspace-settings={workspace}>
			<SettingsUp target={{ kind: "workspace", workspace }} to={parent} />
			{titled === "host" ? null : <Head parent={parentName} workspace={workspace} />}
			{pi && me?.kind === "person" ? (
				<>
					<RowHeading>{t("you")}</RowHeading>
					<AccountRows />
				</>
			) : null}
			{shown === undefined ? null : (
				<>
					<RowHeading>{t("things")}</RowHeading>
					<RowList data={{ "data-things-list": "" }}>
						{things}
						{pi && owner ? <PiSettingsRows slot="things" /> : null}
						{newHere}
					</RowList>
					{inherit}
					{hidden.length === 0 ? null : <HiddenHere origins={origins} rows={hidden} workspace={workspace} />}
				</>
			)}
			{/* The things' listing or the kinds' data refused: their words where the list would be. */}
			{error}
			{pi && owner ? <ThisPi pi={workspace} /> : null}
			{face.share ? <ShareRows workspace={workspace} /> : null}
			<Manage offered={offered} workspace={workspace} />
			{add}
		</div>
	);
}

/**
 * The rows that show: everything not hidden here, but of an `override` kind only the one in effect, as the one rule
 * says (`overrideStateOf`), and the one living here where it isn't that one (the reader manages it without being let
 * in on it): listed so a Move or Hide holder can still manage it, marked not in effect (`idle`).
 */
function inEffect(
	rows: readonly ManagedRow[],
	kinds: Readonly<Record<string, KindView>>,
): { readonly rows: readonly ManagedRow[]; readonly idle: ReadonlySet<ThingId> } {
	const shown = rows.filter((row) => row.from === null || !row.hidden);
	const kept = new Set<ThingId>();
	const idle = new Set<ThingId>();
	const overrides = new Set(shown.flatMap((row) => (kinds[row.kind]?.override === true ? [row.kind] : [])));
	for (const kind of overrides) {
		const { inEffect, mine } = overrideStateOf(rows, kind, NO_MAKES, NO_ACTIONS);
		if (inEffect !== undefined) kept.add(inEffect.thing);
		if (mine !== undefined && mine !== inEffect) {
			kept.add(mine.thing);
			idle.add(mine.thing);
		}
	}
	return {
		rows: shown.filter((row) => kinds[row.kind]?.override !== true || kept.has(row.thing)),
		idle: idle.size === 0 ? NONE_IDLE : idle,
	};
}

/** What the rows' rule needs of the reader's offers and actions: none is read for which one is in effect. */
const NO_MAKES: readonly KindName[] = [];
const NO_ACTIONS = { move: false, hide: false };

/** No row listed but not in effect. */
const NONE_IDLE: ReadonlySet<ThingId> = new Set();

/** The head: the workspace kind's icon, its name renamed in place, what it is and where (`parent`: its name, once known). */
function Head({ workspace, parent }: { readonly workspace: WorkspaceId; readonly parent: string | undefined }) {
	const { t } = useMessages(page);
	const text = useMessageText();
	const held = useWorkspace(workspace, INFO);
	const info = held.kind === "ready" ? held.held.data.info : undefined;
	const Icon = useKindIcon()(info?.kind ?? ("" as KindName));
	const pages = useRegistry(WorkspacePages);
	const title = info === undefined ? undefined : pages?.get(info.kind)?.value.title;
	if (info === undefined) return null;
	const kind = title === undefined ? "" : text(title);
	return (
		<PageHeader
			Icon={Icon}
			title={<PlaceName workspace={workspace} />}
			subtitle={info.parent === null || parent === undefined ? kind : t("kindIn", kind, parent)}
		/>
	);
}

/** `HereRows`: just the local things, grouped as in Settings. */
export function HereRowsView({
	workspace,
	rows,
	tap = "settings",
}: {
	readonly workspace: WorkspaceId;
	readonly rows: readonly ManagedRow[];
	readonly tap?: "settings" | "open";
}) {
	const held = useWorkspace(workspace, INFO);
	const info = held.kind === "ready" ? held.held.data.info : undefined;
	const names = useNames();
	const locked = useLockedSeeds();
	if (info?.present !== true) return null;
	return (
		<KindGroups
			locked={locked}
			order="kind"
			place={names.place(info.kind, info.name)}
			rows={rows}
			tap={tap}
			workspace={workspace}
		/>
	);
}

/**
 * `rows` in groups (`groupRows`), each a kind or, for kinds implementing an interface with a heading, that interface
 * (the add sheet's rule: Anthropic and OpenAI Codex are one "Model provider" group, This device and an SSH host one
 * "Machines"): Settings orders by the name shown, HereRows keeps the kind order. One thing gets its own row, several
 * one row with their count that folds their rows open in place below it. A thing's own row whose name another row
 * shares (ignoring case: a document "plan" beside a board "Plan") gets its kind's title at its end.
 * Which groups are open is this list's own state: not stored, not in the address, gone with the face. A thing's tap
 * opens its Settings face (`tap: "settings"`, let in or not) or the thing itself (`tap: "open"`), through the view host,
 * its ⋯ the row actions. An anchored menu opens only where an action is available. A sheet can also show details
 * for a row the reader is let in on or a row in a list with `tap: "open"`. Nothing while the kinds' data loads.
 */
const KindGroups = memo(function KindGroups({
	desktopMenus = false,
	workspace,
	rows,
	locked,
	order,
	place,
	origins,
	idle = NONE_IDLE,
	tap = "settings",
}: {
	readonly desktopMenus?: boolean;
	readonly workspace: WorkspaceId;
	readonly rows: readonly ManagedRow[];
	readonly locked: LockedSeeds;
	readonly order: "name" | "kind" | "flat";
	readonly place: string;
	readonly origins?: ReadonlyMap<WorkspaceId, string>;
	/** Override things listed though not in effect (the one here the reader only manages): marked so. */
	readonly idle?: ReadonlySet<ThingId>;
	readonly tap?: "settings" | "open";
}) {
	const { t } = useMessages(page);
	const names = useNames();
	const openThing = useOpenThing();
	const links = useLinks();
	const narrow = useNarrowViewport();
	const anchoredMenu = desktopMenus && !narrow;
	const grouping = useKindGrouping();
	// The thing whose row's sheet is open, by its id: its row read live, the sheet gone with it (moved, deleted).
	const [chosen, setChosen] = useState<ThingId | undefined>(undefined);
	// The groups folded open, by key.
	const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(NONE_UNFOLDED);
	// An anchored menu must know that an action like Override here is available before it shows its trigger.
	const rowsToCheck = useMemo(
		() => (anchoredMenu ? rows : tap === "open" ? NO_ROWS : rows.filter((row) => !row.letIn)),
		[anchoredMenu, rows, tap],
	);
	const actionsOf = useSheetActions(workspace, rowsToCheck, tap === "open" ? "view" : "settings", locked);
	const open = (row: ManagedRow) =>
		tap === "open"
			? openThing(workspace, row.thing, row)
			: links.open({ kind: "thing", workspace, thing: row.thing }, SETTINGS);
	const more = (row: ManagedRow, name: string): RowAct | undefined =>
		(!anchoredMenu && (tap === "open" || row.letIn)) || Object.values(actionsOf(row)).includes(true)
			? {
					label: t("rowActions", name),
					onChoose: () => setChosen(row.thing),
					data: { "data-things-row-more": row.thing },
					renderMenu: anchoredMenu
						? (trigger) => (
								<ThingRowMenu
									destination="settings"
									from={row.from === null ? place : (origins?.get(row.from) ?? "")}
									locked={locked}
									row={row}
									trigger={trigger}
									workspace={workspace}
								/>
							)
						: undefined,
				}
			: undefined;
	const toggle = (key: string) =>
		setUnfolded((was) => {
			const next = new Set(was);
			if (!next.delete(key)) next.add(key);
			return next;
		});
	if (order !== "flat" && grouping === undefined) return null;
	const selected = chosen === undefined ? undefined : rows.find((row) => row.thing === chosen);
	const label: RowLabel = (name, row) => {
		if (idle.has(row.thing))
			return (
				<>
					{name}{" "}
					<span className={styles.origin} data-things-not-in-effect="">
						({t("notInEffect")})
					</span>
				</>
			);
		if (row.from === null) return name;
		const source = origins?.get(row.from);
		return (
			<>
				{name}{" "}
				<span className={styles.origin} data-things-from={row.from}>
					({source === undefined ? t("fromAbove") : t("fromNamed", source)})
				</span>
			</>
		);
	};
	const flat =
		order === "flat"
			? rows
					.map((row) => ({ row, name: names.thing(row.kind, row.name) }))
					.sort((a, b) => a.name.localeCompare(b.name))
			: [];
	const ordered =
		order === "flat" || grouping === undefined
			? []
			: groupRows(rows, kindOfRow, grouping).map(({ group, rows }) => {
					const only = rows.length === 1 ? rows[0] : undefined;
					const name = only === undefined ? group.title : names.thing(only.kind, only.name);
					return { group, rows, name };
				});
	if (order === "name") ordered.sort((a, b) => a.name.localeCompare(b.name));
	const shared = sharedNames((order === "flat" ? flat : ordered).map(({ name }) => name));
	const kindAside = (row: ManagedRow, name: string) => {
		const kind = names.kind(row.kind);
		return shared.has(name.toLocaleLowerCase()) && kind !== name ? kind : undefined;
	};
	return (
		<>
			{flat.map(({ row, name }) => (
				<ThingRow
					aside={kindAside(row, name)}
					data={{ "data-things-row": row.thing }}
					key={row.thing}
					label={label}
					more={more}
					name={name}
					onOpen={open}
					row={row}
				/>
			))}
			{ordered.map(({ group, rows: things, name }) => (
				<GroupRows
					aside={kindAside}
					group={group}
					key={group.key}
					label={label}
					more={more}
					name={name}
					onOpen={open}
					onToggle={() => toggle(group.key)}
					open={unfolded.has(group.key)}
					rows={things}
				/>
			))}
			{selected === undefined ? null : (
				<ThingRowSheet
					destination={tap === "open" ? "view" : "settings"}
					from={selected.from === null ? place : (origins?.get(selected.from) ?? "")}
					locked={locked}
					onClose={() => setChosen(undefined)}
					row={selected}
					workspace={workspace}
				/>
			)}
		</>
	);
});

/** The names, lower-cased, that more than one of `names` has (ignoring case). */
function sharedNames(names: readonly string[]): ReadonlySet<string> {
	const seen = new Set<string>();
	const shared = new Set<string>();
	for (const name of names) {
		const key = name.toLocaleLowerCase();
		if (seen.has(key)) shared.add(key);
		else seen.add(key);
	}
	return shared;
}

/** No rows. */
const NO_ROWS: readonly ManagedRow[] = [];

/** No group folded open. */
const NONE_UNFOLDED: ReadonlySet<string> = new Set();

/** A name with its origin when inherited. */
type RowLabel = (name: string, row: ManagedRow) => ReactNode;

/** A thing's row's ⋯, if it has one. */
type RowMore = (row: ManagedRow, name: string) => RowAct | undefined;

/**
 * A group's rows: its one thing's row (`aside` at its end: its kind's title where its name is shared), else the group's
 * fold (its icon, its title, their count while folded) and, while `open`, its things below it a step in, by name, each
 * with its kind's icon and, in an interface's group, its kind's title at the end where the thing's name isn't that title
 * ("Anthropic").
 */
function GroupRows({
	group,
	name,
	rows,
	label,
	more,
	aside,
	onOpen,
	open,
	onToggle,
}: {
	readonly group: KindGroup;
	readonly aside: (row: ManagedRow, name: string) => string | undefined;
	readonly label: RowLabel;
	readonly rows: readonly ManagedRow[];
	readonly more: RowMore;
	readonly onOpen: (row: ManagedRow) => void;
	readonly open: boolean;
	readonly onToggle: () => void;
	readonly name: string;
}) {
	const names = useNames();
	const [only] = rows;
	if (rows.length === 1 && only !== undefined)
		return (
			<ThingRow
				aside={aside(only, name)}
				data={{ "data-things-row": only.thing }}
				label={label}
				more={more}
				name={name}
				onOpen={onOpen}
				row={only}
			/>
		);
	const kindAside = (row: ManagedRow) => {
		const kind = names.kind(row.kind);
		return group.kind === "interface" && kind !== names.thing(row.kind, row.name) ? kind : undefined;
	};
	return (
		<>
			<FoldRow
				count={rows.length}
				data={
					group.kind === "interface"
						? { "data-things-interface-group": group.key }
						: { "data-things-kind-group": group.key }
				}
				Icon={group.icon}
				label={name}
				onToggle={onToggle}
				open={open}
			/>
			{open
				? [...rows]
						.sort(compareNames)
						.map((row) => (
							<ThingRow
								aside={kindAside(row)}
								data={{ "data-things-kind-item": row.thing }}
								depth={1}
								key={row.thing}
								label={label}
								more={more}
								name={names.thing(row.kind, row.name)}
								onOpen={onOpen}
								row={row}
							/>
						))
				: null}
		</>
	);
}

/**
 * A thing's row: its kind's icon, its name (with its origin when inherited), `aside` muted at its end, then › or its
 * ⋯; its tap `onOpen`.
 */
function ThingRow({
	row,
	name,
	label,
	more,
	onOpen,
	aside,
	depth,
	data,
}: {
	readonly row: ManagedRow;
	readonly name: string;
	readonly label: RowLabel;
	readonly more: RowMore;
	readonly onOpen: (row: ManagedRow) => void;
	readonly aside?: string;
	readonly depth?: number;
	readonly data: RowData;
}) {
	const icon = useKindIcon();
	const rowMore = more(row, name);
	return (
		<ChoiceRow
			data={data}
			depth={depth}
			end={
				<>
					{aside}
					{rowMore === undefined ? <ChevronRightIcon /> : null}
				</>
			}
			Icon={icon(row.kind)}
			more={rowMore}
			name={label(name, row)}
			onChoose={() => onOpen(row)}
		/>
	);
}

/** A management row's kind. */
function kindOfRow(row: ManagedRow): KindName {
	return row.kind;
}

/**
 * Disabled here, folded: each thing hidden from above, with Enable for a Hide holder (one at the rung its kind asks
 * here: its row's `places`).
 */
const HiddenHere = memo(function HiddenHere({
	workspace,
	origins,
	rows,
	appearance = "group",
}: {
	readonly workspace: WorkspaceId;
	readonly rows: readonly ManagedRow[];
	readonly origins: ReadonlyMap<WorkspaceId, string> | undefined;
	readonly appearance?: "flat" | "group";
}) {
	const { t } = useMessages(page);
	const names = useNames();
	const icon = useKindIcon();
	const held = useWorkspace(workspace, INFO);
	const ready = held.kind === "ready" ? held.held : undefined;
	const info = ready?.data.info;
	const place = info === undefined ? "" : names.place(info.kind, info.name);
	const hide = ready?.can.hide;
	const action = useAction(ready);
	const [open, setOpen] = useState(false);
	const entry = (
		<ValueRow
			data={{ "data-things-hidden-open": "" }}
			Icon={VisibilityOffIcon}
			label={t("disabledHere")}
			value={String(rows.length)}
			onChoose={() => setOpen(true)}
		/>
	);
	return (
		<>
			{appearance === "flat" ? (
				entry
			) : (
				<RowList data={{ "data-things-hidden-here": String(rows.length) }}>{entry}</RowList>
			)}
			{open ? (
				<RowSheet
					data={{ "data-things-hidden-sheet": "" }}
					Icon={VisibilityOffIcon}
					line={t("hiddenHereLine", place)}
					note={hide === undefined ? undefined : t("showNote")}
					onClose={() => setOpen(false)}
					title={t("hiddenHere", rows.length)}
				>
					{() => (
						<>
							<RowList>
								{[...rows].sort(compareNames).map((row) => {
									const name = names.thing(row.kind, row.name);
									const from = row.from === null ? undefined : origins?.get(row.from);
									const source = from === undefined ? t("fromAbove") : t("fromNamed", from);
									return (
										<ValueRow
											control={
												hide === undefined || !row.places ? undefined : (
													<Button
														aria-label={t("showHereNamed", name, source)}
														className={styles.quiet}
														data-things-show={row.thing}
														density="compact"
														disabled={action.pending}
														hierarchy="tertiary"
														onClick={() =>
															action.run((ctx) => hide.hideThing({ thing: row.thing, shown: true }, ctx))
														}
													>
														{t("showHere")}
													</Button>
												)
											}
											Icon={icon(row.kind)}
											key={row.thing}
											label={name}
											description={source}
										/>
									);
								})}
							</RowList>
							<ErrorLine text={action.error} />
						</>
					)}
				</RowSheet>
			) : null}
		</>
	);
});

/** Pi's "This Pi" group for its owners: plugin settings and Pi-wide lists. */
function ThisPi({ pi }: { readonly pi: WorkspaceId }) {
	const { t } = useMessages(page);
	return (
		<>
			<RowHeading>
				{t("thisPi")} · {t("ownersOnly")}
			</RowHeading>
			<RowList data={{ "data-things-this-pi": "" }}>
				<PiSettingsRows slot="this-pi" />
				<AllPeopleRow />
				<AllGroupsRow pi={pi} />
				<AllLinksRow pi={pi} />
			</RowList>
		</>
	);
}

/** The plugins' `PiSettings` rows of `slot`, in order. */
function PiSettingsRows({ slot }: { readonly slot: PiSetting["slot"] }) {
	const rows = useRegistry(PiSettings) ?? [];
	return rows.filter((row) => row.slot === slot).map(({ part, component: Row }) => <Row key={part} />);
}

/**
 * Inherit things (Hide, below Pi): whether the things of the places above reach here (`parent`: the place above's name,
 * once known); nothing without Hide or at Pi.
 */
function InheritThings({
	workspace,
	parent,
}: {
	readonly workspace: WorkspaceId;
	readonly parent: string | undefined;
}) {
	const { t } = useMessages(page);
	const held = useWorkspace(workspace, INFO);
	const info = held.kind === "ready" ? held.held.data.info : undefined;
	const hide = held.kind === "ready" ? held.held.can.hide : undefined;
	const action = useAction(held.kind === "ready" ? held.held : undefined);
	if (hide === undefined || info?.present !== true || info.parent === null) return null;
	return (
		<>
			<RowList data={{ "data-things-inherit": "" }}>
				<SwitchRow
					checked={info.showsThings}
					data={{ "data-things-shows-things": "" }}
					description={info.showsThings || parent === undefined ? undefined : t("showsThingsLine", parent)}
					disabled={action.pending}
					label={t("showsThings")}
					onChange={(shown) => action.run((ctx) => hide.setShowsThings({ shown }, ctx))}
				/>
			</RowList>
			<ErrorLine text={action.error} />
		</>
	);
}

/**
 * Manage, each row where the face and the host offer it (`offered`): Opens with (Rename), Move…, Archive and Delete…
 * (Move on the parent); its heading only over a row; at Pi the one line saying it has none.
 */
function Manage({
	workspace,
	offered,
}: {
	readonly workspace: WorkspaceId;
	readonly offered: WorkspaceFaceShown["manage"];
}) {
	const { t } = useMessages(page);
	const held = useWorkspace(workspace, INFO);
	const ready = held.kind === "ready" ? held.held : undefined;
	const info = ready?.data.info;
	const parentHeld = useWorkspace(info?.parent ?? undefined, NO_READ);
	const rename = ready?.can.rename;
	const move = parentHeld.kind === "ready" ? parentHeld.held.can.move : undefined;
	const action = useAction(ready);
	// Archive is the parent's call (its Move tick): its own action on that object, so a call out keeps the parent held.
	const archiving = useAction(move);
	const links = useLinks();
	const [open, setOpen] = useState<"move" | "delete" | undefined>(undefined);
	const target = { kind: "workspace", workspace } as const;
	const opensWith: OpensWith = info?.opensWith ?? null;
	const choices = useOpensWithChoices(target, opensWith);
	if (info?.present !== true) return null;
	const movable = move !== undefined && info.parent !== null;
	const opens = offered.includes("opensWith") && choices.length > 0;
	// A move changes who gets the workspace: only who may share it moves it (`moveWorkspace`'s check).
	const moves = movable && ready?.can.share !== undefined && offered.includes("move");
	const archives = movable && offered.includes("archive");
	const deletes = movable && offered.includes("delete");
	return (
		<>
			{opens || moves || archives || deletes ? (
				<>
					<RowHeading>{t("manage")}</RowHeading>
					<RowList data={{ "data-things-manage": "" }}>
						{opens ? (
							<OpensWithRow
								choices={choices}
								onChoose={
									rename === undefined
										? undefined
										: (next) => action.overlap((ctx) => rename.setOpensWith({ opensWith: next }, ctx))
								}
								opensWith={opensWith}
								target={target}
							/>
						) : null}
						{moves ? (
							<ActionRow
								data={{ "data-things-move-open": "" }}
								label={t("moveOpen")}
								onChoose={() => setOpen("move")}
								plain
							/>
						) : null}
						{archives && move !== undefined ? (
							<ActionRow
								danger
								data={{ "data-things-archive": "archive" }}
								disabled={archiving.pending}
								Icon={ArchiveIcon}
								label={t("archive")}
								onChoose={() =>
									archiving.run((ctx) => move.archiveWorkspace({ workspace, archived: true }, ctx))
								}
							/>
						) : null}
						{deletes ? (
							<ActionRow
								danger
								data={{ "data-things-delete-place": "" }}
								Icon={DeleteIcon}
								label={t("deleteOpen")}
								onChoose={() => setOpen("delete")}
							/>
						) : null}
					</RowList>
				</>
			) : null}
			{info.parent === null ? (
				<RowNote data={{ "data-things-top-fixed": "" }} Icon={LockIcon}>
					{t("topFixed")}
				</RowNote>
			) : null}
			<ErrorLine text={action.error} />
			<ErrorLine text={archiving.error} />
			{open === "move" && info.parent !== null ? (
				<MoveDialog
					kind={info.kind}
					moving="workspace"
					onClose={() => setOpen(undefined)}
					parent={info.parent}
					workspace={workspace}
				/>
			) : null}
			{open === "delete" && move !== undefined && info.parent !== null ? (
				<ConfirmSheet
					act={t("delete")}
					data={{ "data-things-delete-place-confirm": "" }}
					onClose={() => setOpen(undefined)}
					onConfirm={async (ctx) => {
						const parent = info.parent;
						await move.removeWorkspace({ workspace }, ctx);
						// The place is gone: its Settings show the place above it, unless the question ended under it (Back).
						if (parent !== null && ctx.abortSignal?.aborted !== true)
							links.open({ kind: "workspace", workspace: parent });
					}}
					text={t("deletePlaceText")}
					title={t("deleteTitle", info.name)}
				/>
			) : null}
		</>
	);
}

/** What the face reads of the kinds' data. */
const KINDS = ["kinds"] as const;

/** A hold reading no member. */
const NO_READ = [] as const;
