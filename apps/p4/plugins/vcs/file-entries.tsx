// A range's changed files and new folders as sections (`FileEntries`), in path order: a file's section with its diff
// (`FileSection`), a new folder's (`FolderSection`) with its count alone until opened, then its own files and folders
// read on demand (`files` with `folder`) and drawn the same way inside it, each path shown from that folder. A file's diff shows unless the reader closed
// it, or the range changed more files than are worth reading in a row (`MANY_FILES`), or the file changed more lines
// than are worth reading unasked (`MANY_LINES`): those wait for a click.

import { IconButton, Text } from "@earendil-works/elanor-react";
import { appendedPath } from "@earendil-works/p4/v1";
import { ChevronRightIcon, ErrorLine, ExpandMoreIcon, useMessages } from "@earendil-works/p4/v1/web";
import { FilesPane } from "@earendil-works/p4/v1/web/files";
import { useSessionSide } from "@earendil-works/p4/v1/web/transcript";
import { memo, useMemo } from "react";
import type { Thread } from "./anchors.ts";
import type { Review } from "./comments.tsx";
import type { ChangedFile, ChangedFiles, NewFolder } from "./contract.ts";
import type { Layout } from "./diff-lines.tsx";
import { FileSection, FolderPathText, type SectionPlace, StatusLetter, sectionId, shownPath } from "./file-section.tsx";
import { useLoad } from "./load.ts";
import { messages } from "./messages.ts";
import styles from "./vcs.module.css";

/** What every section of a pane shares: where it reads, the layout, and the reader's Viewed and opened choices. */
export type EntriesShared = {
	readonly place: SectionPlace;
	readonly review: Review;
	readonly layout: Layout;
	readonly byFile: ReadonlyMap<string, readonly Thread[]>;
	readonly viewed: ReadonlySet<string>;
	readonly onViewed: (path: string, viewed: boolean) => void;
	/** The reader's open or closed sections by path, a file's or a folder's; the rest follow the defaults. */
	readonly opened: ReadonlyMap<string, boolean>;
	readonly onOpen: (path: string, open: boolean) => void;
};

/** One entry of a range's list: a changed file, or a new folder standing for its files. */
export type Entry =
	| { readonly kind: "file"; readonly file: ChangedFile }
	| { readonly kind: "folder"; readonly folder: NewFolder };

/** `changed`'s files and folders as entries, in path order. */
export function entriesOf(changed: ChangedFiles): Entry[] {
	const entries: Entry[] = [
		...changed.files.map((file): Entry => ({ kind: "file", file })),
		...changed.folders.map((folder): Entry => ({ kind: "folder", folder })),
	];
	return entries.sort((a, b) => {
		const left = pathOf(a);
		const right = pathOf(b);
		return left < right ? -1 : left > right ? 1 : 0;
	});
}

/** An entry's path. */
export function pathOf(entry: Entry): string {
	return entry.kind === "file" ? entry.file.path : entry.folder.path;
}

/** More entries than this in one list: their diffs wait for a click. */
const MANY_FILES = 100;

/** More changed lines than this in a file: its diff waits for a click. */
const MANY_LINES = 2000;

/** Whether `file`'s section in a list of `count` entries shows its diff unless the reader chose otherwise. */
function opensByDefault(file: ChangedFile, count: number): boolean {
	return count <= MANY_FILES && file.additions + file.deletions <= MANY_LINES;
}

/** Entries `entries` as sections (see the file's head), inside new folder `within` (`undefined`: none). */
export function FileEntries({
	entries,
	within,
	shared,
}: {
	readonly entries: readonly Entry[];
	readonly within: string | undefined;
	readonly shared: EntriesShared;
}) {
	const { t } = useMessages(messages);
	const { place, review, layout, byFile, viewed, onViewed, opened, onOpen } = shared;
	return (
		<>
			{entries.length > MANY_FILES ? <Text className={styles.note}>{t("manyFiles")}</Text> : null}
			{entries.map((entry) =>
				entry.kind === "folder" ? (
					<FolderSection folder={entry.folder} key={entry.folder.path} shared={shared} within={within} />
				) : (
					<FileSection
						file={entry.file}
						key={entry.file.path}
						layout={layout}
						onOpen={onOpen}
						onViewed={onViewed}
						opened={opened.get(entry.file.path) ?? opensByDefault(entry.file, entries.length)}
						place={place}
						review={review}
						threads={byFile.get(entry.file.path) ?? NO_THREADS}
						viewed={viewed.has(entry.file.path)}
						within={within}
					/>
				),
			)}
		</>
	);
}

const NO_THREADS: readonly Thread[] = [];

/** A new folder: its head (its path, its count of files), and once opened its own entries. */
const FolderSection = memo(function FolderSection({
	folder,
	within,
	shared,
}: {
	readonly folder: NewFolder;
	readonly within: string | undefined;
	readonly shared: EntriesShared;
}) {
	const { t } = useMessages(messages);
	const side = useSessionSide();
	const { place, opened, onOpen } = shared;
	const { path } = folder;
	const open = opened.get(path) ?? false;
	const { at, range, generation } = place;
	const changed = useLoad(open ? `${generation}\n${range.from}\n${range.to}\n${path}` : undefined, (ctx) =>
		shared.review.files({ at, range, folder: path }, ctx),
	);
	const openFolder = () =>
		// The root is placed, so it has a system to join by.
		side?.open(FilesPane, { machine: place.machine, path: appendedPath(place.root, path)! });
	return (
		<section className={styles.file} data-vcs-folder={path} id={sectionId(path)}>
			<header className={styles.fileHead}>
				<IconButton
					aria-expanded={open}
					aria-label={open ? t("collapse") : t("expand")}
					className={styles.chevron}
					hierarchy="tertiary"
					onClick={() => onOpen(path, !open)}
				>
					{open ? <ExpandMoreIcon /> : <ChevronRightIcon />}
				</IconButton>
				<StatusLetter status="added" />
				<button className={styles.filePath} onClick={openFolder} title={t("openFolder")} type="button">
					<FolderPathText path={shownPath(path, within)} />
				</button>
				<Text className={styles.folderCount}>{t("newFolder", folder.files)}</Text>
			</header>
			{open ? <FolderBody changed={changed} folder={path} shared={shared} /> : null}
		</section>
	);
});

/** An opened folder's entries, once they came. */
function FolderBody({
	changed,
	folder,
	shared,
}: {
	readonly changed: ReturnType<typeof useLoad<ChangedFiles>>;
	readonly folder: string;
	readonly shared: EntriesShared;
}) {
	const { t } = useMessages(messages);
	const value = changed.kind === "ready" ? changed.value : undefined;
	const entries = useMemo(() => (value === undefined ? [] : entriesOf(value)), [value]);
	switch (changed.kind) {
		case "loading":
			return <Text className={styles.note}>{t("loading")}</Text>;
		case "failed":
			return <ErrorLine text={changed.error} />;
		case "ready":
			return (
				<div className={styles.folderBody} data-stale={changed.stale || undefined}>
					<FileEntries entries={entries} shared={shared} within={folder} />
					{changed.value.cut ? <Text className={styles.note}>{t("filesCut")}</Text> : null}
				</div>
			);
	}
}
