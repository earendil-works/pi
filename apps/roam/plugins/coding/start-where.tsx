// The start screen's sentence of where the session works, under its question (target §20, "The view"): a project or a
// folder. With no project (the place Global), one pill: "Work without a project" while the session gets a scratch
// folder (how it starts empty and keeps nothing is no word of the person's), "at <machine>" added off This device;
// "Work in <folder>" for a folder (the location picker's phrase words: "~/code/pi", "~/code/pi at build-box"). At a project
// (or another place): "Work on <place>", and while it works in the place's own default folder a quiet "Change folder"
// beside it (the default its tooltip); once another folder is picked, "Work on <place> in <folder>", the folder a
// pill of its own. The location page opened from either (and Change location… in the command menu) offers the
// place's own folder first, the way back to it. Where's pill opens its place page, where taking the project's chip away
// (or "No project") goes on to the location page: a folder instead of a project, at Global. A × follows once either
// differs from where the screen starts over (the rail's root, the location its Defaults give), putting both back. Each
// shape is one message with the pills as its slots (`/v1/web`'s `slot`), so each language orders its words around them.

import { Button, IconButton, Tooltip } from "@earendil-works/elanor-react";
import { Pi, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { LocationChoice, LocationChoiceOrNull } from "@earendil-works/pi-roam/v1/sessions";
import {
	CloseIcon,
	FolderIcon,
	sentenceParts,
	slot,
	useMessages,
	useNames,
	useThings,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useOpenCommandMenu } from "@earendil-works/pi-roam/v1/web/commands";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import {
	LocationCommand,
	LocationPage,
	LocationPicker,
	type LocationPreset,
} from "@earendil-works/pi-roam/v1/web/sessions";
import { Fragment, type ReactNode } from "react";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";
import { PlacePicker } from "./place-picker.tsx";

/**
 * Where the session works, as the sentence shows it: the place's default (its Defaults' choice, none picked or the pick
 * the same), or a pick of the person's.
 */
export type StartLocation =
	| { readonly kind: "default"; readonly value: LocationChoiceOrNull }
	| { readonly kind: "picked"; readonly value: LocationChoiceOrNull; readonly preset: LocationChoiceOrNull };

/** How the sentence changes where the session works. */
export type StartPicks = {
	/** Another place, at its default location. */
	readonly onWhere: (place: WorkspaceId) => void;
	/** Another location at the chosen place. */
	readonly onLocation: (choice: LocationChoice) => void;
	/** Back to the chosen place's own location. */
	readonly onDefault: () => void;
	/** A folder instead of a project: the location at the rail's root. */
	readonly onFolder: (choice: LocationChoice) => void;
};

/** What the sentence reads of the chosen place: its kind (Global's is no project). */
const INFO = ["info"] as const;

/**
 * The sentence (see the file's head): `where` the chosen place among those at and below `root`; `location` where the
 * session works there (none while it loads); `onReset` given, the ×.
 */
export function StartWhere({
	root,
	where,
	location,
	picks,
	onReset,
}: {
	readonly root: WorkspaceId;
	readonly where: WorkspaceId;
	readonly location: StartLocation | undefined;
	readonly picks: StartPicks;
	readonly onReset: (() => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const names = useNames();
	const held = useWorkspace(where, INFO);
	const reset =
		onReset === undefined ? null : (
			<IconButton
				aria-label={t("resetWhere")}
				className={styles.startReset}
				data-coding-start-reset=""
				density="compact"
				hierarchy="tertiary"
				onClick={onReset}
			>
				<CloseIcon />
			</IconButton>
		);
	// Where's page goes on to a folder instead of a project, at the rail's root, while the location can be picked.
	const folder =
		location === undefined ? undefined : { workspace: root, value: location.value, onChange: picks.onFolder };
	const info = held.kind === "ready" ? held.held.data.info : undefined;
	// A place known and not Global: a project (or another place), its own folder offered first as the way back.
	const project = info !== undefined && info.kind !== Pi.name;
	const preset =
		!project || location === undefined
			? undefined
			: {
					title: messages.message("projectFolder", names.place(info.kind, info.name)),
					value: location.kind === "picked" ? location.preset : location.value,
					onPick: picks.onDefault,
				};
	// Change location… in the command menu: the location page as the folder's own picker opens it.
	const command =
		location === undefined ? null : (
			<LocationCommand
				kind="start"
				onChange={picks.onLocation}
				preset={preset}
				value={location.value}
				workspace={where}
			/>
		);
	if (project)
		return (
			<>
				{command}
				<ProjectSentence
					location={location}
					onLocation={picks.onLocation}
					place={<PlacePicker folder={folder} onChange={picks.onWhere} root={root} value={where} />}
					preset={preset}
					where={where}
				/>
				{reset}
			</>
		);
	// No project (or the place still loading, refused, failed: Where says so): the location is Where's words.
	const scratch = scratchOf(location);
	return (
		<>
			{command}
			<PillSentence
				end={reset}
				parts={[
					<PlacePicker
						folder={folder}
						key="where"
						label={held.kind === "ready" ? labelOf(location, scratch, where) : undefined}
						onChange={picks.onWhere}
						root={root}
						value={where}
					/>,
				]}
				text={scratch === undefined ? t("workIn", slot(0)) : t("work", slot(0))}
			/>
		</>
	);
}

/**
 * The sentence at a project: "Work on <place>" while the location loads and at the place's default, a quiet "Change
 * folder" beside it there opening the location page (the commands plugin off: nothing to open, nothing shown); once
 * another folder is picked, "Work on <place> in <folder>", the folder a pill of its own. The location page offers
 * `preset`, the project's own folder, first.
 */
function ProjectSentence({
	where,
	place,
	location,
	onLocation,
	preset,
}: {
	readonly where: WorkspaceId;
	readonly place: ReactNode;
	readonly location: StartLocation | undefined;
	readonly onLocation: (choice: LocationChoice) => void;
	readonly preset: LocationPreset | undefined;
}) {
	const { t } = useMessages(messages);
	const open = useOpenCommandMenu();
	// One tree for both shapes: Where's pill stays mounted when a folder is picked or let go.
	return (
		<>
			{location?.kind === "picked" ? (
				<PillSentence
					parts={[
						place,
						<LocationPicker
							key="folder"
							look="phrase"
							onChange={onLocation}
							preset={preset}
							takes="choice"
							value={location.value}
							workspace={where}
						/>,
					]}
					text={t("workOnIn", slot(0), slot(1))}
				/>
			) : (
				<PillSentence parts={[place]} text={t("workOn", slot(0))} />
			)}
			{location?.kind !== "default" || open === undefined ? null : (
				<ChangeFolder
					onPress={() =>
						open({
							title: t("changeFolder"),
							page: (
								<LocationPage onChange={onLocation} preset={preset} value={location.value} workspace={where} />
							),
						})
					}
					tip={<LocationPicker look="line" takes="choice" value={location.value} workspace={where} />}
				/>
			)}
		</>
	);
}

/**
 * `text` (a message rendered with `slot(index)` values) with `parts` in their slots' places: each part a group with the
 * words before it, which never wraps; the words after the last part, then `end`, join the last group. The words are
 * trimmed: the group's gap sets them apart from the parts.
 */
function PillSentence({
	text,
	parts,
	end,
}: {
	readonly text: string;
	readonly parts: readonly ReactNode[];
	readonly end?: ReactNode;
}) {
	const groups: ReactNode[][] = [];
	let words: ReactNode[] = [];
	for (const [at, piece] of sentenceParts(text).entries()) {
		if (piece.kind === "slot") {
			// Keyed by its value, a part stays mounted when the sentence changes shape around it.
			groups.push([...words, <Fragment key={`part-${piece.index}`}>{parts[piece.index]}</Fragment>]);
			words = [];
		} else if (piece.text.trim() !== "")
			words.push(
				<span className={styles.startWords} key={`words-${at}`}>
					{piece.text.trim()}
				</span>,
			);
	}
	groups.at(-1)?.push(...words, <Fragment key="end">{end}</Fragment>);
	return groups.map((group, at) => (
		// biome-ignore lint/suspicious/noArrayIndexKey: the groups are the message's, in its order; a place keeps its group.
		<span className={styles.startPart} key={at}>
			{group}
		</span>
	));
}

/** A scratch folder's machine (`null`: This device), the one `location` chooses; none for a folder or nothing yet. */
function scratchOf(location: StartLocation | undefined): MachineId | null | undefined {
	if (location === undefined) return undefined;
	const choice = location.value;
	if (choice === null) return null;
	return choice.kind === "scratch" ? choice.machine : undefined;
}

/** Where's words with no project: "without a project" for a scratch folder (`scratch`), else the folder's. */
function labelOf(location: StartLocation | undefined, scratch: MachineId | null | undefined, where: WorkspaceId) {
	if (scratch !== undefined) return <WithoutProject machine={scratch} workspace={where} />;
	if (location === undefined) return "";
	return <LocationPicker look="phrase" takes="choice" value={location.value} workspace={where} />;
}

/** The quiet "Change folder" beside a project at its default folder, `tip` (where it works now) its tooltip. */
function ChangeFolder({ onPress, tip }: { readonly onPress: () => void; readonly tip: ReactNode }) {
	const { t } = useMessages(messages);
	return (
		<Tooltip.Root>
			<Tooltip.Trigger
				render={
					<Button
						className={styles.startChangeFolder}
						data-coding-start-change-folder=""
						density="compact"
						hierarchy="tertiary"
						iconStart={<FolderIcon />}
						onClick={onPress}
					/>
				}
			>
				{t("changeFolder")}
			</Tooltip.Trigger>
			<Tooltip.Portal>
				<Tooltip.Positioner>
					<Tooltip.Popup>{tip}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}

/**
 * "without a project" for a scratch folder, "without a project at <machine>" off This device (`machine` `null`: This
 * device) once the machines are known, the message's own words quiet.
 */
function WithoutProject({
	workspace,
	machine,
}: {
	readonly workspace: WorkspaceId;
	readonly machine: MachineId | null;
}) {
	const { t } = useMessages(messages);
	const devices = useThings(workspace, DEVICE);
	const machines = useMachines(workspace);
	// This device implements the machine interface: its thing's id is a machine's.
	const device = devices.kind === "ready" ? (devices.rows[0]?.thing as MachineId | undefined) : undefined;
	const name =
		machine === null || device === undefined || machine === device || machines.kind !== "ready"
			? undefined
			: machines.rows.find((row) => row.machine === machine)?.name;
	if (name === undefined) return <span data-coding-start-scratch="">{t("withoutProject")}</span>;
	const parts = [t("withoutProject"), name];
	return (
		<span data-coding-start-scratch="">
			{sentenceParts(t("withoutProjectAt", slot(0), slot(1))).map((piece, at) =>
				piece.kind === "slot" ? (
					parts[piece.index]
				) : (
					// biome-ignore lint/suspicious/noArrayIndexKey: the message's pieces, in its order.
					<span className={styles.startJoiner} key={at}>
						{piece.text}
					</span>
				),
			)}
		</span>
	);
}

/** What `WithoutProject` asks of the place's things: This device's row. */
const DEVICE = { kind: ThisDevice } as const;
