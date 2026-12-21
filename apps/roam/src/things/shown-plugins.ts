// How the page shows a plugin (target §21, "Plugins"): by its manifest, never by code it runs. Its title and
// description are its `plugin.json`'s English, in another language a translation plugin's (`PluginTexts`: the reader's
// locale, then its base language, else the manifest's); its icon is its manifest's name of Pi Roam's set (`pluginIcon`,
// the shapes icon for none or an unknown name). A list holds `PluginInfo` once for each plugin it shows
// (`usePluginInfo`), so no answer grows with the number of plugins; the Plugins page translates its own rows' manifests
// (`usePluginWords`).

import type { ComposeContext, PluginName, RegistryTable } from "@earendil-works/pi-roam/v1";
import {
	AddIcon,
	AppsIcon,
	ArchiveIcon,
	ArrowBackIcon,
	ArrowDownwardIcon,
	ArrowUpwardIcon,
	AutoAwesomeIcon,
	BoltIcon,
	BuildIcon,
	CalendarMonthIcon,
	CallSplitIcon,
	ChatBubbleIcon,
	CheckIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	CloseIcon,
	CloseSmallIcon,
	CloudIcon,
	CloudOffIcon,
	CloudSyncIcon,
	CodeIcon,
	CompressIcon,
	ComputerIcon,
	DataObjectIcon,
	DeleteIcon,
	DescriptionIcon,
	DockToRightIcon,
	DownloadIcon,
	DraftIcon,
	DrawIcon,
	EditIcon,
	EditSquareIcon,
	ErrorIcon,
	ExpandLessIcon,
	ExpandMoreIcon,
	FolderIcon,
	FolderOpenIcon,
	ForumIcon,
	GroupIcon,
	HistoryIcon,
	HomeIcon,
	HowToVoteIcon,
	ImageIcon,
	InboxIcon,
	InfoIcon,
	InkEraserIcon,
	KeepIcon,
	KeepOffIcon,
	KeyboardArrowDownIcon,
	KeyboardCommandKeyIcon,
	KeyboardIcon,
	KeyIcon,
	LanIcon,
	LayersIcon,
	LinkIcon,
	LockIcon,
	LogoutIcon,
	MemoryIcon,
	MenuBookIcon,
	MenuIcon,
	MonitoringIcon,
	MoreHorizIcon,
	MoveUpIcon,
	NeurologyIcon,
	OpenInFullIcon,
	OpenInNewIcon,
	PersonAddIcon,
	PersonIcon,
	PersonRemoveIcon,
	PlugConnectIcon,
	PolicyIcon,
	PublicIcon,
	PublishedWithChangesIcon,
	RedoIcon,
	RefreshIcon,
	ReplyIcon,
	RestartAltIcon,
	SearchIcon,
	SettingsEthernetIcon,
	SettingsIcon,
	ShapesIcon,
	SmartToyIcon,
	StepsIcon,
	StopCircleIcon,
	SubdirectoryArrowRightIcon,
	TaskAltIcon,
	TerminalIcon,
	TitleIcon,
	UnarchiveIcon,
	UndoIcon,
	UploadFileIcon,
	useHeldEach,
	useMessages,
	useRegistry,
	ViewAgendaIcon,
	ViewColumn2Icon,
	VisibilityIcon,
	VisibilityOffIcon,
	WarningIcon,
} from "@earendil-works/pi-roam/v1/web";
import { type ComponentType, useMemo, useRef, useState } from "react";
import { messages } from "./messages.ts";
import { thingsPlugin } from "./plugin.ts";
import { PluginInfo, type PluginInfoRow } from "./plugin-info.ts";

/** Other languages' titles and descriptions of plugins, by plugin name, for one locale: what a translation plugin gives. */
export type PluginTextsEntry = {
	readonly locale: string;
	readonly plugins: Readonly<Record<string, { readonly title?: string; readonly description?: string }>>;
};

/** A plugin's words in one language: its title and description, each where the language has it. */
type PluginWordsIn = { readonly title?: string; readonly description?: string };

/** The plugins' words by canonical locale, then by plugin name. */
export type PluginTextsIndex = ReadonlyMap<string, ReadonlyMap<string, PluginWordsIn>>;

/**
 * Other languages' titles and descriptions of plugins (`PluginTextsEntry`): by canonical locale then name; of two for
 * one plugin and locale the first by plugin wins and the other is reported. Served on the page by the things layer.
 */
export const PluginTexts = thingsPlugin.registry<readonly PluginTextsEntry[], PluginTextsIndex>("plugin-texts", {
	version: 1,
});

/** `PluginTexts`' index of `table` (see `PluginTexts`): a locale that is no language tag reported and left out. */
export function composePluginTexts(
	table: RegistryTable<readonly PluginTextsEntry[]>,
	{ report }: ComposeContext,
): PluginTextsIndex {
	const index = new Map<string, Map<string, PluginWordsIn>>();
	const takenBy = new Map<string, string>();
	for (const { value, plugin } of table) {
		for (const entry of value) {
			const locale = canonical(entry.locale);
			if (locale === undefined) {
				report({ message: `plugin texts: "${entry.locale}" is no locale`, plugins: [plugin] });
				continue;
			}
			let byName = index.get(locale);
			if (byName === undefined) {
				byName = new Map();
				index.set(locale, byName);
			}
			for (const [name, words] of Object.entries(entry.plugins)) {
				const key = `${locale}\0${name}`;
				const taken = takenBy.get(key);
				if (taken !== undefined) {
					report({ message: `plugin texts: ${name} in ${locale} is contributed twice`, plugins: [taken, plugin] });
					continue;
				}
				takenBy.set(key, plugin);
				byName.set(name, words);
			}
		}
	}
	return index;
}

/** `locale` canonical (`pt-br` is `pt-BR`), or `undefined` when it is no language tag. */
function canonical(locale: string): string | undefined {
	try {
		return Intl.getCanonicalLocales(locale)[0];
	} catch {
		return undefined;
	}
}

/** A plugin as a list shows it: what everyone may see of it, its title and description in the reader's language, its icon. */
export type ShownPlugin = {
	readonly info: PluginInfoRow;
	readonly title: string;
	readonly description: string;
	readonly Icon: ComponentType;
};

/** What a plugin's words are made from: its manifest's name, English title and description. */
export type ManifestWords = { readonly name: string; readonly title: string; readonly description: string };

/** What `PluginInfo` is read for. */
const INFO = ["info"] as const;

/**
 * The plugins `names` names as a list shows them (held once each; a name with no chosen plugin now, or whose hold
 * failed, has no entry), `undefined` until every hold answered: a list sorted or grouped by their titles draws once
 * they are known, so no row moves under a pointer when they arrive. One map while the answers and the language stay:
 * call it once per list, never per row.
 */
export function usePluginInfo(names: readonly PluginName[]): ReadonlyMap<PluginName, ShownPlugin> | undefined {
	const kept = useKeptItems(names);
	const params = useMemo(() => kept.map((name) => ({ name })), [kept]);
	const holds = useHeldEach(PluginInfo, params, INFO);
	const words = usePluginWords();
	const infos = holds.map((hold) => (hold.kind === "ready" ? hold.held.data.info : null));
	// The answers' objects stay while unchanged: the map is made again only when one of them, or the language, changed.
	// A ref written in render, as a memo of a pure function of this render's inputs: writing it again (StrictMode, an
	// abandoned render) stores the same map for the same inputs. `useMemo` can't key on a new array of the same items.
	const last = useRef<{
		readonly infos: readonly (PluginInfoRow | null)[];
		readonly words: Words;
		readonly shown: Shown;
	}>(undefined);
	if (last.current === undefined || last.current.words !== words || !sameItems(last.current.infos, infos)) {
		const shown = new Map<PluginName, ShownPlugin>();
		for (const info of infos)
			if (info !== null) shown.set(info.name, { info, ...words(info), Icon: pluginIcon(info.icon) });
		last.current = { infos, words, shown };
	}
	return holds.some((hold) => hold.kind === "loading") ? undefined : last.current.shown;
}

/**
 * `items`, or the array given before while it holds the same items in the same order: a caller may pass the names its
 * list draws, made anew each render, and its holds stay as they are.
 */
function useKeptItems<T>(items: readonly T[]): readonly T[] {
	const [kept, setKept] = useState(items);
	const same = sameItems(kept, items);
	// React's state derived from a prop: set in render, this render redone at once with it.
	if (!same) setKept(items);
	return same ? kept : items;
}

/** What `usePluginInfo` answers. */
type Shown = ReadonlyMap<PluginName, ShownPlugin>;

/** What `usePluginWords` answers. */
type Words = (manifest: ManifestWords) => { readonly title: string; readonly description: string };

/** Whether `a` and `b` hold the same items, by identity, in order. */
function sameItems<T>(a: readonly T[], b: readonly T[]): boolean {
	return a.length === b.length && a.every((item, at) => item === b[at]);
}

/**
 * The translation of a manifest's title and description into the reader's language: the locale's, its base
 * language's (`de` for `de-AT`), else the manifest's English. One function while the language and the texts stay.
 */
export function usePluginWords(): Words {
	const texts = useRegistry(PluginTexts);
	const { locale } = useMessages(messages);
	return useMemo(() => {
		const languages =
			texts === undefined || locale === undefined
				? []
				: [texts.get(locale), texts.get(locale.split("-")[0]!)].filter((each) => each !== undefined);
		return ({ name, title, description }) => {
			const found = languages.map((byName) => byName.get(name));
			return {
				title: found.find((words) => words?.title !== undefined)?.title ?? title,
				description: found.find((words) => words?.description !== undefined)?.description ?? description,
			};
		};
	}, [texts, locale]);
}

/** The icon of a manifest's icon name: one of Pi Roam's set, else (none, or a name outside it) the shapes icon. */
export function pluginIcon(icon: string | null): ComponentType {
	// Its own names only: an inherited property (`constructor`) is no icon of the set.
	return icon !== null && Object.hasOwn(ICONS, icon) ? ICONS[icon]! : ShapesIcon;
}

/**
 * Pi Roam's icon set by Material name: the icons `/v1/web` exports, which a manifest names (`PLUGIN_ICONS` on the
 * server).
 */
const ICONS: Readonly<Record<string, ComponentType>> = {
	add: AddIcon,
	apps: AppsIcon,
	archive: ArchiveIcon,
	arrow_back: ArrowBackIcon,
	arrow_downward: ArrowDownwardIcon,
	arrow_upward: ArrowUpwardIcon,
	auto_awesome: AutoAwesomeIcon,
	bolt: BoltIcon,
	build: BuildIcon,
	calendar_month: CalendarMonthIcon,
	call_split: CallSplitIcon,
	chat_bubble: ChatBubbleIcon,
	check: CheckIcon,
	chevron_left: ChevronLeftIcon,
	chevron_right: ChevronRightIcon,
	close: CloseIcon,
	close_small: CloseSmallIcon,
	cloud: CloudIcon,
	cloud_off: CloudOffIcon,
	cloud_sync: CloudSyncIcon,
	code: CodeIcon,
	compress: CompressIcon,
	computer: ComputerIcon,
	data_object: DataObjectIcon,
	delete: DeleteIcon,
	description: DescriptionIcon,
	dock_to_right: DockToRightIcon,
	download: DownloadIcon,
	draft: DraftIcon,
	draw: DrawIcon,
	edit: EditIcon,
	edit_square: EditSquareIcon,
	error: ErrorIcon,
	expand_less: ExpandLessIcon,
	expand_more: ExpandMoreIcon,
	folder: FolderIcon,
	folder_open: FolderOpenIcon,
	forum: ForumIcon,
	group: GroupIcon,
	history: HistoryIcon,
	home: HomeIcon,
	how_to_vote: HowToVoteIcon,
	image: ImageIcon,
	inbox: InboxIcon,
	info: InfoIcon,
	ink_eraser: InkEraserIcon,
	keep: KeepIcon,
	keep_off: KeepOffIcon,
	keyboard_arrow_down: KeyboardArrowDownIcon,
	keyboard_command_key: KeyboardCommandKeyIcon,
	keyboard: KeyboardIcon,
	key: KeyIcon,
	lan: LanIcon,
	layers: LayersIcon,
	link: LinkIcon,
	lock: LockIcon,
	logout: LogoutIcon,
	memory: MemoryIcon,
	menu_book: MenuBookIcon,
	menu: MenuIcon,
	monitoring: MonitoringIcon,
	more_horiz: MoreHorizIcon,
	move_up: MoveUpIcon,
	neurology: NeurologyIcon,
	open_in_full: OpenInFullIcon,
	open_in_new: OpenInNewIcon,
	person_add: PersonAddIcon,
	person: PersonIcon,
	person_remove: PersonRemoveIcon,
	plug_connect: PlugConnectIcon,
	policy: PolicyIcon,
	public: PublicIcon,
	published_with_changes: PublishedWithChangesIcon,
	redo: RedoIcon,
	refresh: RefreshIcon,
	reply: ReplyIcon,
	restart_alt: RestartAltIcon,
	search: SearchIcon,
	settings_ethernet: SettingsEthernetIcon,
	settings: SettingsIcon,
	shapes: ShapesIcon,
	smart_toy: SmartToyIcon,
	steps: StepsIcon,
	stop_circle: StopCircleIcon,
	subdirectory_arrow_right: SubdirectoryArrowRightIcon,
	task_alt: TaskAltIcon,
	terminal: TerminalIcon,
	title: TitleIcon,
	unarchive: UnarchiveIcon,
	undo: UndoIcon,
	upload_file: UploadFileIcon,
	view_agenda: ViewAgendaIcon,
	view_column_2: ViewColumn2Icon,
	visibility: VisibilityIcon,
	visibility_off: VisibilityOffIcon,
	warning: WarningIcon,
};
