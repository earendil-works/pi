// A workspace's Settings face (target §18 `Settings`, a workspace's branch; §20 "Workspace Settings"): one screen on
// the thing Settings frame, desktop and phone alike, every control applying at once.
// - The head: the workspace kind's icon, its name as the title (renamed in place with Rename: Enter or leaving it
//   saves, Escape cancels), "<kind> · in <parent>" (Pi: its kind alone). Titled by its host (`titled: "host"`): none.
// - Here: the things living here, then + New here (the add sheet at the place). From <place>, one group per place
//   above, nearest first: the things reaching here from there, read only behind their rows. Of an `override` kind only
//   the one in effect shows (the nearest: one here hides those above). Within a group the things go by kind, the
//   override and one-per-place kinds first, then by kind title, kinds implementing an interface with a heading as one
//   group under it (the add sheet's rule: "Model provider", "Machines"): a group with one thing shows the thing, one
//   with more one row named by the kind or heading, their count as its value ("Model provider", "2 ›"), whose sheet
//   lists them by name with a search over their names (the place's managed things are read whole, `useManagedThings`,
//   as the rail reads them; the sheet filters and searches those rows on the page). A row opens the
//   thing (its view, else its Settings face). Hidden here (N), folded last, each with Show for a Hide holder.
// - This Pi (at Pi, for its owners): Start app (`DefaultApp`), then the rows plugins contribute (`PiSettings`: the
//   chrome's Plugins).
// - Share as rows (`ShareRows`: the parties, Add people, Invite link, the open links, Private).
// - Manage: Opens with, Show things from above (with Hide), Move…, Archive and Delete… (with Move on the parent;
//   Delete asks first, then the place above it shows); Pi a 🔒 line.
// A reader inert here (only on the path to where they are present) sees nothing.

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { DefaultApp, type KindName, type ManagedRow, type WorkspaceId, withTicks } from "@earendil-works/p4/v1";
import {
	ActionRow,
	AddIcon,
	AddThing,
	Apps,
	ArchiveIcon,
	CheckIcon,
	ChoiceList,
	ChoiceRow,
	compareNames,
	DeleteIcon,
	LockIcon,
	MoveDialog,
	matchesWords,
	PiSettings,
	RowHeading,
	RowList,
	RowNote,
	RowSheet,
	SearchField,
	SheetFrame,
	SwitchRow,
	useAction,
	useHeld,
	useKindIcon,
	useLive,
	useManagedThings,
	useMe,
	useMessages,
	useMessageText,
	useNames,
	useRegistry,
	useSheet,
	useViewHost,
	useWatch,
	useWorkspace,
	ValueRow,
	VisibilityOffIcon,
} from "@earendil-works/p4/v1/web";
import { type ComponentType, useState } from "react";
import { ErrorLine } from "./error-line.tsx";
import { type KindView, ThingKindsView } from "./kinds-view.ts";
import { OpensWithRow } from "./opens-with-choice.tsx";
import { page } from "./page-messages.ts";
import { AllGroupsRow, AllLinksRow, AllPeopleRow } from "./pi-overviews.tsx";
import { ConfirmSheet } from "./row-sheet.tsx";
import type { More } from "./row-tokens.ts";
import { ShareRows } from "./share-rows.tsx";
import { headingOf, InterfaceHeadings, useWorkspaceIf, WorkspacePages } from "./thing-page.ts";
import { ThingRowSheet } from "./thing-row-sheet.tsx";
import styles from "./thing-settings.module.css";
import { PlaceName } from "./thing-title.tsx";
import { useOpenThing } from "./use-view-order.ts";

/** Workspace `workspace`'s Settings face (see the file's head). */
export function WorkspaceSettings({
	workspace,
	titled,
}: {
	readonly workspace: WorkspaceId;
	readonly titled?: "host";
}) {
	// Another workspace is another face.
	return <Face key={workspace} titled={titled} workspace={workspace} />;
}

/** The face (see the file's head). */
function Face({ workspace, titled }: { readonly workspace: WorkspaceId; readonly titled: "host" | undefined }) {
	const { t } = useMessages(page);
	const names = useNames();
	const held = useWorkspace(workspace);
	const ref = held.kind === "ready" ? held.ref : undefined;
	const info = useWatch(ref?.info);
	const managed = useManagedThings(workspace);
	const kinds = useWatch(useHeld(ThingKindsView, {})?.kinds);
	const me = useMe();
	const [adding, setAdding] = useState(false);
	if (info?.present !== true) return null;
	const rows = managed.kind === "ready" ? managed.rows : undefined;
	const pi = info.parent === null;
	const owner = me?.kind === "person" && me.owner;
	const shown = rows === undefined || kinds === undefined ? undefined : inEffect(rows, kinds);
	const above = shown === undefined ? [] : placesAbove(shown);
	const hidden = rows?.filter((row) => row.from !== null && row.hidden) ?? [];
	return (
		<div className={styles.face} data-things-workspace-settings={workspace}>
			{titled === "host" ? null : <Head workspace={workspace} />}
			{shown === undefined || kinds === undefined ? null : (
				<>
					<RowHeading>{t("hereHeading")}</RowHeading>
					<RowList data={{ "data-things-here": "" }}>
						<KindGroups
							kinds={kinds}
							place={names.place(info.kind, info.name)}
							rows={shown.filter((row) => row.from === null)}
							workspace={workspace}
						/>
						{withTicks(ref, "make") === undefined ? null : (
							<ActionRow
								data={{ "data-things-new-here": "" }}
								Icon={AddIcon}
								label={t("newHere")}
								onChoose={() => setAdding(true)}
							/>
						)}
					</RowList>
					{above.map(({ from, rows: reaching }) => (
						<AboveGroup from={from} key={from} kinds={kinds} rows={reaching} workspace={workspace} />
					))}
					{hidden.length === 0 ? null : <HiddenHere rows={hidden} workspace={workspace} />}
				</>
			)}
			{pi && owner ? <ThisPi pi={workspace} /> : null}
			<ShareRows workspace={workspace} />
			<Manage workspace={workspace} />
			{adding ? (
				<AddThing onAdded={() => setAdding(false)} onClose={() => setAdding(false)} opens workspace={workspace} />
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
	const held = useWorkspace(workspace);
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	const parent = useWorkspaceIf(info?.parent);
	const parentInfo = useWatch(parent.kind === "ready" ? parent.ref.info : undefined);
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
function AboveGroup({
	workspace,
	from,
	rows,
	kinds,
}: {
	readonly workspace: WorkspaceId;
	readonly from: WorkspaceId;
	readonly rows: readonly ManagedRow[];
	readonly kinds: Readonly<Record<string, KindView>>;
}) {
	const { t } = useMessages(page);
	const names = useNames();
	const held = useWorkspace(from);
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	const name = info === undefined ? undefined : names.place(info.kind, info.name);
	return (
		<>
			<RowHeading>{name === undefined ? t("fromAboveTitle") : t("fromHeading", name)}</RowHeading>
			<RowList data={{ "data-things-from": from }}>
				<KindGroups kinds={kinds} place={name ?? ""} rows={rows} workspace={workspace} />
			</RowList>
		</>
	);
}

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
	const kinds = useWatch(useHeld(ThingKindsView, {})?.kinds);
	const held = useWorkspace(workspace);
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	const names = useNames();
	if (kinds === undefined || info?.present !== true) return null;
	return (
		<KindGroups kinds={kinds} place={names.place(info.kind, info.name)} rows={rows} tap={tap} workspace={workspace} />
	);
}

/**
 * `rows` in groups, each a kind or, for kinds implementing an interface with a heading, that interface (the add
 * sheet's rule: Anthropic and OpenAI Codex are one "Model provider" group, This device and an SSH host one
 * "Machines"): the override and one-per-place kinds first, then by title; a group with one thing its row, one with
 * more one row with their count, opening their list. A thing's tap opens its sheet, or (`tap: "open"`) the
 * thing itself through the view host, its ⋯ then the sheet.
 */
function KindGroups({
	workspace,
	rows,
	kinds,
	place,
	tap = "sheet",
}: {
	readonly workspace: WorkspaceId;
	readonly rows: readonly ManagedRow[];
	readonly kinds: Readonly<Record<string, KindView>>;
	/** Where the rows live: this place, or the one above they come from (their sheets' line). */
	readonly place: string;
	readonly tap?: "sheet" | "open";
}) {
	const { t } = useMessages(page);
	const openThing = useOpenThing();
	const sheet = useSheet();
	const { groups, ordered } = useRowGroups(rows, kinds);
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
	const listed = listing === undefined ? undefined : groups.get(listing);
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
					from={place}
					onClose={() => setChosen(undefined)}
					row={rows.find((row) => row.thing === chosen.thing) ?? chosen}
					workspace={workspace}
				/>
			)}
		</>
	);
}

/** A group's one row: its one thing itself, else the group with its count, opening the list of them. */
function GroupRow({
	group,
	rows,
	more,
	onOpen,
	onList,
}: {
	readonly group: RowGroup;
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
			Icon={group.Icon}
			label={group.title}
			onChoose={onList}
			value={String(rows.length)}
		/>
	);
}

/** A group with its rows. */
type Grouped = { readonly group: RowGroup; readonly rows: ManagedRow[] };

/**
 * `rows` by their group (`useGroupOf`), by key, and the groups in their order: override kinds first, then one-per-place
 * kinds, then the rest, each by title.
 */
function useRowGroups(
	rows: readonly ManagedRow[],
	kinds: Readonly<Record<string, KindView>>,
): { readonly groups: ReadonlyMap<string, Grouped>; readonly ordered: readonly Grouped[] } {
	const groupOf = useGroupOf(kinds);
	const groups = new Map<string, Grouped>();
	for (const row of rows) {
		const group = groupOf(row.kind);
		const at = groups.get(group.key);
		if (at === undefined) groups.set(group.key, { group, rows: [row] });
		else at.rows.push(row);
	}
	const rank = (kind: KindName) => (kinds[kind]?.override === true ? 0 : kinds[kind]?.onePerPlace === true ? 1 : 2);
	const ranked = (group: RowGroup) => Math.min(...group.kinds.map(rank));
	const ordered = [...groups.values()].sort(
		(a, b) => ranked(a.group) - ranked(b.group) || a.group.title.localeCompare(b.group.title),
	);
	return { groups, ordered };
}

/**
 * A group of a Settings face's rows: one kind, or an interface with its heading (its owner's, `headingOf`), with the
 * kinds of the rows it holds known by `kinds` (ranked by them).
 */
type RowGroup = {
	readonly kind: "kind" | "interface";
	readonly key: string;
	readonly title: string;
	readonly Icon: ComponentType;
	readonly kinds: readonly KindName[];
};

/**
 * The group of each kind: its interface's when it implements one whose owner gives a heading, else its own. One
 * function per render: the groups it makes are new each time (a face's rows are tens).
 */
function useGroupOf(kinds: Readonly<Record<string, KindView>>): (kind: KindName) => RowGroup {
	const names = useNames();
	const icon = useKindIcon();
	const text = useMessageText();
	const headings = useRegistry(InterfaceHeadings);
	const interfaces = useWatch(useHeld(ThingKindsView, {})?.interfaces);
	const made = new Map<string, RowGroup & { kinds: KindName[] }>();
	return (kind) => {
		const implemented = kinds[kind]?.implements ?? "";
		const heading =
			implemented === "" || headings === undefined
				? undefined
				: headingOf(headings, implemented, interfaces?.[implemented]?.plugin);
		const key = heading === undefined ? kind : implemented;
		const known = made.get(key);
		if (known !== undefined) {
			if (!known.kinds.includes(kind)) known.kinds.push(kind);
			return known;
		}
		const group =
			heading === undefined
				? { kind: "kind" as const, key, title: names.kind(kind), Icon: icon(kind), kinds: [kind] }
				: { kind: "interface" as const, key, title: text(heading.title), Icon: heading.Icon, kinds: [kind] };
		made.set(key, group);
		return group;
	};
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
	readonly group: RowGroup;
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
	const kindAside = (of: RowGroup, row: ManagedRow) => {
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
function HiddenHere({ workspace, rows }: { readonly workspace: WorkspaceId; readonly rows: readonly ManagedRow[] }) {
	const { t } = useMessages(page);
	const names = useNames();
	const icon = useKindIcon();
	const held = useWorkspace(workspace);
	const ref = held.kind === "ready" ? held.ref : undefined;
	const info = useWatch(ref?.info);
	const place = info === undefined ? "" : names.place(info.kind, info.name);
	const hide = withTicks(ref, "hide");
	const action = useAction();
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
}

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
				{rows.map(({ key, Row }) => (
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
	const held = useHeld(DefaultApp, {});
	const live = useLive(held);
	const current = useWatch(held?.app);
	const setter = live === undefined ? undefined : withTicks(live, "set");
	const action = useAction();
	const sheet = useSheet();
	const listed = [...(apps?.byId.values() ?? [])].map(({ value }) => value).filter((app) => app.listed);
	const app = listed.find((each) => each.app === current);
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
									current={each.app === current}
									data={{ "data-things-start-app-choice": each.app }}
									end={each.app === current ? <CheckIcon /> : undefined}
									Icon={each.Icon}
									key={each.app}
									name={text(each.title)}
									onChoose={
										setter === undefined || each.app === current
											? undefined
											: () =>
													action.run(async (ctx) => {
														await setter.setApp({ app: each.app }, ctx);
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
 * Manage: Opens with (Rename), Show things from above (Hide), Move… and Archive (Move on the parent); at Pi the one
 * line saying it has none.
 */
function Manage({ workspace }: { readonly workspace: WorkspaceId }) {
	const { t } = useMessages(page);
	const held = useWorkspace(workspace);
	const ref = held.kind === "ready" ? held.ref : undefined;
	const info = useWatch(ref?.info);
	const parentHeld = useWorkspaceIf(info?.parent);
	const parentRef = parentHeld.kind === "ready" ? parentHeld.ref : undefined;
	const parentInfo = useWatch(parentRef?.info);
	const names = useNames();
	const rename = withTicks(ref, "rename");
	const hide = withTicks(ref, "hide");
	const move = withTicks(parentRef, "move");
	const action = useAction();
	const host = useViewHost();
	const [open, setOpen] = useState<"move" | "delete" | undefined>(undefined);
	if (info?.present !== true) return null;
	return (
		<>
			<RowHeading>{t("manage")}</RowHeading>
			<RowList data={{ "data-things-manage": "" }}>
				<OpensWithRow
					onChoose={
						rename === undefined
							? undefined
							: (next) => action.run((ctx) => rename.setOpensWith({ opensWith: next }, ctx))
					}
					opensWith={info.opensWith}
					target={{ kind: "workspace", workspace }}
				/>
				{hide === undefined || info.parent === null ? null : (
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
				)}
				{move === undefined || info.parent === null ? null : (
					<>
						<ActionRow
							data={{ "data-things-move-open": "" }}
							label={t("moveOpen")}
							onChoose={() => setOpen("move")}
							plain
						/>
						<ActionRow
							danger
							data={{ "data-things-archive": "archive" }}
							Icon={ArchiveIcon}
							label={t("archive")}
							onChoose={() => action.run((ctx) => move.archiveWorkspace({ workspace, archived: true }, ctx))}
						/>
						<ActionRow
							danger
							data={{ "data-things-delete-place": "" }}
							Icon={DeleteIcon}
							label={t("deleteOpen")}
							onChoose={() => setOpen("delete")}
						/>
					</>
				)}
			</RowList>
			{info.parent === null ? <RowNote Icon={LockIcon}>{t("topFixed")}</RowNote> : null}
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
						if (parent !== null) host.openTarget({ kind: "workspace", workspace: parent });
					}}
					text={t("deletePlaceText")}
					title={t("deleteTitle", info.name)}
				/>
			) : null}
		</>
	);
}
