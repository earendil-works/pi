// A file mention's chip (Max's Composer spec, "File chip"): its place, quieter, then the file's name, a folder's with
// its slash ("devbox › build.mjs"); its tooltip where it is, `@devbox:scripts/build.mjs`. The place is the machine as
// the person's machines list names it, or "Upload" for a file right in a place's uploads folder; a machine the list
// doesn't name (not the person's to use, the list not ready) leaves the place out. A screen reader reads the place and
// the name as they show, then the path as the label says it; a copy gives the said text, `@<label>`, as every mention
// chip's, never the place, the name and the path.

import { Chip } from "@earendil-works/elanor-react";
import { lastName, pathParts } from "@earendil-works/p4/v1";
import { ComputerIcon, UploadFileIcon, useMessages } from "@earendil-works/p4/v1/web";
import { useMachines } from "@earendil-works/p4/v1/web/environments";
import type { ChipProps } from "@earendil-works/p4/v1/web/mentions";
import styles from "./file-chip.module.css";
import { FileMention, type FileSubject } from "./file-mention.ts";
import { messages } from "./messages.ts";

/** The place an uploaded file's tooltip names, as the spec writes it. */
const UPLOADS_PLACE = "uploads";

/** The `file` mention type's chip (see the file's head). */
export function FileChip({ subject, label, where, place, outcome, WithTooltip }: ChipProps<FileSubject>) {
	const { t } = useMessages(messages);
	const machines = useMachines(where.workspace);
	const uploaded = landedIn(subject.path, label);
	const machine =
		uploaded || machines.kind !== "ready"
			? undefined
			: machines.rows.find((row) => row.machine === subject.machine)?.name;
	const shown = uploaded ? t("uploadPlace") : machine;
	const at = uploaded ? UPLOADS_PLACE : machine;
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
			tooltip={warning ?? (at === undefined ? `@${label}` : `@${at}:${label}`)}
		>
			<Chip.Icon>{uploaded ? <UploadFileIcon /> : <ComputerIcon />}</Chip.Icon>
			{shown === undefined ? null : (
				<>
					<Chip.Label className={styles.shown} data-file-chip="place">
						{shown}
					</Chip.Label>
					<Chip.Separator />
				</>
			)}
			<Chip.Label className={styles.shown} data-file-chip="name">
				{nameOf(label)}
			</Chip.Label>
			<span className={`${styles.unseen} ${styles.shown}`} data-file-chip="path">
				{t("chipPath", label)}
			</span>
			<span aria-hidden="true" className={styles.unseen} data-file-chip="said">{`@${label}`}</span>
		</WithTooltip>
	);
}

/**
 * The last two names of a machine's uploads folder (pi-env's `EnvPaths.uploads`): `Pi/Uploads` on macOS and Windows,
 * `pi/uploads` elsewhere.
 */
const UPLOADS: readonly (readonly [string, string])[] = [
	["Pi", "Uploads"],
	["pi", "uploads"],
];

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
	const at = names.length - 4;
	return at >= 0 && UPLOADS.some(([family, uploads]) => names[at] === family && names[at + 1] === uploads);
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
