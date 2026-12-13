// A workspace's Settings face (target §18 `Settings`, a workspace's branch; §20 "Workspace Settings"): one screen on
// the thing Settings frame, desktop and phone alike, every control applying at once. What it shows around the things
// is the workspace kind's face (`workspaceFaceOf`: Share, the Manage rows) and what its host offers (`manage`).
// - The way up: "‹ <parent> Settings" (`SettingsUp`; none at Pi).
// - The head: the workspace kind's icon, its name as the title (renamed in place with Rename: Enter or leaving it
//   saves, Escape cancels), "<kind> · in <parent>" (Pi: its kind alone). Titled by its host (`titled: "host"`): none.
// - Here: the things living here, then + New here (the add sheet at the place). From <place>, one group per place
//   above, nearest first: the things reaching here from there, read only behind their rows. Of an `override` kind only
//   the one in effect shows (the nearest: one here hides those above). Within a group the things go by kind
//   (`groupRows`, the rail's rule too), the override and one-per-place kinds first, then by kind title, kinds
//   implementing an interface with a heading as one group under it (the add sheet's rule: "Model provider",
//   "Machines"): a group with one thing shows the thing, one with more one row named by the kind or heading, their
//   count as its value ("Model provider", "2 ›"), whose sheet lists them by name with a search over their names (the
//   place's managed things are read whole, `useManagedThings`, as the rail reads them; the sheet filters and searches
//   those rows on the page). A row opens a sheet leading to its Settings. Inherit things (with Hide, below
//   Pi, where the face and the host offer it) sits between Here and the From groups it turns off. Hidden here (N),
//   folded last, each with Show for a Hide holder.
// - This Pi (at Pi, for its owners): Start app (`DefaultApp`), then the rows plugins contribute (`PiSettings`: the
//   chrome's Plugins).
// - Share as rows (`ShareRows`: the parties, Add people, Invite link, the open links, Private), where the face shows it.
// - Manage, each row where the face and the host offer it: Opens with, Move…, Archive and Delete… (with Move on the
//   parent; Delete asks first, then the place above it shows); no heading when none shows. Pi a 🔒 line.
// A reader inert here (only on the path to where they are present) sees nothing.

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import {
	compareNames,
	DefaultApp,
	type KindName,
	type KindView,
	type ManagedRow,
	matchesWords,
	type OpensWith,
	ThingKindsView,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import {
	ActionRow,
	AddIcon,
	AddThing,
	Apps,
	ArchiveIcon,
	CheckIcon,
	ChoiceList,
	ChoiceRow,
	DeleteIcon,
	groupRows,
	type KindGroup,
	LockIcon,
	type More,
	MoveDialog,
	PiSettings,
	RowHeading,
	RowList,
	RowNote,
	RowSheet,
	SearchField,
	type SettingsManage,
	SheetFrame,
	SwitchRow,
	useAction,
	useHeld,
	useKindGrouping,
	useKindIcon,
	useLinks,
	useManagedThings,
	useMe,
	useMessages,
	useMessageText,
	useNames,
	useOpenThing,
	useRegistry,
	useSheet,
	useWorkspace,
	ValueRow,
	VisibilityOffIcon,
	type WorkspaceFaceShown,
	WorkspacePages,
	workspaceFaceOf,
} from "@earendil-works/p4/v1/web";
import { memo, useContext, useMemo, useState } from "react";
import { SettingsNavigation } from "./contract.web.ts";
import { ErrorLine } from "./error-line.tsx";
import { OpensWithRow, useOpensWithChoices } from "./opens-with-choice.tsx";
import { page } from "./page-messages.ts";
import { AllGroupsRow, AllLinksRow, AllPeopleRow } from "./pi-overviews.tsx";
import { ConfirmSheet } from "./row-sheet.tsx";
import { SETTINGS, SettingsUp } from "./settings-up.tsx";
import { ShareRows } from "./share-rows.tsx";
import { ThingRowSheet } from "./thing-row-sheet.tsx";
import styles from "./thing-settings.module.css";
import { PlaceName } from "./thing-title.tsx";
import { INFO, useWorkspaceInfo } from "./workspace-info.ts";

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

/** The face (see the file's head). */
function Face({
	workspace,
	titled,
	manage,
}: {
	readonly workspace: WorkspaceId;
	readonly titled: "host" | undefined;
	readonly manage: readonly SettingsManage[];
}) {
	const { t } = useMessages(page);
	const names = useNames();
	const held = useWorkspace(workspace, INFO);
	const ready = held.kind === "ready" ? held.held : undefined;
	const info = ready?.data.info;
	const managed = useManagedThings(workspace);
	const kindsView = useHeld(ThingKindsView, {}, KINDS);
	const kinds = kindsView.kind === "ready" ? kindsView.held.data.kinds : undefined;
	const pages = useRegistry(WorkspacePages);
	const me = useMe();
	const navigation = useContext(SettingsNavigation);
	const links = useLinks();
	const [adding, setAdding] = useState(false);
	// The lists below are memo parts given values made once per change of what they are made of (the rows, the kinds,
	// the face), never of the place's facts (`info` changes with a running session's activity): a facts change renders
	// the head alone.
	const rows = managed.kind === "ready" ? managed.rows : undefined;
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
	const here = useMemo(() => shown?.filter((row) => row.from === null), [shown]);
	const above = useMemo(() => (shown === undefined ? [] : placesAbove(shown)), [shown]);
	const hidden = useMemo(() => rows?.filter((row) => row.from !== null && row.hidden) ?? [], [rows]);
	if (info?.present !== true || face === undefined) return null;
	const pi = info.parent === null;
	const owner = me?.kind === "person" && me.owner;
	return (
		<div className={styles.face} data-things-workspace-settings={workspace}>
			{navigation === "parent" ? <SettingsUp to={info.parent} /> : null}
			{titled === "host" ? null : <Head workspace={workspace} />}
			{here === undefined ? null : (
				<>
					<RowHeading>{t("hereHeading")}</RowHeading>
					<RowList data={{ "data-things-here": "" }}>
						<KindGroups place={names.place(info.kind, info.name)} rows={here} workspace={workspace} />
						{ready?.can.make === undefined ? null : (
							<ActionRow
								data={{ "data-things-new-here": "" }}
								Icon={AddIcon}
								label={t("newHere")}
								onChoose={() => setAdding(true)}
							/>
						)}
					</RowList>
					{offered.includes("inheritThings") ? <InheritThings workspace={workspace} /> : null}
					{above.map(({ from, rows: reaching }) => (
						<AboveGroup from={from} key={from} rows={reaching} workspace={workspace} />
					))}
					{hidden.length === 0 ? null : <HiddenHere rows={hidden} workspace={workspace} />}
				</>
			)}
			{pi && owner ? <ThisPi pi={workspace} /> : null}
			{face.share ? <ShareRows workspace={workspace} /> : null}
			<Manage offered={offered} workspace={workspace} />
			{adding ? (
				<AddThing
					onAdded={(added) => {
						setAdding(false);
						if (added.kind === "thing") links.open({ kind: "thing", workspace, thing: added.thing }, SETTINGS);
						else links.open(added);
					}}
					onClose={() => setAdding(false)}
					workspace={workspace}
				/>
			) : null}
		</div>
	);
}

/**
 * The rows that show: everything not hidden here, but of an `override` kind only the one in effect (the nearest: one
 * here, else the nearest above).
 */
function inEffect(rows: readonly ManagedRow[], kinds: Readonly<Record<string, KindView>>): readonly ManagedRow[] {
	const shown = rows.filter((row) => row.from === null || !row.hidden);
	// The nearest of each override kind: one here first, else the highest level (the list's rows come nearest last).
	const nearest = new Map<KindName, ManagedRow>();
	for (const row of shown) {
		if (kinds[row.kind]?.override !== true) continue;
		const best = nearest.get(row.kind);
		if (best === undefined || closer(row, best)) nearest.set(row.kind, row);
	}
	return shown.filter((row) => kinds[row.kind]?.override !== true || nearest.get(row.kind) === row);
}

/** Whether `a` is nearer the place than `b`: living here, or from a place further down the path. */
function closer(a: ManagedRow, b: ManagedRow): boolean {
	if (a.from === null) return b.from !== null;
	if (b.from === null) return false;
	return a.level > b.level;
}

/** The rows from above by the place they come from, the nearest place first. */
function placesAbove(rows: readonly ManagedRow[]): readonly { from: WorkspaceId; rows: readonly ManagedRow[] }[] {
	const places = new Map<WorkspaceId, { level: number; rows: ManagedRow[] }>();
	for (const row of rows) {
		if (row.from === null) continue;
		const place = places.get(row.from) ?? { level: row.level, rows: [] };
		place.rows.push(row);
		places.set(row.from, place);
	}
	return [...places.entries()]
		.sort(([, a], [, b]) => b.level - a.level)
		.map(([from, place]) => ({ from, rows: place.rows }));
}

/** The head: the workspace kind's icon, its name renamed in place, what it is and where. */
function Head({ workspace }: { readonly workspace: WorkspaceId }) {
	const { t } = useMessages(page);
	const text = useMessageText();
	const held = useWorkspace(workspace, INFO);
	const info = held.kind === "ready" ? held.held.data.info : undefined;
	const parentInfo = useWorkspaceInfo(info?.parent);
	const names = useNames();
	const Icon = useKindIcon()(info?.kind ?? ("" as KindName));
	const pages = useRegistry(WorkspacePages);
	const title = info === undefined ? undefined : pages?.get(info.kind)?.value.title;
	if (info === undefined) return null;
	const kind = title === undefined ? "" : text(title);
	return (
		<div className={styles.head} data-things-head="">
			<span className={styles.kindIcon}>
				<Icon />
			</span>
			<div className={styles.headText}>
				<PlaceName workspace={workspace} />
				<Text className={styles.line}>
					{info.parent === null || parentInfo === undefined
						? kind
						: t("kindIn", kind, names.place(parentInfo.kind, parentInfo.name))}
				</Text>
			</div>
		</div>
	);
}

/** One place above's group: "From <place>", its things by kind. */
const AboveGroup = memo(function AboveGroup({
	workspace,
	from,
	rows,
}: {
	readonly workspace: WorkspaceId;
	readonly from: WorkspaceId;
	readonly rows: readonly ManagedRow[];
}) {
	const { t } = useMessages(page);
	const names = useNames();
	const held = useWorkspace(from, INFO);
	const info = held.kind === "ready" ? held.held.data.info : undefined;
	const name = info === undefined ? undefined : names.place(info.kind, info.name);
	return (
		<>
			<RowHeading>{name === undefined ? t("fromAboveTitle") : t("fromHeading", name)}</RowHeading>
			<RowList data={{ "data-things-from": from }}>
				<KindGroups place={name ?? ""} rows={rows} workspace={workspace} />
			</RowList>
		</>
	);
});

/** `HereRows`: the place's things living there, grouped by kind as Here groups them (see the token). */
export function HereRowsView({
	workspace,
	rows,
	tap = "sheet",
}: {
	readonly workspace: WorkspaceId;
	readonly rows: readonly ManagedRow[];
	readonly tap?: "sheet" | "open";
}) {
	const held = useWorkspace(workspace, INFO);
	const info = held.kind === "ready" ? held.held.data.info : undefined;
	const names = useNames();
	if (info?.present !== true) return null;
	return <KindGroups place={names.place(info.kind, info.name)} rows={rows} tap={tap} workspace={workspace} />;
}

/**
 * `rows` in groups (`groupRows`), each a kind or, for kinds implementing an interface with a heading, that interface
 * (the add sheet's rule: Anthropic and OpenAI Codex are one "Model provider" group, This device and an SSH host one
 * "Machines"): the override and one-per-place kinds first, then by title; a group with one thing its row, one with
 * more one row with their count, opening their list. A thing's tap opens its sheet, or (`tap: "open"`) the
 * thing itself through the view host, its ⋯ then the sheet. Nothing while the kinds' data loads.
 */
const KindGroups = memo(function KindGroups({
	workspace,
	rows,
	place,
	tap = "sheet",
}: {
	readonly workspace: WorkspaceId;
	readonly rows: readonly ManagedRow[];
	/** Where the rows live: this place, or the one above they come from (their sheets' line). */
	readonly place: string;
	readonly tap?: "sheet" | "open";
}) {
	const { t } = useMessages(page);
	const openThing = useOpenThing();
	const sheet = useSheet();
	const grouping = useKindGrouping();
	// The thing whose row's sheet is open.
	const [chosen, setChosen] = useState<ManagedRow | undefined>(undefined);
	// The group whose things the sheet lists, by its key.
	const [listing, setListing] = useState<string | undefined>(undefined);
	const open = (row: ManagedRow) => (tap === "open" ? openThing(workspace, row.thing, row) : setChosen(row));
	// With `tap: "open"`, a thing's sheet is its ⋯'s.
	const more = (row: ManagedRow, name: string): More | undefined =>
		tap === "open"
			? { label: t("rowActions", name), onChoose: () => setChosen(row), data: { "data-things-row-more": row.thing } }
			: undefined;
	if (grouping === undefined) return null;
	const ordered = groupRows(rows, kindOfRow, grouping);
	const listed = listing === undefined ? undefined : ordered.find(({ group }) => group.key === listing);
	return (
		<>
			{ordered.map(({ group, rows: things }) => (
				<GroupRow
					group={group}
					key={group.key}
					more={more}
					onList={() => {
						setListing(group.key);
						sheet.open(KIND_LIST);
					}}
					onOpen={open}
					rows={things}
				/>
			))}
			{listed === undefined || !sheet.isOpen(KIND_LIST) ? null : (
				// A pick opens the thing's row sheet over the list.
				<KindList group={listed.group} more={more} onClose={sheet.close} onOpen={open} rows={listed.rows} />
			)}
			{chosen === undefined ? null : (
				<ThingRowSheet
					destination={tap === "open" ? "view" : "settings"}
					from={place}
					onClose={() => setChosen(undefined)}
					row={rows.find((row) => row.thing === chosen.thing) ?? chosen}
					workspace={workspace}
				/>
			)}
		</>
	);
});

/** A group's one row: its one thing itself, else the group with its count, opening the list of them. */
function GroupRow({
	group,
	rows,
	more,
	onOpen,
	onList,
}: {
	readonly group: KindGroup;
	readonly rows: readonly ManagedRow[];
	readonly more: (row: ManagedRow, name: string) => More | undefined;
	readonly onOpen: (row: ManagedRow) => void;
	readonly onList: () => void;
}) {
	const names = useNames();
	const icon = useKindIcon();
	const [only] = rows;
	if (rows.length === 1 && only !== undefined)
		return (
			<ValueRow
				data={{ "data-things-row": only.thing }}
				Icon={icon(only.kind)}
				label={names.thing(only.kind, only.name)}
				more={more(only, names.thing(only.kind, only.name))}
				onChoose={() => onOpen(only)}
			/>
		);
	return (
		<ValueRow
			data={
				group.kind === "interface"
					? { "data-things-interface-group": group.key }
					: { "data-things-kind-group": group.key }
			}
			Icon={group.icon}
			label={group.title}
			onChoose={onList}
			value={String(rows.length)}
		/>
	);
}

/** A management row's kind. */
function kindOfRow(row: ManagedRow): KindName {
	return row.kind;
}

/**
 * A group's things at the place, in a sheet: by name, searched by their names, each with its kind's icon (and, in an
 * interface's group, its kind's title at the end where the thing's name isn't that title); a pick opens one.
 */
function KindList({
	group,
	rows,
	onOpen,
	more,
	onClose,
}: {
	readonly group: KindGroup;
	readonly rows: readonly ManagedRow[];
	readonly onOpen: (row: ManagedRow) => void;
	/** A row's ⋯, if it has one. */
	readonly more: (row: ManagedRow, name: string) => More | undefined;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const names = useNames();
	const icon = useKindIcon();
	const [query, setQuery] = useState("");
	const found = rows.filter((row) => matchesWords(names.thing(row.kind, row.name), query)).sort(compareNames);
	// In an interface's group, the row's kind at its end, unless the thing's name already says it ("Anthropic").
	const kindAside = (of: KindGroup, row: ManagedRow) => {
		const kind = names.kind(row.kind);
		return of.kind === "interface" && kind !== names.thing(row.kind, row.name) ? kind : undefined;
	};
	return (
		<SheetFrame onClose={onClose} title={group.title}>
			<Stack data-things-kind-list={group.key} gap="small">
				<SearchField
					data={{ "data-things-kind-search": "" }}
					onChange={setQuery}
					placeholder={t("searchKind", group.title)}
					value={query}
				/>
				{found.length === 0 ? <Text>{t("noneFoundHere")}</Text> : null}
				<ChoiceList>
					{found.map((row) => (
						<ChoiceRow
							data={{ "data-things-kind-item": row.thing }}
							end={kindAside(group, row)}
							Icon={icon(row.kind)}
							key={row.thing}
							more={more(row, names.thing(row.kind, row.name))}
							name={names.thing(row.kind, row.name)}
							onChoose={() => onOpen(row)}
						/>
					))}
				</ChoiceList>
			</Stack>
		</SheetFrame>
	);
}

/** The kind list's sheet. */
const KIND_LIST = "kind-list";

/** "Hidden here (N)", folded: each thing hidden from above, with Show for a Hide holder. */
const HiddenHere = memo(function HiddenHere({
	workspace,
	rows,
}: {
	readonly workspace: WorkspaceId;
	readonly rows: readonly ManagedRow[];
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
	return (
		<>
			<RowList data={{ "data-things-hidden-here": String(rows.length) }}>
				<ValueRow
					data={{ "data-things-hidden-open": "" }}
					Icon={VisibilityOffIcon}
					label={t("hiddenHere", rows.length)}
					onChoose={() => setOpen(true)}
				/>
			</RowList>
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
								{[...rows].sort(compareNames).map((row) => (
									<ValueRow
										control={
											hide === undefined ? undefined : (
												<Button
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
										label={names.thing(row.kind, row.name)}
									/>
								))}
							</RowList>
							<ErrorLine text={action.error} />
						</>
					)}
				</RowSheet>
			) : null}
		</>
	);
});

/** Pi's "This Pi" group for its owners: Start app, then the rows plugins contribute. */
function ThisPi({ pi }: { readonly pi: WorkspaceId }) {
	const { t } = useMessages(page);
	const rows = useRegistry(PiSettings) ?? [];
	return (
		<>
			<RowHeading>
				{t("thisPi")} · {t("ownersOnly")}
			</RowHeading>
			<RowList data={{ "data-things-this-pi": "" }}>
				<StartAppRow />
				{rows.map(({ key, component: Row }) => (
					<Row key={key} />
				))}
				<AllPeopleRow />
				<AllGroupsRow pi={pi} />
				<AllLinksRow />
			</RowList>
		</>
	);
}

/** The start app (`DefaultApp`): the app home draws for everyone whose address names none; its sheet the global apps. */
function StartAppRow() {
	const { t } = useMessages(page);
	const text = useMessageText();
	const apps = useRegistry(Apps);
	const held = useHeld(DefaultApp, {}, APP);
	const current = held.kind === "ready" ? held.held.data.app : undefined;
	const setter = held.kind === "ready" ? held.held.can.set : undefined;
	const action = useAction(held.kind === "ready" ? held.held : undefined);
	const sheet = useSheet();
	const listed = [...(apps?.byId.values() ?? [])].map(({ value }) => value).filter((app) => app.listed);
	const app = listed.find((each) => each.id === current);
	return (
		<>
			<ValueRow
				data={{ "data-things-start-app": "" }}
				label={t("startApp")}
				onChoose={setter === undefined ? undefined : () => sheet.open(START_APP)}
				value={app === undefined ? "" : text(app.title)}
			/>
			{sheet.isOpen(START_APP) ? (
				<SheetFrame onClose={sheet.close} title={t("startApp")}>
					<Stack gap="small">
						<Text>{t("startAppLine")}</Text>
						<ChoiceList>
							{listed.map((each) => (
								<ChoiceRow
									current={each.id === current}
									data={{ "data-things-start-app-choice": each.id }}
									end={each.id === current ? <CheckIcon /> : undefined}
									Icon={each.icon}
									key={each.id}
									name={text(each.title)}
									onChoose={
										setter === undefined || each.id === current
											? undefined
											: () =>
													action.run(async (ctx) => {
														await setter.setApp({ app: each.id }, ctx);
														sheet.close();
													})
									}
								/>
							))}
						</ChoiceList>
						<ErrorLine text={action.error} />
					</Stack>
				</SheetFrame>
			) : null}
		</>
	);
}

/** The start app's sheet. */
const START_APP = "start-app";

/**
 * Inherit things (Hide, below Pi): whether the things of the places above reach here; nothing without Hide or at Pi.
 */
function InheritThings({ workspace }: { readonly workspace: WorkspaceId }) {
	const { t } = useMessages(page);
	const names = useNames();
	const held = useWorkspace(workspace, INFO);
	const info = held.kind === "ready" ? held.held.data.info : undefined;
	const parentInfo = useWorkspaceInfo(info?.parent);
	const hide = held.kind === "ready" ? held.held.can.hide : undefined;
	const action = useAction(held.kind === "ready" ? held.held : undefined);
	if (hide === undefined || info?.present !== true || info.parent === null) return null;
	return (
		<>
			<RowList data={{ "data-things-inherit": "" }}>
				<SwitchRow
					checked={info.showsThings}
					data={{ "data-things-shows-things": "" }}
					description={t(
						"showsThingsLine",
						parentInfo === undefined ? "" : names.place(parentInfo.kind, parentInfo.name),
					)}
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
	const links = useLinks();
	const [open, setOpen] = useState<"move" | "delete" | undefined>(undefined);
	const target = { kind: "workspace", workspace } as const;
	const opensWith: OpensWith = info?.opensWith ?? null;
	const choices = useOpensWithChoices(target, opensWith);
	if (info?.present !== true) return null;
	const movable = move !== undefined && info.parent !== null;
	const opens = offered.includes("opensWith") && choices.length > 0;
	const moves = movable && offered.includes("move");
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
										: (next) => action.run((ctx) => rename.setOpensWith({ opensWith: next }, ctx))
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
								Icon={ArchiveIcon}
								label={t("archive")}
								onChoose={() => action.run((ctx) => move.archiveWorkspace({ workspace, archived: true }, ctx))}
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
						// The place is gone: its Settings show the place above it.
						if (parent !== null) links.open({ kind: "workspace", workspace: parent });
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

/** What the Start app row reads of the install's default. */
const APP = ["app"] as const;

/** A hold reading no member. */
const NO_READ = [] as const;
