// A location in plain words: the machine and the folder, as `~/…` below the machine's home once that home is known
// (in a sentence the folder's name alone, the home as "Home", its full path where the phrase shows it). The home is
// `Files`' followed `home` (it reaches the machine as the person holds it; one reference per page); a home that can't be
// had leaves full paths, and says so where a choice depends on it. A scratch folder, made only when its session is,
// has no path yet: it reads "Scratch folder".

import { type FolderPath, fromHome, lastName, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { Files } from "@earendil-works/pi-roam/v1/files";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { useHeld, useMessages, useMessageText, useThings } from "@earendil-works/pi-roam/v1/web";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { type ReactNode, useMemo } from "react";
import type { LocationChoiceOrNull } from "./contract.ts";
import type { LocationPickerProps, LocationPickerValue } from "./contract.web.ts";
import { messages } from "./messages.ts";

/**
 * What a picker's words say: a folder (`value` `null`: This device's home, or `empty`'s words), or a new scratch folder
 * on a machine (`machine` `null`: This device), as `saidOf` reads a picker's value.
 */
export type Said =
	| { readonly kind: "folder"; readonly value: Location | null }
	| { readonly kind: "scratch"; readonly machine: MachineId | null };

/** What a picker's value says (`Said`): a choice's folder or scratch folder (`null`: on This device), or its folder. */
export function saidOf(value: LocationPickerValue): Said {
	if (value.takes !== "choice") return { kind: "folder", value: value.value };
	const choice = value.value;
	if (choice === null) return { kind: "scratch", machine: null };
	return choice.kind === "folder"
		? { kind: "folder", value: choice.location }
		: { kind: "scratch", machine: choice.machine };
}

/**
 * A location in plain words: the machine and the folder (a pill and an icon's tooltip: machine first; a phrase: the
 * folder's path below the home, placed with the machine off This device as the language says it, "~/code/pi" or
 * "~/code/pi at build-box", a scratch folder "a scratch folder", "a scratch folder at build-box", the joining words
 * ("at") marked `data-sessions-location-joiner` for the sentence's quiet words; a row: folder first; a header's line:
 * machine first, on This device the folder alone, as the session's read-only line), the folder as `~/…` below the
 * machine's home once known (`useLocationFolder`); a folder `null` This device's home (`~`), or `empty`'s words; a
 * scratch folder as "Scratch folder" ("a scratch folder" in a phrase).
 */
export function LocationWords({
	workspace,
	said,
	empty,
	look,
}: Pick<LocationPickerProps, "workspace" | "empty" | "look"> & { readonly said: Said }) {
	const text = useMessageText();
	// `empty`'s words need nothing held.
	if (said.kind === "folder" && said.value === null && empty !== undefined) return <>{text(empty)}</>;
	return <Words look={look} said={said} workspace={workspace} />;
}

/** The machine and the folder (see `LocationWords`), read from the machines, This device and the machine's home. */
function Words({ workspace, said, look }: Pick<LocationPickerProps, "workspace" | "look"> & { readonly said: Said }) {
	const { t } = useMessages(messages);
	const machinesHold = useMachines(workspace);
	const machines = machinesHold.kind === "ready" ? machinesHold.rows : undefined;
	const device = useThisDevice(workspace);
	const located = useLocationFolder(workspace, said.kind === "folder" ? said.value : null);
	const folder =
		said.kind === "folder"
			? located
			: { short: t("scratchFolder"), name: t("aScratchFolder"), path: t("scratchNote") };
	const at = said.kind === "folder" ? (said.value?.machine ?? null) : said.machine;
	// A machine no row names any more (deleted, out of reach): said so, once the machines are known.
	const machine =
		at === null
			? t("thisDevice")
			: (machines?.find((row) => row.machine === at)?.name ?? (machines === undefined ? "" : t("machineGone")));
	if (look === "row") return <>{t("machineFolder", folder.short, machine)}</>;
	// This device is where Pi Roam runs: on a header's line, and in a phrase, its folder alone says where (a phrase names
	// no machine before This device is known: most Pis have one).
	const here = at === null || at === device;
	if (look === "phrase")
		return (
			<>
				{phraseOf(said.kind, folder, here || device === undefined ? undefined : machine, (words, on) =>
					t("folderAtMachine", words, on),
				)}
			</>
		);
	return <>{look === "line" && here ? folder.short : t("machineFolder", machine, folder.short)}</>;
}

/**
 * A phrase's words (see `LocationWords`): a folder as its path below the home (`~/code/pi`), a scratch folder as "a
 * scratch folder"; off This device placed with the machine by `at` ("~/code/pi at build-box"), its joining words
 * marked `data-sessions-location-joiner`.
 */
function phraseOf(
	kind: Said["kind"],
	folder: LocationFolder,
	machine: string | undefined,
	at: (folder: string, machine: string) => string,
): ReactNode {
	const words = kind === "folder" ? folder.short : folder.name;
	if (machine === undefined) return words;
	// Rendered with marks in the folder's and the machine's places: what lies between them is the language's joining
	// words, wherever it puts them; their spaces stay outside the quiet words, as the sentence's own.
	const nodes: ReactNode[] = [];
	let offset = 0;
	for (const part of at(FOLDER_MARK, MACHINE_MARK).split(MARKS)) {
		if (part === FOLDER_MARK) nodes.push(words);
		else if (part === MACHINE_MARK) nodes.push(machine);
		else {
			const joiner = part.trim();
			const start = part.indexOf(joiner);
			nodes.push(
				part.slice(0, start),
				joiner === "" ? null : (
					<span data-sessions-location-joiner="" key={offset}>
						{joiner}
					</span>
				),
				part.slice(start + joiner.length),
			);
		}
		offset += part.length;
	}
	return nodes;
}

/** Stand for the folder and the machine while a phrase's words render: private use characters, which no text writes. */
const FOLDER_MARK = "\uE000";
const MACHINE_MARK = "\uE001";

/** Splits a phrase's rendered words at the marks, keeping them. */
const MARKS = /(\uE000|\uE001)/u;

/**
 * A location's folder in words: as `~` or `~/…` below its machine's home once known (`short`); by its name in a
 * sentence (`name`: "Home" for a home, a `~` reading on no Windows machine; a root, having no name, as it is); and as
 * its full path (`path`: `null` as This device's home once known, "Home" until then).
 */
export type LocationFolder = { readonly short: string; readonly name: string; readonly path: string };

/** Location `value`'s folder in words (`LocationFolder`), read from its machine's home (This device's for `null`). */
export function useLocationFolder(workspace: WorkspaceId, value: Location | null): LocationFolder {
	const { t } = useMessages(messages);
	const device = useThisDevice(workspace);
	const home = useHome(workspace, value?.machine ?? device);
	if (value === null) return { short: HOME, name: t("home"), path: home.kind === "known" ? home.home : t("home") };
	const short = shortened(value.folder, home);
	return { short, name: short === HOME ? t("home") : lastName(value.folder) || value.folder, path: value.folder };
}

/**
 * Location choice `choice` as one line of text, as a phrase says it but for a scratch folder's capital (a menu row's
 * title): "~/code/pi", "~/code/pi at build-box", "Scratch folder", "Scratch folder at build-box" (`device` This device's
 * machine, a choice's `null`); none until the machines are known.
 */
export function useChoiceText(
	workspace: WorkspaceId,
	choice: LocationChoiceOrNull,
	device: MachineId | undefined,
): string | undefined {
	const { t } = useMessages(messages);
	const machinesHold = useMachines(workspace);
	const folder = useLocationFolder(workspace, choice?.kind === "folder" ? choice.location : null);
	if (machinesHold.kind !== "ready" || device === undefined) return undefined;
	const at = choice === null ? device : choice.kind === "scratch" ? choice.machine : choice.location.machine;
	const name =
		at === device ? undefined : (machinesHold.rows.find((row) => row.machine === at)?.name ?? t("machineGone"));
	const words = choice === null || choice.kind === "scratch" ? t("scratchFolder") : folder.short;
	return name === undefined ? words : t("folderAtMachine", words, name);
}

/** This device's machine where `workspace` is, once its row is known. */
export function useThisDevice(workspace: WorkspaceId): MachineId | undefined {
	const devices = useThings(workspace, { kind: ThisDevice });
	// This device implements the machine interface: its thing's id is a machine's, which the row types as its kind.
	return devices.kind === "ready" ? (devices.rows[0]?.thing as MachineId | undefined) : undefined;
}

/** How a home folder reads. */
export const HOME = "~";

/**
 * A machine's home as the page has it: being asked, known (with the folder its scratch folders go in), or not to be
 * had (its words, where the failure gave some).
 */
export type Home =
	| { readonly kind: "asking" }
	| { readonly kind: "known"; readonly home: FolderPath; readonly scratch: string }
	| { readonly kind: "failed"; readonly error: string | undefined };

/** `folder` as `~` or `~/…` when it is the known home or below it, else as it is. */
export function shortened(folder: string, home: Home): string {
	return (home.kind === "known" ? fromHome(folder, home.home) : undefined) ?? folder;
}

/**
 * Machine `machine`'s home (`Files { workspace, machine }`'s followed `home`): asking for none and while it loads;
 * failed when the hold or its read failed, or the reader is kept out (the words then show full paths, the choices say
 * so).
 */
export function useHome(workspace: WorkspaceId, machine: MachineId | undefined): Home {
	const hold = useHeld(Files, machine === undefined ? undefined : { workspace, machine }, READ_HOME);
	const text = useMessageText();
	const read = hold.kind === "ready" ? hold.held.data.home : undefined;
	const known = read?.kind === "found" ? read.home : undefined;
	const scratch = read?.kind === "found" ? read.scratch : undefined;
	// The hold refused, the reader kept out, or the home's read failed: its words (Files' message, else its own).
	const refused =
		hold.kind === "failed"
			? hold.error
			: hold.kind === "unavailable"
				? hold.why
				: read?.kind === "failed"
					? read.message === undefined
						? read.details
						: text(read.message)
					: undefined;
	const failed = hold.kind === "failed" || hold.kind === "unavailable" || read?.kind === "failed";
	return useMemo((): Home => {
		if (failed) return { kind: "failed", error: refused };
		return known === undefined || scratch === undefined ? ASKING : { kind: "known", home: known, scratch };
	}, [failed, refused, known, scratch]);
}

const ASKING = { kind: "asking" } as const;

/** What the words read of a machine's `Files`: its home. */
const READ_HOME = ["home"] as const;
