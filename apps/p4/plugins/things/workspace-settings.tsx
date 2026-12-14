// A workspace's Settings face (target §18 `Settings`, a workspace's branch; §20 "Workspace Settings"): one screen on
// the thing Settings frame, desktop and phone alike, every control applying at once. What it shows around the things
// is the workspace kind's face (`workspaceFaceOf`: Share, the Manage rows) and what its host offers (`manage`).
// - The way up: "‹ <parent> Settings" (`SettingsUp`; none at Pi).
// - The head: the workspace kind's icon, its name as the title (renamed in place with Rename: Enter or leaving it
//   saves, Escape cancels), "<kind> · in <parent>" (Pi: its kind alone). Titled by its host (`titled: "host"`): none.
// - Things: one list by displayed name, local and inherited together, by kind or interface group: a group of several
//   one row with their count, folding their rows open in place below it (no sheet, no search; which groups are open
//   is the face's own state, never stored or in the address). Only the nearest override shows. A muted origin follows
//   each inherited thing's name, never a group heading. A thing's row opens its Settings face through the view host
//   (one history step), also one the reader isn't let in on; its ⋯ its sheet (`ThingRowSheet`), shown on a row the
//   reader is let in on and on any other whose sheet holds an action for them (`row-actions.ts`: Delete, Override
//   here, Hide here). The face reads the management listing whole and groups and filters it on the page. + New here
//   ends the list, followed by Inherit things (with Hide, below Pi, where offered) and Disabled here, with Enable for
//   a Hide holder.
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
	type OpensWith,
	type ThingId,
	ThingKindsView,
	type ViewId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import {
	type Access,
	ActionRow,
	AddIcon,
	AddThing,
	Apps,
	ArchiveIcon,
	CheckIcon,
	ChevronRightIcon,
	ChoiceList,
	ChoiceRow,
	DeleteIcon,
	groupRows,
	LockIcon,
	MoveDialog,
	overrideStateOf,
	PiSettings,
	type RegisteredApp,
	RowHeading,
	RowList,
	RowNote,
	RowSheet,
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
	usePathRows,
	useRegistry,
	useWorkspace,
	ValueRow,
	VisibilityOffIcon,
} from "@earendil-works/p4/v1/web";
import {
	type KindGroup,
	type More,
	type RowData,
	useDialog,
	useOpenThing,
	type WorkspaceFaceShown,
	WorkspacePages,
	workspaceFaceOf,
} from "@earendil-works/p4/v1/web/kit";
import { memo, type ReactNode, useContext, useMemo, useState } from "react";
import { SettingsNavigation } from "./contract.web.ts";
import { ErrorLine } from "./error-line.tsx";
import { OpensWithRow, useOpensWithChoices } from "./opens-with-choice.tsx";
import { page } from "./page-messages.ts";
import { AllGroupsRow, AllLinksRow, AllPeopleRow } from "./pi-overviews.tsx";
import { useSheetActions } from "./row-actions.ts";
import { ConfirmSheet } from "./row-sheet.tsx";
import { FoldRow } from "./rows.tsx";
import { SETTINGS, SettingsUp } from "./settings-up.tsx";
import { ShareRows } from "./share-rows.tsx";
import { ThingRowSheet } from "./thing-row-sheet.tsx";
import styles from "./thing-settings.module.css";
import { PlaceName } from "./thing-title.tsx";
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
	// The same path as Opens with, not another Workspace hold per origin.
	const path = usePathRows({ kind: "workspace", workspace });
	const origins = useMemo(() => {
		if (path.kind !== "ready") return undefined;
		return new Map(path.rows.map((step) => [step.workspace, names.place(step.kind, step.name)]));
	}, [path, names]);
	const kindsView = useHeld(ThingKindsView, {}, KINDS);
	const kinds = kindsView.kind === "ready" ? kindsView.held.data.kinds : undefined;
	const pages = useRegistry(WorkspacePages);
	const me = useMe();
	const navigation = useContext(SettingsNavigation);
	const links = useLinks();
	const [adding, setAdding] = useState(false);
	// The lists below are memo parts given values made once per change of what they are made of (the rows, the kinds,
	// the face), never of the place's `info`: a rename renders the head alone.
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
	const hidden = useMemo(() => rows?.filter((row) => row.from !== null && row.hidden) ?? [], [rows]);
	if (info?.present !== true || face === undefined) return null;
	const pi = info.parent === null;
	// The parent, named from the face's path (Pi down to here), not a hold of its own.
	const parent = path.kind === "ready" ? path.rows.at(-2) : undefined;
	const parentName = parent === undefined ? undefined : names.place(parent.kind, parent.name);
	const owner = me?.kind === "person" && me.owner;
	return (
		<div className={styles.face} data-things-workspace-settings={workspace}>
			{navigation === "parent" ? <SettingsUp to={parent} /> : null}
			{titled === "host" ? null : <Head parent={parentName} workspace={workspace} />}
			{shown === undefined ? null : (
				<>
					<RowHeading>{t("things")}</RowHeading>
					<RowList data={{ "data-things-list": "" }}>
						<KindGroups
							order="name"
							origins={origins}
							idle={shown.idle}
							place={names.place(info.kind, info.name)}
							rows={shown.rows}
							workspace={workspace}
						/>
						{ready?.can.make === undefined ? null : (
							<ActionRow
								data={{ "data-things-new-here": "" }}
								Icon={AddIcon}
								label={t("newHere")}
								onChoose={() => setAdding(true)}
							/>
						)}
					</RowList>
					{offered.includes("inheritThings") ? <InheritThings parent={parentName} workspace={workspace} /> : null}
					{hidden.length === 0 ? null : <HiddenHere rows={hidden} workspace={workspace} />}
				</>
			)}
			{/* The things' listing or the kinds' data refused: their words where the list would be. */}
			<ErrorLine
				failure={managed.kind === "failed" ? managed.error : undefined}
				text={kindsView.kind === "failed" ? kindsView.error : undefined}
			/>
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
		<div className={styles.head} data-things-head="">
			<span className={styles.kindIcon}>
				<Icon />
			</span>
			<div className={styles.headText}>
				<PlaceName workspace={workspace} />
				<Text className={styles.line}>
					{info.parent === null || parent === undefined ? kind : t("kindIn", kind, parent)}
				</Text>
			</div>
		</div>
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
	if (info?.present !== true) return null;
	return (
		<KindGroups order="kind" place={names.place(info.kind, info.name)} rows={rows} tap={tap} workspace={workspace} />
	);
}

/**
 * `rows` in groups (`groupRows`), each a kind or, for kinds implementing an interface with a heading, that interface
 * (the add sheet's rule: Anthropic and OpenAI Codex are one "Model provider" group, This device and an SSH host one
 * "Machines"): Settings orders by the name shown, HereRows keeps the kind order. One thing gets its own row, several
 * one row with their count that folds their rows open in place below it. Which groups are open is this list's own
 * state: not stored, not in the address, gone with the face. A thing's tap opens its Settings face (`tap: "settings"`,
 * let in or not) or the thing itself (`tap: "open"`), through the view host, its ⋯ its sheet: with `tap: "open"` and on
 * a row the reader is let in on always, on any other only where its sheet holds an action for the reader (no ⋯ over an
 * empty sheet). Nothing while the kinds' data loads.
 */
const KindGroups = memo(function KindGroups({
	workspace,
	rows,
	order,
	place,
	origins,
	idle = NONE_IDLE,
	tap = "settings",
}: {
	readonly workspace: WorkspaceId;
	readonly rows: readonly ManagedRow[];
	readonly order: "name" | "kind";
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
	const grouping = useKindGrouping();
	// The thing whose row's sheet is open, by its id: its row read live, the sheet gone with it (moved, deleted).
	const [chosen, setChosen] = useState<ThingId | undefined>(undefined);
	// The groups folded open, by key.
	const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(NONE_UNFOLDED);
	// The rows not let in on get a ⋯ only where their sheet holds an action: theirs are the only actions asked.
	const unread = useMemo(() => (tap === "open" ? NO_ROWS : rows.filter((row) => !row.letIn)), [rows, tap]);
	const actionsOf = useSheetActions(workspace, unread, tap === "open" ? "view" : "settings");
	const open = (row: ManagedRow) =>
		tap === "open"
			? openThing(workspace, row.thing, row)
			: links.open({ kind: "thing", workspace, thing: row.thing }, SETTINGS);
	const more = (row: ManagedRow, name: string): More | undefined =>
		tap === "open" || row.letIn || Object.values(actionsOf(row)).includes(true)
			? {
					label: t("rowActions", name),
					onChoose: () => setChosen(row.thing),
					data: { "data-things-row-more": row.thing },
				}
			: undefined;
	const toggle = (key: string) =>
		setUnfolded((was) => {
			const next = new Set(was);
			if (!next.delete(key)) next.add(key);
			return next;
		});
	if (grouping === undefined) return null;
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
	const ordered = groupRows(rows, kindOfRow, grouping).map(({ group, rows }) => {
		const only = rows.length === 1 ? rows[0] : undefined;
		const name = only === undefined ? group.title : names.thing(only.kind, only.name);
		return { group, rows, name };
	});
	if (order === "name") ordered.sort((a, b) => a.name.localeCompare(b.name));
	return (
		<>
			{ordered.map(({ group, rows: things, name }) => (
				<GroupRows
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
					onClose={() => setChosen(undefined)}
					row={selected}
					workspace={workspace}
				/>
			)}
		</>
	);
});

/** No rows. */
const NO_ROWS: readonly ManagedRow[] = [];

/** No group folded open. */
const NONE_UNFOLDED: ReadonlySet<string> = new Set();

/** A name with its origin when inherited. */
type RowLabel = (name: string, row: ManagedRow) => ReactNode;

/** A thing's row's ⋯, if it has one. */
type RowMore = (row: ManagedRow, name: string) => More | undefined;

/**
 * A group's rows: its one thing's row, else the group's fold (its icon, its title, their count while folded) and, while
 * `open`, its things below it a step in, by name, each with its kind's icon and, in an interface's group, its kind's
 * title at the end where the thing's name isn't that title ("Anthropic").
 */
function GroupRows({
	group,
	name,
	rows,
	label,
	more,
	onOpen,
	open,
	onToggle,
}: {
	readonly group: KindGroup;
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

/** Disabled here, folded: each thing hidden from above, with Enable for a Hide holder. */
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
					label={t("disabledHere")}
					value={String(rows.length)}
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
	const [picking, setPicking] = useState(false);
	const listed = [...(apps?.byId.values() ?? [])].map(({ value }) => value).filter((app) => app.listed);
	const app = listed.find((each) => each.id === current);
	return (
		<>
			<ValueRow
				data={{ "data-things-start-app": "" }}
				label={t("startApp")}
				onChoose={setter === undefined ? undefined : () => setPicking(true)}
				value={app === undefined ? "" : text(app.title)}
			/>
			{picking && setter !== undefined ? (
				<StartAppSheet current={current} listed={listed} onClose={() => setPicking(false)} setter={setter} />
			) : null}
		</>
	);
}

/**
 * The start app's sheet, one per opening: a pick closes this opening's sheet once the server took it (never one opened
 * since), the picks held while one is out.
 */
function StartAppSheet({
	current,
	listed,
	setter,
	onClose,
}: {
	readonly current: ViewId | null | undefined;
	readonly listed: readonly RegisteredApp[];
	readonly setter: Access<typeof DefaultApp, "set">;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const text = useMessageText();
	const { sheet, open } = useDialog(onClose);
	const action = useAction(setter);
	if (!open) return null;
	const pick = async (app: ViewId) => {
		const result = await action.run((ctx) => setter.setApp({ app }, ctx));
		if (result.kind === "done") sheet.close();
	};
	return (
		<SheetFrame onClose={sheet.close} title={t("startApp")}>
			<Stack gap="small">
				<Text>{t("startAppLine")}</Text>
				<ChoiceList>
					{listed.map((each) => (
						<ChoiceRow
							current={each.id === current}
							data={{ "data-things-start-app-choice": each.id }}
							disabled={action.pending}
							end={each.id === current ? <CheckIcon /> : undefined}
							Icon={each.icon}
							key={each.id}
							name={text(each.title)}
							onChoose={each.id === current ? undefined : () => pick(each.id)}
						/>
					))}
				</ChoiceList>
				<ErrorLine text={action.error} />
			</Stack>
		</SheetFrame>
	);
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

/** What the Start app row reads of the install's default. */
const APP = ["app"] as const;

/** A hold reading no member. */
const NO_READ = [] as const;
