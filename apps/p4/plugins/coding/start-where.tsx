// The start screen's sentence of where the session works, under its question (target §20, "The view"): a project or a
// folder. With no project (the place Global), one pill: "Work without a project" while the session gets a scratch
// folder (how it starts empty and keeps nothing is no word of the person's), "at <machine>" added off This device;
// "Work in <folder>" for a folder (the location picker's phrase words: "~/code/pi", "~/code/pi at build-box"). At a project
// (or another place): "Work on <place>", and while it works in the place's own default folder a quiet "Change folder"
// beside it (the default its tooltip); once another folder is picked, "Work on <place> in <folder>", the folder a
// pill of its own. The location page opened from either (and Change location… in the command menu) offers the
// place's own folder first, the way back to it. Where's pill opens its place page, which offers "Choose a folder…" in every state: a folder instead
// of a project, at Global. A × follows once either differs from where the screen starts over (the rail's root, the
// location its Defaults give), putting both back, as "No project" on Where's page does.

import { Button, IconButton, Tooltip } from "@earendil-works/elanor-react";
import { Pi, type WorkspaceId } from "@earendil-works/p4/v1";
import { type MachineId, ThisDevice } from "@earendil-works/p4/v1/environments";
import type { Location } from "@earendil-works/p4/v1/harness";
import type { LocationChoice, LocationChoiceOrNull } from "@earendil-works/p4/v1/sessions";
import { CloseIcon, FolderIcon, useMessages, useNames, useThings, useWorkspace } from "@earendil-works/p4/v1/web";
import { useOpenCommandMenu } from "@earendil-works/p4/v1/web/commands";
import { useMachines } from "@earendil-works/p4/v1/web/environments";
import { LocationCommand, LocationPage, LocationPicker, type LocationPreset } from "@earendil-works/p4/v1/web/sessions";
import type { ReactNode } from "react";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";
import { PlacePicker } from "./place-picker.tsx";

/**
 * Where the session works, as the sentence shows it: the place's default (its Defaults' choice, none picked or the pick
 * the same), a pick of the person's, or a failed first message's kept session's location (read only: the retry goes
 * there).
 */
export type StartLocation =
	| { readonly kind: "default"; readonly value: LocationChoiceOrNull }
	| { readonly kind: "picked"; readonly value: LocationChoiceOrNull; readonly preset: LocationChoiceOrNull }
	| { readonly kind: "kept"; readonly value: Location | null };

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
	// Where's page offers a folder instead of a project, at the rail's root, while the location can be picked.
	const folder =
		location === undefined || location.kind === "kept"
			? undefined
			: { workspace: root, value: location.value, onChange: picks.onFolder };
	const info = held.kind === "ready" ? held.held.data.info : undefined;
	// A place known and not Global: a project (or another place), its own folder offered first as the way back.
	const project = info !== undefined && info.kind !== Pi.name;
	const preset =
		!project || location === undefined || location.kind === "kept"
			? undefined
			: {
					title: messages.message("projectFolder", names.place(info.kind, info.name)),
					value: location.kind === "picked" ? location.preset : location.value,
					onPick: picks.onDefault,
				};
	// Change location… in the command menu: the location page as the folder's own picker opens it.
	const command =
		location === undefined || location.kind === "kept" ? null : (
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
				<span className={styles.startPart}>
					<span className={styles.startWords}>{t("workOn")}</span>
					<PlacePicker folder={folder} onChange={picks.onWhere} root={root} value={where} />
				</span>
				<ProjectLocation location={location} onLocation={picks.onLocation} preset={preset} where={where} />
				{reset}
			</>
		);
	// No project (or the place still loading, refused, failed: Where says so): the location is Where's words.
	const scratch = scratchOf(location);
	return (
		<span className={styles.startPart}>
			{command}
			<span className={styles.startWords}>{scratch === undefined ? t("workIn") : t("work")}</span>
			<PlacePicker
				folder={folder}
				label={held.kind === "ready" ? labelOf(location, scratch, where) : undefined}
				onChange={picks.onWhere}
				root={root}
				value={where}
			/>
			{reset}
		</span>
	);
}

/** A scratch folder's machine (`null`: This device), the one `location` chooses; none for a folder or nothing yet. */
function scratchOf(location: StartLocation | undefined): MachineId | null | undefined {
	if (location === undefined || location.kind === "kept") return undefined;
	const choice = location.value;
	if (choice === null) return null;
	return choice.kind === "scratch" ? choice.machine : undefined;
}

/** Where's words with no project: "without a project" for a scratch folder (`scratch`), else the folder's. */
function labelOf(location: StartLocation | undefined, scratch: MachineId | null | undefined, where: WorkspaceId) {
	if (scratch !== undefined) return <WithoutProject machine={scratch} workspace={where} />;
	if (location === undefined) return "";
	return location.kind === "kept" ? (
		<LocationPicker look="phrase" value={location.value} workspace={where} />
	) : (
		<LocationPicker look="phrase" takes="choice" value={location.value} workspace={where} />
	);
}

/**
 * The location at a project: nothing while it loads; its default, a quiet "Change folder" opening the location page
 * (the commands plugin off: nothing to open, nothing shown); a pick, "in <folder>", its pill; a kept session's, its
 * words read only. The location page offers `preset`, the project's own folder, first.
 */
function ProjectLocation({
	where,
	location,
	onLocation,
	preset,
}: {
	readonly where: WorkspaceId;
	readonly location: StartLocation | undefined;
	readonly onLocation: (choice: LocationChoice) => void;
	readonly preset: LocationPreset | undefined;
}) {
	const { t } = useMessages(messages);
	const open = useOpenCommandMenu();
	if (location === undefined) return null;
	switch (location.kind) {
		case "default":
			return open === undefined ? null : (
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
			);
		case "picked":
			return (
				<InFolder>
					<LocationPicker
						look="phrase"
						onChange={onLocation}
						preset={preset}
						takes="choice"
						value={location.value}
						workspace={where}
					/>
				</InFolder>
			);
		case "kept":
			return (
				<InFolder>
					<LocationPicker look="phrase" value={location.value} workspace={where} />
				</InFolder>
			);
	}
}

/** "in <folder>": the sentence's part naming a folder at a project. */
function InFolder({ children }: { readonly children: ReactNode }) {
	const { t } = useMessages(messages);
	return (
		<span className={styles.startPart}>
			<span className={styles.startWords}>{t("workOnIn")}</span>
			{children}
		</span>
	);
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
 * "without a project", "at <machine>" added for a scratch folder off This device (`machine` `null`: This device), named
 * once the machines are known.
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
	return (
		<span data-coding-start-scratch="">
			{t("withoutProject")} <span className={styles.startJoiner}>{t("atMachine")}</span> {name}
		</span>
	);
}

/** What `WithoutProject` asks of the place's things: This device's row. */
const DEVICE = { kind: ThisDevice } as const;
