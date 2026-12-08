// A workspace's Settings face (target §18 `Settings`, a workspace's branch; §20 "Workspace Settings"): one screen on
// the thing Settings frame, desktop and phone alike, every control applying at once.
// - The head: the workspace kind's icon, its name as the title (renamed in place with Rename: Enter or leaving it
//   saves, Escape cancels), "<kind> · in <parent>" (Pi: its kind alone). Titled by its host (`titled: "host"`): none.
// - Here: the things living here, then + New here (the add sheet at the place). From <place>, one group per place
//   above, nearest first: the things reaching here from there, read only behind their rows. Of an `override` kind only
//   the one in effect shows (the nearest: one here hides those above). Within a group the things go by kind, the
//   override and one-per-place kinds first, then by kind title: a kind with one thing shows the thing, one with more
//   one row "<kind> N" whose sheet lists them by name with a search over their names (the place's managed things are
//   read whole, `useManagedThings`, as the rail and What is here read them; the sheet filters and searches those rows on
//   the page). A row opens the thing (its view, else its Settings face). Hidden here (N), folded last, each with Show
//   for a Hide holder.
// - This Pi (at Pi, for its owners): Start app (`DefaultApp`), then the rows plugins contribute (`PiSettings`: the
//   chrome's Plugins).
// - Share as rows (`ShareRows`: the parties, Add people, Invite link, the open links, Private).
// - Manage: Opens with, Show things from above (with Hide), Move… and Archive (with Move on the parent); Pi a 🔒 line.
// A reader inert here (only on the path to where they are present) sees nothing.

import { Button, Heading, Input, Stack, Text } from "@earendil-works/elanor-react";
import {
	DefaultApp,
	type KindName,
	type ManagedRow,
	QUERY_MAX,
	type WorkspaceId,
	withTicks,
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
	compareNames,
	LockIcon,
	MoveDialog,
	matchesWords,
	PiSettings,
	RowHeading,
	RowList,
	RowNote,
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
	useWatch,
	useWorkspace,
	ValueRow,
	VisibilityOffIcon,
} from "@earendil-works/p4/v1/web";
import { type KeyboardEvent, useState } from "react";
import { ActionError } from "./action-error.tsx";
import { type KindView, ThingKindsView } from "./kinds-view.ts";
import { OpensWithRow } from "./opens-with-choice.tsx";
import { page } from "./page-messages.ts";
import { AllGroupsRow, AllLinksRow } from "./pi-overviews.tsx";
import { RowSheet } from "./row-sheet.tsx";
import { ShareRows } from "./share-rows.tsx";
import { WorkspacePages } from "./thing-page.ts";
import { ThingRowSheet } from "./thing-row-sheet.tsx";
import styles from "./thing-settings.module.css";
import titles from "./thing-title.module.css";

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
							place={info.name}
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
	const parent = useWorkspace(info?.parent ?? undefined);
	const parentName = useWatch(parent.kind === "ready" ? parent.ref.info : undefined)?.name;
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
				<WorkspaceName workspace={workspace} />
				<Text className={styles.line}>
					{info.parent === null || parentName === undefined ? kind : t("kindIn", kind, parentName)}
				</Text>
			</div>
		</div>
	);
}

/** The workspace's name as the title; with Rename, pressed, a text field in place (Enter or leaving it saves). */
function WorkspaceName({ workspace }: { readonly workspace: WorkspaceId }) {
	const held = useWorkspace(workspace);
	const ref = held.kind === "ready" ? held.ref : undefined;
	const info = useWatch(ref?.info);
	const rename = withTicks(ref, "rename");
	const action = useAction();
	// The text being edited; `undefined` while the title shows.
	const [editing, setEditing] = useState<string | undefined>(undefined);
	const name = info?.name ?? "";
	const title = (
		<Heading className={titles.title} data-things-name="" level={2}>
			{name}
		</Heading>
	);
	if (rename === undefined) return title;
	if (editing === undefined)
		return (
			<button
				className={titles.titleButton}
				data-things-rename-open=""
				onClick={() => setEditing(name)}
				type="button"
			>
				{title}
			</button>
		);
	const save = () => {
		const next = editing.trim();
		if (next === "" || next === name) return setEditing(undefined);
		action.run(async (ctx) => {
			await rename.setName({ name: next }, ctx);
			setEditing(undefined);
		});
	};
	return (
		<Stack gap="xxSmall">
			<input
				aria-label={name}
				autoComplete="off"
				// biome-ignore lint/a11y/noAutofocus: the press that asked to rename puts the cursor in the name.
				autoFocus
				className={titles.titleInput}
				data-things-rename=""
				disabled={action.pending}
				onBlur={save}
				onChange={(event) => setEditing(event.currentTarget.value)}
				onKeyDown={(event: KeyboardEvent) => {
					if (event.key === "Enter") save();
					if (event.key === "Escape") setEditing(undefined);
				}}
				value={editing}
			/>
			<ActionError text={action.error} />
		</Stack>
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
	const held = useWorkspace(from);
	const name = useWatch(held.kind === "ready" ? held.ref.info : undefined)?.name;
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
}: {
	readonly workspace: WorkspaceId;
	readonly rows: readonly ManagedRow[];
}) {
	const kinds = useWatch(useHeld(ThingKindsView, {})?.kinds);
	const held = useWorkspace(workspace);
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	if (kinds === undefined || info?.present !== true) return null;
	return <KindGroups kinds={kinds} place={info.name} rows={rows} workspace={workspace} />;
}

/**
 * `rows` by kind: the override and one-per-place kinds first, then by kind title; a kind with one thing its row, one
 * with more one row with their count, opening their list.
 */
function KindGroups({
	workspace,
	rows,
	kinds,
	place,
}: {
	readonly workspace: WorkspaceId;
	readonly rows: readonly ManagedRow[];
	readonly kinds: Readonly<Record<string, KindView>>;
	/** Where the rows live: this place, or the one above they come from (their sheets' line). */
	readonly place: string;
}) {
	const names = useNames();
	const icon = useKindIcon();
	const sheet = useSheet();
	// The thing whose row's sheet is open.
	const [chosen, setChosen] = useState<ManagedRow | undefined>(undefined);
	// The kind whose things the sheet lists.
	const [listing, setListing] = useState<KindName | undefined>(undefined);
	const byKind = new Map<KindName, ManagedRow[]>();
	for (const row of rows) byKind.set(row.kind, [...(byKind.get(row.kind) ?? []), row]);
	const rank = (kind: KindName) => (kinds[kind]?.override === true ? 0 : kinds[kind]?.onePerPlace === true ? 1 : 2);
	const ordered = [...byKind.keys()].sort((a, b) => rank(a) - rank(b) || names.kind(a).localeCompare(names.kind(b)));
	const open = (row: ManagedRow) => setChosen(row);
	const listed = listing === undefined ? undefined : byKind.get(listing);
	return (
		<>
			{ordered.map((kind) => {
				const things = byKind.get(kind) ?? [];
				const [only] = things;
				if (things.length === 1 && only !== undefined)
					return (
						<ValueRow
							data={{ "data-things-row": only.thing }}
							Icon={icon(kind)}
							key={only.thing}
							label={names.thing(kind, only.name)}
							onChoose={() => open(only)}
						/>
					);
				return (
					<ValueRow
						data={{ "data-things-kind-group": kind }}
						Icon={icon(kind)}
						key={kind}
						label={names.kind(kind)}
						onChoose={() => {
							setListing(kind);
							sheet.open(KIND_LIST);
						}}
						value={String(things.length)}
					/>
				);
			})}
			{listing === undefined || listed === undefined || !sheet.isOpen(KIND_LIST) ? null : (
				// A pick opens the thing's row sheet over the list.
				<KindList kind={listing} onClose={sheet.close} onOpen={open} rows={listed} />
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

/** A kind's things at the place, in a sheet: by name, searched by their names; a pick opens one. */
function KindList({
	kind,
	rows,
	onOpen,
	onClose,
}: {
	readonly kind: KindName;
	readonly rows: readonly ManagedRow[];
	readonly onOpen: (row: ManagedRow) => void;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const names = useNames();
	const icon = useKindIcon();
	const [query, setQuery] = useState("");
	const title = names.kind(kind);
	const found = rows.filter((row) => matchesWords(names.thing(kind, row.name), query)).sort(compareNames);
	return (
		<SheetFrame onClose={onClose} title={title}>
			<Stack data-things-kind-list={kind} gap="small">
				<Input
					aria-label={t("searchKind", title)}
					data-things-kind-search=""
					maxLength={QUERY_MAX}
					onChange={(event) => setQuery(event.currentTarget.value)}
					placeholder={t("searchKind", title)}
					value={query}
				/>
				{found.length === 0 ? <Text>{t("noneFoundHere")}</Text> : null}
				<ChoiceList>
					{found.map((row) => (
						<ChoiceRow
							data={{ "data-things-kind-item": row.thing }}
							Icon={icon(kind)}
							key={row.thing}
							name={names.thing(kind, row.name)}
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
	const place = useWatch(ref?.info)?.name ?? "";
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
							<ActionError text={action.error} />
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
						<ActionError text={action.error} />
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
	const parentHeld = useWorkspace(info?.parent ?? undefined);
	const parentRef = parentHeld.kind === "ready" ? parentHeld.ref : undefined;
	const parentName = useWatch(parentRef?.info)?.name;
	const rename = withTicks(ref, "rename");
	const hide = withTicks(ref, "hide");
	const move = withTicks(parentRef, "move");
	const action = useAction();
	const [moving, setMoving] = useState(false);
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
						description={t("showsThingsLine", parentName ?? "")}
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
							onChoose={() => setMoving(true)}
							plain
						/>
						<ActionRow
							danger
							data={{ "data-things-archive": "archive" }}
							Icon={ArchiveIcon}
							label={t("archive")}
							onChoose={() => action.run((ctx) => move.archiveWorkspace({ workspace, archived: true }, ctx))}
						/>
					</>
				)}
			</RowList>
			{info.parent === null ? <RowNote Icon={LockIcon}>{t("topFixed")}</RowNote> : null}
			<ActionError text={action.error} />
			{moving && info.parent !== null ? (
				<MoveDialog
					kind={info.kind}
					moving="workspace"
					onClose={() => setMoving(false)}
					parent={info.parent}
					workspace={workspace}
				/>
			) : null}
		</>
	);
}
