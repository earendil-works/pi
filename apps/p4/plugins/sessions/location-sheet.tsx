// The folder picker's choices (`LocationChoices`, inside `LocationPicker`'s popover or sheet), one sheet in two states.
// Choosing: the machines the person may use where it is used (This device first, then the others by name; an offline
// one greyed and not offered), a tap only showing that machine's folders below; then on the chosen machine its home,
// the person's recent folders there (`RecentFolders`, up to five, newest first) and Browse…; a tap on a folder picks it.
// Browsing (Browse…): the machine's folders a level at a time (`useFolderListing`), the path as crumbs (from `~` below
// the home, else from `/`) that jump back up, a filter over the names shown, "Use <folder>" first (it picks the folder
// shown), each folder going a level down, More while the listing has another page; a folder that can't be listed says
// why, a machine that can't be reached too, each with Retry. Browsing is a state of the sheet, not a history step: its
// Back returns to the choosing state, the page's Back closes the sheet.

import { Button, Input, Stack, Text } from "@earendil-works/elanor-react";
import { type FolderPath, type Location, type MachineId, ThisDevice, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	CheckIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	ChoiceList,
	ChoiceRow,
	ComputerIcon,
	FolderIcon,
	FolderOpenIcon,
	HistoryIcon,
	HomeIcon,
	matchesWords,
	RowHeading,
	useHeld,
	useLive,
	useMachines,
	useMessages,
	useThings,
	useWatch,
} from "@earendil-works/p4/v1/web";
import { useMemo, useState } from "react";
import { RecentFolders } from "./contract.ts";
import { type Listing, useFolderListing } from "./folder-listing.ts";
import styles from "./location-picker.module.css";
import { HOME, shortened, useHome } from "./location-words.tsx";
import { messages } from "./messages.ts";

/**
 * The choices (see the file's head): `onPick` gets the folder picked; `nullIsHome`, whether a `null` value is This
 * device's home (its Home row then the current one), not "nothing chosen yet" (a picker's `empty`).
 */
export function LocationChoices({
	workspace,
	value,
	nullIsHome,
	onPick,
}: {
	readonly workspace: WorkspaceId;
	readonly value: Location | null;
	readonly nullIsHome: boolean;
	readonly onPick: (location: Location) => void;
}) {
	const devices = useThings(workspace, { kind: ThisDevice });
	const device = devices.kind === "ready" ? (devices.rows[0]?.thing as MachineId | undefined) : undefined;
	const [chosen, setChosen] = useState<MachineId | undefined>(value?.machine);
	const machine = chosen ?? device;
	const [browsing, setBrowsing] = useState<string | undefined>(undefined);
	if (machine === undefined) return null;
	if (browsing !== undefined)
		return (
			<Browse
				machine={machine}
				onBack={() => setBrowsing(undefined)}
				onBrowse={setBrowsing}
				onPick={(folder) => onPick({ machine, folder })}
				path={browsing}
				workspace={workspace}
			/>
		);
	return (
		<Choose
			device={device}
			machine={machine}
			nullIsHome={nullIsHome}
			onBrowse={setBrowsing}
			onMachine={setChosen}
			onPick={(folder) => onPick({ machine, folder })}
			value={value}
			workspace={workspace}
		/>
	);
}

/** The choosing state: the machines, then the chosen one's home, recent folders and Browse…. */
function Choose({
	workspace,
	device,
	machine,
	value,
	nullIsHome,
	onMachine,
	onPick,
	onBrowse,
}: {
	readonly workspace: WorkspaceId;
	readonly device: MachineId | undefined;
	readonly machine: MachineId;
	readonly value: Location | null;
	readonly nullIsHome: boolean;
	readonly onMachine: (machine: MachineId) => void;
	readonly onPick: (folder: FolderPath) => void;
	readonly onBrowse: (path: string) => void;
}) {
	const { t } = useMessages(messages);
	const machines = useMachines(workspace);
	const home = useHome(workspace, machine);
	const recent = useWatch(useLive(useHeld(RecentFolders, { machine }))?.folders);
	// This device first (it is the machine of a `null` value), then the others the person may use, by name.
	const usable = (machines ?? []).filter((row) => row.usable);
	const rows = [...usable.filter((row) => row.machine === device), ...usable.filter((row) => row.machine !== device)];
	const current = (folder: FolderPath) =>
		value === null
			? nullIsHome && machine === device && folder === home
			: value.machine === machine && value.folder === folder;
	const name = rows.find((row) => row.machine === machine)?.name ?? t("thisDevice");
	const shownFolder = value !== null && value.machine === machine ? value.folder : home;
	return (
		<Stack data-sessions-location-choose="" gap="xxSmall">
			<RowHeading>{t("machineHeading")}</RowHeading>
			<ChoiceList>
				{rows.map((row) => {
					const offline = row.status === "unavailable";
					return (
						<ChoiceRow
							current={row.machine === machine}
							data={{ "data-sessions-location-machine": row.machine }}
							disabled={offline}
							end={offline ? t("machineOffline") : row.machine === machine ? <CheckIcon /> : undefined}
							Icon={ComputerIcon}
							key={row.machine}
							name={row.name}
							onChoose={() => onMachine(row.machine)}
						/>
					);
				})}
			</ChoiceList>
			<RowHeading>{t("folderOnMachine", name)}</RowHeading>
			<ChoiceList>
				<ChoiceRow
					current={home !== null && current(home)}
					data={{ "data-sessions-location-home": "" }}
					disabled={home === null}
					end={home === null ? t("connecting") : <span className={styles.path}>{home}</span>}
					Icon={HomeIcon}
					name={t("home")}
					onChoose={home === null ? undefined : () => onPick(home)}
				/>
				{(recent ?? [])
					.filter((folder) => folder !== home)
					.map((folder) => (
						<ChoiceRow
							current={current(folder)}
							data={{ "data-sessions-location-recent": folder }}
							end={current(folder) ? <CheckIcon /> : undefined}
							Icon={HistoryIcon}
							key={folder}
							name={shortened(folder, home)}
							onChoose={() => onPick(folder)}
						/>
					))}
				<ChoiceRow
					data={{ "data-sessions-location-browse": "" }}
					end={<ChevronRightIcon />}
					Icon={FolderOpenIcon}
					name={t("browse")}
					onChoose={() => onBrowse(shownFolder ?? HOME)}
				/>
			</ChoiceList>
		</Stack>
	);
}

/** The browsing state: one folder of `machine` at `path` (see the file's head). */
function Browse({
	workspace,
	machine,
	path,
	onBack,
	onBrowse,
	onPick,
}: {
	readonly workspace: WorkspaceId;
	readonly machine: MachineId;
	readonly path: string;
	readonly onBack: () => void;
	readonly onBrowse: (path: string) => void;
	readonly onPick: (folder: FolderPath) => void;
}) {
	const { t } = useMessages(messages);
	const machines = useMachines(workspace);
	const name = machines?.find((row) => row.machine === machine)?.name ?? t("thisDevice");
	const { listing, retry } = useFolderListing(workspace, machine, path);
	return (
		<Stack
			data-sessions-location-browse-at={listing.kind === "listed" ? listing.path : path}
			data-sessions-location-listed={listing.kind === "listed" ? "" : undefined}
			gap="xxSmall"
		>
			<div className={styles.bar}>
				<Button
					data-sessions-location-back=""
					density="compact"
					hierarchy="tertiary"
					iconStart={<ChevronLeftIcon />}
					onClick={onBack}
				>
					{t("back")}
				</Button>
				<Text className={styles.barTitle}>{name}</Text>
			</div>
			<Shown listing={listing} name={name} onBrowse={onBrowse} onPick={onPick} retry={retry} />
		</Stack>
	);
}

/** What a browsed folder shows: its crumbs, filter, Use and folders; or while loading, or why it can't. */
function Shown({
	listing,
	name,
	onBrowse,
	onPick,
	retry,
}: {
	readonly listing: Listing;
	readonly name: string;
	readonly onBrowse: (path: string) => void;
	readonly onPick: (folder: FolderPath) => void;
	readonly retry: () => void;
}) {
	const { t } = useMessages(messages);
	const [filter, setFilter] = useState("");
	const words = useMemo(() => filter.trim(), [filter]);
	switch (listing.kind) {
		case "loading":
			return <Text className={styles.note}>{t("loadingFolders")}</Text>;
		case "unreachable":
		case "failed":
			return (
				<Stack className={styles.note} data-sessions-location-failed="" gap="xxSmall">
					<Text role="alert">
						{listing.kind === "unreachable" ? t("unreachable", name) : t(FAILED[listing.page.reason])}
					</Text>
					<div>
						<Button density="compact" hierarchy="secondary" onClick={retry}>
							{t("retry")}
						</Button>
					</div>
				</Stack>
			);
		case "listed": {
			const shown = words === "" ? listing.folders : listing.folders.filter((folder) => matchesWords(folder, words));
			const here = shortened(listing.path, listing.home);
			return (
				<>
					<Crumbs home={listing.home} onBrowse={onBrowse} path={listing.path} />
					<Input
						aria-label={t("filterFolders")}
						data-sessions-location-filter=""
						onChange={(event) => setFilter(event.currentTarget.value)}
						placeholder={t("filterFolders")}
						value={filter}
					/>
					<ChoiceList>
						<ChoiceRow
							data={{ "data-sessions-location-use": listing.path }}
							Icon={CheckIcon}
							name={t("useFolder", here)}
							onChoose={() => onPick(listing.path)}
						/>
						{shown.map((folder) => (
							<ChoiceRow
								data={{ "data-sessions-location-folder": folder }}
								end={<ChevronRightIcon />}
								Icon={FolderIcon}
								key={folder}
								name={folder}
								onChoose={() => onBrowse(childOf(listing.path, folder))}
							/>
						))}
						{listing.more === undefined ? null : (
							<ChoiceRow
								data={{ "data-sessions-location-more": "" }}
								Icon={undefined}
								name={t("moreFolders")}
								onChoose={listing.more}
							/>
						)}
					</ChoiceList>
					{listing.folders.length === 0 ? <Text className={styles.note}>{t("noFolders")}</Text> : null}
				</>
			);
		}
	}
}

/** Why a folder can't be listed, as the person reads it. */
const FAILED = {
	missing: "folderMissing",
	notFolder: "folderNotFolder",
	denied: "folderDenied",
	hidden: "folderHidden",
} as const;

/** `folder` in `parent` (a full path). */
function childOf(parent: FolderPath, folder: string): string {
	return parent === "/" ? `/${folder}` : `${parent}/${folder}`;
}

/** `path` as steps to tap: `~` and the folders below the home, else `/` and each folder; the last one is where it is. */
function Crumbs({
	path,
	home,
	onBrowse,
}: {
	readonly path: FolderPath;
	readonly home: FolderPath;
	readonly onBrowse: (path: string) => void;
}) {
	const steps = crumbsOf(path, home);
	return (
		<nav aria-label={path} className={styles.crumbs} data-sessions-location-crumbs="">
			{steps.map((step, index) =>
				index === steps.length - 1 ? (
					<span aria-current="location" className={styles.crumbHere} key={step.path}>
						{step.label}
					</span>
				) : (
					<span className={styles.crumbStep} key={step.path}>
						<Button
							data-sessions-location-crumb={step.path}
							density="compact"
							hierarchy="tertiary"
							onClick={() => onBrowse(step.path)}
						>
							{step.label}
						</Button>
						<ChevronRightIcon className={styles.crumbGap} />
					</span>
				),
			)}
		</nav>
	);
}

/** `path`'s steps (see `Crumbs`). */
function crumbsOf(path: string, home: string): readonly { readonly label: string; readonly path: string }[] {
	const below = path === home || path.startsWith(`${home}/`);
	const first = below ? { label: HOME, path: home } : { label: "/", path: "/" };
	const rest = (below ? path.slice(home.length) : path).split("/").filter((part) => part !== "");
	const steps = [first];
	let at = first.path;
	for (const part of rest) {
		at = at === "/" ? `/${part}` : `${at}/${part}`;
		steps.push({ label: part, path: at });
	}
	return steps;
}
