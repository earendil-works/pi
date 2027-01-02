// A file mention's chip (Max's Composer spec, "File chip"): a file's or a folder's icon and the path as its label says
// it, a folder's with its slash (`scripts/build.mjs`); its tooltip where it is, the machine and the full path, `@devbox:/home/me/scripts/build.mjs`,
// not the label's shortened one. The machine shows only there: a chip says what it names, not where (the machine as
// the person's machines list names it; one the list doesn't name, not the person's to use or the list not ready, is
// left out of the tooltip too). A file right in a place's uploads folder reads "Upload", quieter, then the name the
// person gave it ("Upload › crash.log"), its path read aloud after them, and its said text, `@<label>`, unseen. A sent
// one that is no upload the transcript draws itself (`useSentFile`).

import { Chip } from "@earendil-works/elanor-react";
import { lastName, pathParts } from "@earendil-works/pi-roam/v1";
import type { MentionWhere } from "@earendil-works/pi-roam/v1/mentions";
import { DescriptionIcon, FolderIcon, UploadFileIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import type { ChipProps, SentChip } from "@earendil-works/pi-roam/v1/web/mentions";
import styles from "./file-chip.module.css";
import { FileMention, type FileSubject } from "./file-mention.ts";
import { messages } from "./messages.ts";

/** The `file` mention type's chip (see the file's head). */
export function FileChip({ subject, label, where, place, outcome, WithTooltip }: ChipProps<FileSubject>) {
	const { t } = useMessages(messages);
	const tooltip = useFileTooltip(subject, where);
	const uploaded = landedIn(subject.path, label);
	const warning =
		outcome === "unavailable"
			? t(place === "composer" ? "unavailable" : "notRead")
			: outcome === "failed"
				? t("notRead")
				: undefined;
	return (
		<WithTooltip
			render={
				<Chip.Root
					data-chip-kind="mention"
					data-mention-type={FileMention.name}
					data-mention-unavailable={warning === undefined ? undefined : ""}
					density="compact"
					semantic={warning === undefined ? undefined : "warning"}
					variant="soft"
				/>
			}
			tooltip={warning ?? tooltip}
		>
			<Chip.Icon>
				{uploaded ? <UploadFileIcon /> : label.endsWith("/") ? <FolderIcon /> : <DescriptionIcon />}
			</Chip.Icon>
			{uploaded ? (
				<>
					<Chip.Label className={styles.shown} data-file-chip="place">
						{t("uploadPlace")}
					</Chip.Label>
					<Chip.Separator />
					<Chip.Label className={styles.shown} data-file-chip="name">
						{nameOf(label)}
					</Chip.Label>
					<span className={`${styles.unseen} ${styles.shown}`} data-file-chip="path">
						{t("chipPath", label)}
					</span>
				</>
			) : (
				<Chip.Label className={styles.shown} data-file-chip="name">
					{label}
				</Chip.Label>
			)}
			<span aria-hidden="true" className={styles.unseen} data-file-chip="said">{`@${label}`}</span>
		</WithTooltip>
	);
}

/** What a sent chip of a file shows; an upload's place and name are `FileChip`'s to draw. */
export function useSentFile({
	subject,
	label,
	where,
}: Omit<ChipProps<FileSubject>, "place" | "WithTooltip">): SentChip | undefined {
	const tooltip = useFileTooltip(subject, where);
	if (landedIn(subject.path, label)) return undefined;
	return { icon: label.endsWith("/") ? FolderIcon : DescriptionIcon, label, tooltip };
}

/** Where a file is: its machine, as the person's list names it, and its full path. */
function useFileTooltip(subject: FileSubject, where: MentionWhere): string {
	const machines = useMachines(where.workspace);
	const machine =
		machines.kind === "ready" ? machines.rows.find((row) => row.machine === subject.machine)?.name : undefined;
	return machine === undefined ? `@${subject.path}` : `@${machine}:${subject.path}`;
}

/**
 * Whether `path` (said `label`) is a file landed in an uploads folder (`Files.attach`): a file (no folder's slash at its
 * label's end) right in `<uploads>/<place>`, a session's or, attached on a start screen, its place's, which the session
 * made from there mentions; that folder itself, and what lies deeper in it, is no upload. Taken apart by the path's own
 * rules (a Windows machine's too). Only the uploads folder's last names are compared: the folder above them depends on
 * the machine's system and home, which the subject doesn't carry, and reading them would be a hold of the machine's
 * `Files` per page, refused to a reader without Use there.
 */
function landedIn(path: string, label: string): boolean {
	if (label.endsWith("/")) return false;
	// A subject's path is full (its schema, checked before a chip is drawn): it always comes apart.
	const names = pathParts(path)!.names;
	// The uploads folder's last names (pi-env's `EnvPaths.uploads`): `Pi/uploads` on macOS and Windows, `pi/uploads`
	// elsewhere.
	const at = names.length - 4;
	return at >= 0 && (names[at] === "Pi" || names[at] === "pi") && names[at + 1] === "uploads";
}

/**
 * The last name in path `label` (by either system's separators), a folder's (its label ends in a slash) with its
 * slash: `scripts/build.mjs` → `build.mjs`, `~/notes/` → `notes/`; the root (`/`) as it is.
 */
function nameOf(label: string): string {
	const name = lastName(label);
	if (name === "") return label;
	return label.endsWith("/") ? `${name}/` : name;
}
