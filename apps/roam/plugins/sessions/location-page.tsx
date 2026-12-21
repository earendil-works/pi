// The location page (target §21, "Commands and keys"; `LocationPicker`, `/v1/web/sessions`): where a session works,
// chosen in the command menu. The location pill opens the menu on it, Change location… and Change default location…
// answer it. One field: the machine is a chip in it (the location's own when it is usable and online, else This
// device, else the first online), Backspace in the empty field takes it away and the page lists the machines to pick
// another (one offline shown, not picked). With a machine:
// - nothing typed: for a holder of a location choice (`takes: "choice"`) a new scratch folder there first; the location's
//   own folder there (marked current; the home row when it is the home), its home, the person's recent folders there,
//   Browse… (the current folder's subfolders, as a path typed), then the other machines;
// - words: the recent folders, Home and the machine's folders below the base folder matching them (`Files.search`,
//   folders alone), then the machines matching them;
// - a path (`~/…`, a full one, one holding a separator: `location-query.ts`): "Use <path>", then the subfolders of the
//   folder it names starting with the name after its last separator (`Files.complete`). For a person with Use on the
//   machine (`Files.access`) the machine says beside the listing what of the path isn't there (`Files.nearestFolder`:
//   it alone knows how it spells a name, `Code` for `code`, and where `..` and links lead); a path not there gets
//   "Create <path>" instead, after those subfolders, its hint how many folders it makes where that is more than one
//   (a typo above the last name): its pick makes them (`makeFolder`), then applies it.
// The base folder is where the location works on the machine shown: its own folder (a worktree, a folder picked at
// Global), unless that is a scratch folder (below the machine's scratch root, `Files`' `home`) or lies below the
// place's own folder (the preset's, a project's: a subfolder picked there keeps the project's folder the base), else
// the place's own; a chip after the machine's that Backspace takes away; none at the home, or once taken away: the
// home. A search runs below it, a relative path is read in it, and the folders below it are said by their path there
// (`apps/roam`), a path typed from `~` or in full by its home's or full words: in a repository the person points the
// session at its subfolders, and a search of the whole home, cut by its bounds, would miss them.
// A pick changes the location and closes the menu; Tab on a folder (or a press on Browse… or a machine) goes on into it
// instead: its path typed with a separator after it, listing its subfolders. A path a person typed or a search found
// is placed by the machine first (`Files.folder`: a location stores the machine's spelling; one missing or no folder is
// refused there, shown as the pick's failure; `Files.makeFolder` places the folder it made). A search runs after a
// pause in typing; a changed query cancels the one out, whose answer is dropped.

import {
	appendedPath,
	type Context,
	type FolderPath,
	lastName,
	pathBelow,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { Files, type FilesReach } from "@earendil-works/pi-roam/v1/files";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import {
	AddIcon,
	CheckIcon,
	type CommandResult,
	ComputerIcon,
	ErrorLine,
	FolderIcon,
	FolderOpenIcon,
	HistoryIcon,
	HomeIcon,
	type PlainAccess,
	useAction,
	useHeld,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import {
	CommandGroup,
	CommandItem,
	useCommandMenuChip,
	useCommandMenuInput,
	useCommandMenuQuery,
} from "@earendil-works/pi-roam/v1/web/commands";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { useLayoutEffect, useMemo, useState } from "react";
import type { LocationChoice, LocationChoiceOrNull } from "./contract.ts";
import type { LocationPreset } from "./contract.web.ts";
import { continuedQuery, type LocationAsk, locationAsk, spokenFolder } from "./location-query.ts";
import { type Home, useChoiceText, useHome, useThisDevice } from "./location-words.tsx";
import { messages } from "./messages.ts";
import { RecentFolders } from "./own.ts";

/**
 * A location as the page reads it: where it is used, and a folder (`takes: "folder"`: whether `null` is This device's
 * home, else nothing chosen yet, a picker's `empty`) or a location choice (`takes: "choice"`: a folder or a new scratch
 * folder, `null` a scratch folder on This device), and how a pick changes it (the holder's own call: its promise, which
 * the pick answers, so a refusal reaches the menu's failure notice; nothing, for a holder taking the change in place).
 */
export type Holder =
	| {
			readonly takes: "folder";
			readonly workspace: WorkspaceId;
			readonly value: Location | null;
			readonly nullIsHome: boolean;
			readonly onChange: (location: Location) => CommandResult;
			/** The place's own folder, offered first (`LocationPreset`, a folder's). */
			readonly preset?: LocationPreset | undefined;
	  }
	| {
			readonly takes: "choice";
			readonly workspace: WorkspaceId;
			readonly value: LocationChoiceOrNull;
			readonly onChange: (choice: LocationChoice) => CommandResult;
			/** The place's own location, offered first (`LocationPreset`). */
			readonly preset?: LocationPreset | undefined;
	  };

/**
 * A holder as the page's rows read it: its folder (`null`: none, This device's home where `nullIsHome`) and its pick;
 * for a holder of a choice, the machine whose new scratch folder is chosen (none: a folder is) and its pick.
 */
type Picking = {
	readonly workspace: WorkspaceId;
	readonly value: Location | null;
	readonly nullIsHome: boolean;
	readonly pick: (location: Location) => CommandResult;
	readonly scratch: Scratch | undefined;
};

/** A holder of a choice's scratch folder: the machine it is chosen on (none: a folder is), and its pick. */
type Scratch = { readonly on: MachineId | undefined; readonly pick: (machine: MachineId) => CommandResult };

/** `holder` as the rows read it (`Picking`), `device` This device's machine (a choice's `null`). */
function pickingOf(holder: Holder, device: MachineId | undefined): Picking {
	const { workspace } = holder;
	if (holder.takes === "folder")
		return {
			workspace,
			value: holder.value,
			nullIsHome: holder.nullIsHome,
			pick: holder.onChange,
			scratch: undefined,
		};
	const choice = holder.value;
	const on = choice === null ? device : choice.kind === "scratch" ? choice.machine : undefined;
	return {
		workspace,
		value: choice?.kind === "folder" ? choice.location : null,
		nullIsHome: false,
		pick: (location) => holder.onChange({ kind: "folder", location }),
		scratch: { on, pick: (machine) => holder.onChange({ kind: "scratch", machine }) },
	};
}

/** The location page over `holder`: Change location…'s answer, and Change default location…'s. */
export function locationPage(holder: Holder): CommandResult {
	return { page: <LocationPage holder={holder} /> };
}

/** A machine's row as `useMachines` answers it. */
type MachineRow = Extract<ReturnType<typeof useMachines>, { kind: "ready" }>["rows"][number];

/** Which machine the page shows: the one it opened with, one picked, or none (its chip taken away: the machines). */
type Shown =
	| { readonly kind: "opened" }
	| { readonly kind: "picked"; readonly machine: MachineId }
	| { readonly kind: "choosing" };

/** The page (see the file's head). */
export function LocationPage({ holder }: { readonly holder: Holder }) {
	const device = useThisDevice(holder.workspace);
	const picking = pickingOf(holder, device);
	const { workspace, value } = picking;
	// The machine the location is on: its folder's, else its scratch folder's.
	const on = value?.machine ?? picking.scratch?.on;
	const machinesHold = useMachines(workspace);
	const machines = machinesHold.kind === "ready" ? machinesHold.rows : undefined;
	const [shown, setShown] = useState<Shown>({ kind: "opened" });
	const input = useCommandMenuInput();
	// This device first (it is the machine of a `null` value), then the others the person may use, by name.
	const rows = useMemo(() => {
		const usable = (machines ?? []).filter((row) => row.access === "use");
		return [...usable.filter((row) => row.machine === device), ...usable.filter((row) => row.machine !== device)];
	}, [machines, device]);
	// Only a machine the person may use and that is online is ever the one whose folders show.
	const pickable = (machine: MachineId | undefined) =>
		rows.find((row) => row.machine === machine && row.status !== "unavailable");
	const machine =
		shown.kind === "choosing"
			? undefined
			: shown.kind === "picked"
				? pickable(shown.machine)
				: (pickable(on) ?? pickable(device) ?? rows.find((row) => row.status !== "unavailable"));
	useCommandMenuChip(
		machine === undefined ? undefined : { label: machine.name, onRemove: () => setShown({ kind: "choosing" }) },
	);
	if (machines === undefined) return null;
	const choose = (row: MachineRow) => () => {
		setShown({ kind: "picked", machine: row.machine });
		input.setQuery("");
	};
	const preset =
		holder.preset === undefined ? null : (
			<Preset current={chosenOf(holder)} device={device} preset={holder.preset} workspace={workspace} />
		);
	if (machine === undefined)
		return (
			<>
				{preset}
				<Machines choose={choose} current={on ?? device} kind="choosing" rows={rows} />
			</>
		);
	return (
		<>
			{preset}
			<Folders device={device} holder={picking} listed={presetFolder(holder)} machine={machine} />
			<Machines choose={choose} current={undefined} kind="others" rows={rows.filter((row) => row !== machine)} />
		</>
	);
}

/**
 * The place's own location (`preset`), first and in a group of its own, by its words ("~/code/pi",
 * "~/code/pi at build-box", "Scratch folder", "Scratch folder at build-box"), checked while it is `current`; shown for no
 * query or words it matches, never for a path typed.
 */
function Preset({
	preset,
	current,
	workspace,
	device,
}: {
	readonly preset: LocationPreset;
	readonly current: LocationChoiceOrNull | undefined;
	readonly workspace: WorkspaceId;
	readonly device: MachineId | undefined;
}) {
	const { t } = useMessages(messages);
	const query = useCommandMenuQuery();
	const title = useChoiceText(workspace, preset.value, device);
	// As the machines: a path typed asks for folders, the preset stays out of its way.
	const words = locationAsk(query, undefined).kind === "search" ? query : "";
	if (title === undefined || (words === "" && query.trim() !== "")) return null;
	if (rankLabel(words, title) === 0) return null;
	const chosen = current !== undefined && sameChoice(preset.value, current);
	return (
		<CommandGroup title={preset.title}>
			<CommandItem
				hint={chosen ? t("current") : undefined}
				icon={chosen ? CheckIcon : FolderIcon}
				onPick={preset.onPick}
				title={title}
			/>
		</CommandGroup>
	);
}

/** Whether location choices `a` and `b` are the same (`null`: a scratch folder on This device), field by field. */
function sameChoice(a: LocationChoiceOrNull, b: LocationChoiceOrNull): boolean {
	if (a === null || b === null) return a === b;
	if (a.kind === "scratch") return b.kind === "scratch" && a.machine === b.machine;
	return b.kind === "folder" && a.location.machine === b.location.machine && a.location.folder === b.location.folder;
}

/**
 * The machines `rows` matching the query, each going on to its folders (`choose`), `current` checked, one offline
 * shown and not picked: the machines to choose from (`choosing`: with none online, the line saying so), or the others
 * below a machine's folders (`others`: none, nothing shown).
 */
function Machines({
	rows,
	current,
	kind,
	choose,
}: {
	readonly rows: readonly MachineRow[];
	readonly current: MachineId | undefined;
	readonly kind: "choosing" | "others";
	readonly choose: (row: MachineRow) => () => void;
}) {
	const { t } = useMessages(messages);
	const query = useCommandMenuQuery();
	const words = locationAsk(query, undefined).kind === "search" ? query : "";
	const matching = rows.filter((row) => rankLabel(words, row.name) > 0);
	// A path typed asks for folders: the machines stay out of its way.
	if (words === "" && query.trim() !== "") return null;
	if (kind === "others" && matching.length === 0) return null;
	const online = rows.some((row) => row.status !== "unavailable");
	return (
		<CommandGroup title={messages.message(kind === "others" ? "otherMachines" : "machineHeading")}>
			{kind === "choosing" && !online ? <ErrorLine text={t("noMachine")} /> : null}
			{matching.map((row) =>
				row.status === "unavailable" ? (
					<CommandItem
						hint={t("machineOffline")}
						icon={ComputerIcon}
						key={row.machine}
						onContinue={NOTHING}
						title={row.name}
					/>
				) : (
					<CommandItem
						icon={row.machine === current ? CheckIcon : ComputerIcon}
						key={row.machine}
						onContinue={choose(row)}
						title={row.name}
					/>
				),
			)}
		</CommandGroup>
	);
}

/** An offline machine's continue: none (it is shown, never picked). */
const NOTHING = () => {};

/** What the page reads of the person's recent folders. */
const FOLDERS = ["folders"] as const;

/** No recent folders: while they load, or refused. */
const NO_FOLDERS: readonly FolderPath[] = [];

/** `Files`' hold for the searches and the placing: its reach alone, whether a folder may be made. */
const FILES_READ = ["access"] as const;

/** The folder of `holder`'s preset, listed above the machine's folders (never again among them); none for no folder. */
function presetFolder(holder: Holder): Location | undefined {
	const preset = holder.preset?.value;
	return preset?.kind === "folder" ? preset.location : undefined;
}

/** What `holder` has chosen, as a choice (a folder holder's `null`, nothing chosen or the home: none). */
function chosenOf(holder: Holder): LocationChoiceOrNull | undefined {
	if (holder.takes === "choice") return holder.value;
	return holder.value === null ? undefined : { kind: "folder", location: holder.value };
}

/**
 * `machine`'s folders as the query asks for them (see the file's head), but `listed` (the preset's, shown above);
 * `device` is This device's machine.
 */
function Folders({
	holder,
	machine,
	device,
	listed,
}: {
	readonly holder: Picking;
	readonly machine: MachineRow;
	readonly device: MachineId | undefined;
	readonly listed: Location | undefined;
}) {
	const { t } = useMessages(messages);
	const query = useCommandMenuQuery();
	const input = useCommandMenuInput();
	const { workspace, value } = holder;
	const home = useHome(workspace, machine.machine);
	const homeFolder = home.kind === "known" ? home.home : undefined;
	const recentHold = useHeld(RecentFolders, { machine: machine.machine }, FOLDERS);
	const recent = recentHold.kind === "ready" ? recentHold.held.data.folders.rows : NO_FOLDERS;
	const filesHold = useHeld(Files, { workspace, machine: machine.machine }, FILES_READ);
	const files = filesHold.kind === "ready" ? filesHold.held.plain : undefined;
	const access = filesHold.kind === "ready" ? filesHold.held.data.access : undefined;
	// The machine's refusal (Use withdrawn, out of reach): said in the page's place, never an empty list.
	const refused =
		filesHold.kind === "failed" ? filesHold.error : filesHold.kind === "unavailable" ? filesHold.why : undefined;
	const action = useAction(filesHold.kind === "ready" ? filesHold.held : undefined);
	const at = machine.machine;
	const [widened, setWidened] = useState(false);
	const scope = widened ? undefined : baseOf(at, value, listed, home);
	useCommandMenuChip(scope === undefined ? undefined : { label: lastName(scope), onRemove: () => setWidened(true) });
	const base = scope ?? homeFolder;
	const ask = locationAsk(query, homeFolder, base);
	const { found, stale, shown } = useFound(files, access, ask, base, query.trim(), action.overlap);
	const current = (folder: string) =>
		value === null
			? holder.nullIsHome && at === device && folder === homeFolder
			: value.machine === at && value.folder === folder;
	const pick = (folder: FolderPath) => () => holder.pick({ machine: at, folder });
	// A path typed from `~` or in full keeps its words: its folders said from the home, or in full.
	const saidIn = ask.kind === "path" && !ask.relative ? undefined : scope;
	const goInto = (folder: string) => () => input.setQuery(continuedQuery(folder, homeFolder, saidIn));
	const title = messages.message("folderOnMachine", machine.name);
	const said = (folder: string) => spokenFolder(folder, homeFolder, saidIn);
	// A path typed or found is placed (or made) first, its refusal this page's, then the holder's change (its refusal the
	// holder's).
	const placeThen = (place: (calls: FilesCalls, ctx: Context) => Promise<FolderPath>) => async () => {
		if (files === undefined) return;
		const placed = await action.overlap((ctx) => place(files, ctx));
		return placed.kind === "done" ? holder.pick({ machine: at, folder: placed.value }) : placed;
	};
	const use = (path: string) => placeThen((calls, ctx) => calls.folder({ path }, ctx));
	const make = (path: string) => placeThen((calls, ctx) => calls.makeFolder({ path }, ctx));
	const icon = (folder: string, otherwise: typeof FolderIcon) => (current(folder) ? CheckIcon : otherwise);
	if (refused !== undefined)
		return (
			<CommandGroup title={title}>
				<ErrorLine text={refused} />
			</CommandGroup>
		);
	if (shown.path !== undefined) {
		const { path, query: typed } = shown;
		const folders = (found?.kind === "found" ? found.folders : NO_PATHS).map((folder) => (
			<CommandItem
				disabled={stale}
				icon={icon(folder, FolderIcon)}
				key={folder}
				onContinue={goInto(folder)}
				onPick={use(folder)}
				title={said(folder)}
			/>
		));
		// Put Create last, so Enter on a partial name takes a matching folder. While the machine checks the next
		// name, keep the previous action disabled. Key it by path so a press cannot finish on a different action.
		const making = found?.kind === "found" ? found.making : 0;
		return (
			<CommandGroup title={title}>
				{found !== undefined && making === 0 ? (
					<CommandItem
						disabled={stale}
						icon={icon(path, FolderIcon)}
						key={path}
						onContinue={goInto(path)}
						onPick={use(path)}
						title={t("usePath", typed)}
					/>
				) : null}
				{folders}
				{making > 0 ? (
					<CommandItem
						disabled={stale}
						hint={making > 1 ? t("newFolders", making) : undefined}
						icon={AddIcon}
						key={path}
						onContinue={goInto(path)}
						onPick={make(path)}
						title={t("createPath", typed)}
					/>
				) : null}
				<ErrorLine text={found?.kind === "failed" ? found.error : undefined} />
			</CommandGroup>
		);
	}
	const words = ask.kind === "search" ? ask.words : "";
	// Nothing typed: the location's own folder on this machine is the first row (Home when it is the home), so the
	// person sees where it works first, wherever they opened the page from.
	const above = listed?.machine === at ? listed.folder : undefined;
	const here =
		ask.kind === "empty" &&
		value !== null &&
		value.machine === at &&
		value.folder !== homeFolder &&
		value.folder !== above
			? value.folder
			: undefined;
	const recentShown = recent.filter(
		(folder) => folder !== homeFolder && folder !== here && folder !== above && rankLabel(words, said(folder)) > 0,
	);
	const searched = (found?.kind === "found" ? found.folders : NO_PATHS).filter(
		(folder) => !recentShown.some((each) => each === folder),
	);
	// Browse… lists the subfolders of the folder the location is in on this machine, else of its home.
	const browsed = value !== null && value.machine === at ? value.folder : homeFolder;
	const { scratch } = holder;
	return (
		<CommandGroup title={title}>
			{scratch === undefined || rankLabel(words, t("scratchFolder")) === 0 ? null : (
				<CommandItem
					hint={scratch.on === at ? t("current") : t("scratchHint")}
					icon={scratch.on === at ? CheckIcon : AddIcon}
					onPick={() => scratch.pick(at)}
					title={t("scratchFolder")}
				/>
			)}
			{here === undefined ? null : (
				<CommandItem
					hint={t("current")}
					icon={CheckIcon}
					onContinue={goInto(here)}
					onPick={pick(here)}
					title={said(here)}
				/>
			)}
			{rankLabel(words, t("home")) === 0 ? null : (
				<CommandItem
					hint={home.kind === "known" ? home.home : home.kind === "failed" ? home.error : t("connecting")}
					icon={homeFolder === undefined ? HomeIcon : icon(homeFolder, HomeIcon)}
					{...(homeFolder === undefined
						? { onContinue: NOTHING }
						: { onContinue: goInto(homeFolder), onPick: pick(homeFolder) })}
					title={t("home")}
				/>
			)}
			{recentShown.map((folder) => (
				<CommandItem
					icon={icon(folder, HistoryIcon)}
					key={folder}
					onContinue={goInto(folder)}
					onPick={pick(folder)}
					title={said(folder)}
				/>
			))}
			{searched.map((folder) => (
				<CommandItem
					disabled={stale}
					icon={icon(folder, FolderIcon)}
					key={folder}
					onContinue={goInto(folder)}
					onPick={use(folder)}
					title={said(folder)}
				/>
			))}
			{ask.kind === "empty" && browsed !== undefined ? (
				<CommandItem icon={FolderOpenIcon} onContinue={goInto(browsed)} title={t("browse")} />
			) : null}
			{/* The recent folders that can't be read say so, never shown as none. */}
			{recentHold.kind === "failed" ? <ErrorLine text={recentHold.error} /> : null}
			<ErrorLine text={found?.kind === "failed" ? found.error : undefined} />
		</CommandGroup>
	);
}

/**
 * The base folder on machine `at` (see the file's head) for location `value` and the preset's folder `listed`: none at
 * the home, and none while the home is asked (which scratch folder is, isn't known yet).
 */
function baseOf(at: MachineId, value: Location | null, listed: Location | undefined, home: Home): string | undefined {
	if (home.kind === "asking") return undefined;
	const preset = listed?.machine === at ? listed.folder : undefined;
	const scratch = home.kind === "known" ? home.scratch : undefined;
	const own =
		value?.machine === at && (scratch === undefined || pathBelow(scratch, value.folder) === undefined)
			? value.folder
			: undefined;
	const chosen = own === undefined || (preset !== undefined && pathBelow(preset, own) !== undefined) ? preset : own;
	return home.kind === "known" && chosen === home.home ? undefined : chosen;
}

const NO_PATHS: readonly string[] = [];

/**
 * What a search or a listing found for one ask: its folders (full paths) and, for a path, how many folders a make of
 * it makes (`making`, 0: it is there, or nobody asked); or why it failed.
 */
type Found =
	| { readonly kind: "found"; readonly folders: readonly string[]; readonly making: number }
	| { readonly kind: "failed"; readonly error: string };

/** The `Files` methods the page calls. */
type FilesCalls = Pick<PlainAccess<typeof Files>, "search" | "complete" | "folder" | "makeFolder" | "nearestFolder">;

/** How long typing pauses before a search or a listing runs. */
const PAUSE_MS = 10;

/**
 * An answer stays on screen, disabled, while a new query searches the same folder. Changing the Files hold,
 * access, base, kind of search or parent folder starts with nothing. Even typing back to the same words after
 * an edit starts a new request: only its own answer can enable the rows.
 */
function useFound(
	files: FilesCalls | undefined,
	access: FilesReach | undefined,
	ask: LocationAsk,
	base: string | undefined,
	query: string,
	overlap: ReturnType<typeof useAction>["overlap"],
) {
	const { kind } = ask;
	const folder = ask.kind === "path" ? ask.folder : undefined;
	const prefix = ask.kind === "path" ? ask.prefix : undefined;
	const path = ask.kind === "path" ? ask.path : undefined;
	const scope = useMemo(() => ({ files, access, base, kind, folder }), [files, access, base, kind, folder]);
	const request = useMemo(() => ({ scope, query, prefix, path }), [scope, query, prefix, path]);
	const [last, setLast] = useState<{ readonly request: typeof request; readonly answer: Found }>();
	useLayoutEffect(() => {
		const { scope, query, prefix, path } = request;
		const { files, access, base, kind, folder } = scope;
		if (files === undefined || kind === "empty" || kind === "waiting") return;
		const abort = new AbortController();
		const timer = setTimeout(async () => {
			const result = await overlap(async (context) => {
				const signalled = withAbortSignal(abort.signal, context);
				if (kind === "search" && base !== undefined) {
					const searched = await files.search({ folder: base, query, only: "folders" }, signalled);
					const folders = searched.files.flatMap(({ path }) => appendedPath(base, path) ?? []);
					return { kind: "found", folders, making: 0 } as const;
				}
				if (folder === undefined || prefix === undefined || path === undefined)
					return { kind: "found", folders: NO_PATHS, making: 0 } as const;
				const maker = access?.kind === "use" ? files : undefined;
				const [completed, making] = await Promise.all([
					files.complete({ folder, prefix }, signalled).then(
						(value) => ({ kind: "done", value }) as const,
						(error: unknown) => ({ kind: "failed", error }) as const,
					),
					// A path it can't tell about (a file on the way, a refusal) is offered no Create: 0.
					maker?.nearestFolder({ path }, signalled).then(
						({ missing }) => missing.length,
						() => 0,
					) ?? 0,
				]);
				// A folder not there lists nothing: its Create says it, never the listing's not-found.
				if (completed.kind === "failed" && making === 0) throw completed.error;
				const folders =
					completed.kind === "failed"
						? NO_PATHS
						: completed.value.entries.flatMap((entry) =>
								entry.kind === "directory" ? (appendedPath(completed.value.folder, entry.name) ?? []) : [],
							);
				return { kind: "found", folders, making } as const;
			});
			if (abort.signal.aborted) return;
			setLast({ request, answer: result.kind === "done" ? result.value : { kind: "failed", error: result.error } });
		}, PAUSE_MS);
		return () => {
			clearTimeout(timer);
			abort.abort();
		};
	}, [request, overlap]);
	if (last?.request.scope === scope && (last.request === request || last.answer.kind === "found"))
		return { found: last.answer, stale: last.request !== request, shown: last.request };
	return { found: undefined, stale: false, shown: request };
}
