// A file shown by its viewers (`file-showing.ts`: which viewers, the one chosen, its status, Download), in one of two
// looks. In place (`inline`, a tool card's file) a file card (`FileCard`): its name, its size, its viewers' menu (when
// it has several: the chosen one's name opening the others) and Download in the header, the file in the card's media,
// cut to the card's height with Show more, its placeholder while loading, the viewer's text in its place when it fails.
// In the File pane (`pane`) flat, no card around it (its tab names it): the whole file, the viewer shown before a newly
// chosen one kept until that one is ready, and at the pane's foot, staying in sight, its size and the type its name
// says (`FileTypes`), its viewers' menu and Download, one height whatever the file has. A line asked for the file
// (`AskedLines`, a link of `FileLinks`) is marked by its viewers and brought into sight once its viewer shows; a file
// shown otherwise than as text (a page, Markdown rendered) shows its text for it.
import { Button, FileCard, IconButton, Text } from "@earendil-works/elanor-react";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import {
	CheckIcon,
	DescriptionIcon,
	DownloadIcon,
	ExpandMoreIcon,
	Menu,
	useMessages,
	useMessageText,
	useNarrowViewport,
	usePageSlot,
	usePopup,
	useRegistry,
} from "@earendil-works/p4/v1/web";
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AskedLines } from "./asked-line.ts";
import type { FileEntry } from "./contract.ts";
import { FileTypes } from "./contract.ts";
import type { FilePlace, FileViewer } from "./contract.web.ts";
import { FileButton } from "./file-button.tsx";
import { fileKey } from "./file-open.ts";
import { type FileShowing, useFileShowing } from "./file-showing.ts";
import { typeIn } from "./file-type.ts";
import styles from "./files.module.css";
import type { FilesAccess } from "./machine-files.ts";
import { messages } from "./messages.ts";
import { TEXT_VIEWER } from "./text-viewer.tsx";

/** File `entry` (resolved) of `machine`, read through `files`, shown at `place` (see the file's head). */
export function FileView({
	files,
	machine,
	entry,
	place,
}: {
	readonly files: FilesAccess;
	readonly machine: MachineId;
	readonly entry: FileEntry;
	readonly place: FilePlace;
}) {
	const showing = useFileShowing(files, entry);
	return place === "pane" ? (
		<FlatFile entry={entry} machine={machine} showing={showing} />
	) : (
		<CardFile entry={entry} showing={showing} />
	);
}

/** What a look draws: the file's entry and how it shows. */
type LookProps = { readonly entry: FileEntry; readonly showing: FileShowing };

/**
 * The File pane's look (see the file's head). Every viewer chosen so far stays mounted, the one shown drawn: one chosen
 * anew shows once it has, the one before it shown until then, so switching never empties the pane for a moment and a
 * viewer chosen again shows at once.
 */
function FlatFile({ entry, machine, showing }: LookProps & { readonly machine: MachineId }) {
	const { t } = useMessages(messages);
	const { viewer, opened, statusOf, keyOf, onStatusOf } = showing;
	const ready = statusOf(viewer).kind !== "loading";
	const [drawn, setDrawn] = useState(viewer);
	useEffect(() => {
		if (ready) setDrawn(viewer);
	}, [ready, viewer]);
	// The viewer drawn: the one chosen once it is ready, else the one before it (gone with its file: the one chosen).
	const shown = ready || !opened.includes(drawn) ? viewer : drawn;
	const status = statusOf(shown);
	const size = t("size", entry.size);
	const type = useTypeNamed(entry.name);
	const body = useRef<HTMLDivElement>(null);
	const line = useAskedLine(fileKey({ machine, path: entry.path }), showing, shown, status.kind === "shown", body);
	return (
		<div className={styles.sheet} data-files-file={entry.path} data-files-place="pane">
			<div className={styles.sheetBody} data-files-shown={shown.viewer} data-files-status={status.kind} ref={body}>
				{status.kind === "loading" ? <Text className={styles.sheetNote}>{t("loading")}</Text> : null}
				{status.kind === "failed" ? (
					<Text className={styles.sheetNote} role="alert">
						{status.text}
					</Text>
				) : null}
				{/* Mounted while they load and after they failed: each reports both. */}
				{opened.map((each) => (
					<div hidden={each !== shown || status.kind !== "shown"} key={keyOf(each)}>
						<each.component file={showing.file} line={line} onStatus={onStatusOf(each)} place="pane" />
					</div>
				))}
			</div>
			<Refusal showing={showing} />
			<div className={styles.sheetFoot} data-files-foot="">
				<span className={styles.sheetFacts} data-files-facts="">
					{type === undefined ? size : t("sizeAndType", size, type)}
				</span>
				<ViewerMenu showing={showing} />
				<FileButton
					data={{ "data-files-download": "" }}
					disabled={showing.downloading}
					label={t("downloadFile", entry.name)}
					onClick={showing.download}
				>
					<DownloadIcon />
				</FileButton>
			</div>
		</div>
	);
}

/**
 * The line asked for the file keyed `key` (`fileKey`), shown by `showing`: its viewers mark it; while it is still to be
 * brought into sight, a file not shown as text shows its text (its text viewer), and once the viewer `shown` shows
 * (`ready`), the pane's body (`body`) scrolls its mark into sight, once. A viewer that marks no line (a file with no
 * text viewer) ends the ask as it shows.
 */
function useAskedLine(
	key: string,
	showing: FileShowing,
	shown: FileViewer,
	ready: boolean,
	body: RefObject<HTMLDivElement | null>,
): number | undefined {
	const [asked, setAsked] = usePageSlot(AskedLines, key);
	const { viewer, viewers, choose } = showing;
	const text = viewers.some((each) => each.viewer === TEXT_VIEWER.viewer);
	const revealing = asked?.reveal === true;
	useEffect(() => {
		if (revealing && text && viewer.viewer !== TEXT_VIEWER.viewer) choose(TEXT_VIEWER.viewer);
	}, [revealing, text, viewer, choose]);
	useLayoutEffect(() => {
		if (asked === undefined || !asked.reveal || !ready || (text && shown.viewer !== TEXT_VIEWER.viewer)) return;
		// The shown viewer's mark: the others stay mounted, hidden, with marks of their own.
		body.current
			?.querySelector(":scope > :not([hidden]) [data-files-line-mark]")
			?.scrollIntoView({ block: "center" });
		setAsked({ line: asked.line, reveal: false });
	}, [asked, ready, text, shown, body, setAsked]);
	return asked?.line;
}

/** The File pane's look while what its spot names loads: the same frame, its foot's facts not known yet. */
export function LoadingFile({ name }: { readonly name: string }) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.sheet} data-files-place="pane">
			<div className={styles.sheetBody}>
				<Text className={styles.sheetNote}>{t("loading")}</Text>
			</div>
			<div className={styles.sheetFoot} data-files-foot="">
				<span className={styles.sheetFacts} />
				<FileButton data={{ "data-files-download": "" }} disabled label={t("downloadFile", name)} onClick={NOTHING}>
					<DownloadIcon />
				</FileButton>
			</div>
		</div>
	);
}

/** No press: a button not usable yet. */
const NOTHING = () => {};

/** The MIME type file `name`'s extension says, by the types plugins add (`FileTypes`); `undefined` where none does. */
function useTypeNamed(name: string): string | undefined {
	return typeIn(useRegistry(FileTypes), name);
}

/** The look in place (see the file's head). */
function CardFile({ entry, showing }: LookProps) {
	const { t } = useMessages(messages);
	const { viewer } = showing;
	const { component: Viewer } = viewer;
	const status = showing.statusOf(viewer);
	return (
		<div className={styles.file} data-files-file={entry.path} data-files-place="inline">
			<FileCard.Root
				className={styles.card}
				status={status.kind === "shown" ? "loaded" : status.kind === "failed" ? "error" : "loading"}
			>
				<FileCard.Icon>
					<DescriptionIcon />
				</FileCard.Icon>
				<FileCard.Title>{entry.name}</FileCard.Title>
				<FileCard.Description>{t("size", entry.size)}</FileCard.Description>
				<FileCard.Actions>
					<ViewerMenu showing={showing} />
					<IconButton
						aria-label={t("downloadFile", entry.name)}
						data-files-download=""
						disabled={showing.downloading}
						onClick={showing.download}
					>
						<DownloadIcon />
					</IconButton>
				</FileCard.Actions>
				<FileCard.Media
					data-files-shown={viewer.viewer}
					errorLabel={status.kind === "failed" ? status.text : undefined}
					showLessLabel={t("showLess")}
					showMoreLabel={t("showMore")}
				>
					<Viewer
						file={showing.file}
						key={showing.keyOf(viewer)}
						onStatus={showing.onStatusOf(viewer)}
						place="inline"
					/>
				</FileCard.Media>
			</FileCard.Root>
			<Refusal showing={showing} />
		</div>
	);
}

/**
 * The file's viewers as a menu (`usePopup`: Back closes it), its trigger the chosen one's name, the chosen one checked;
 * nothing for a file with one.
 */
function ViewerMenu({ showing }: { readonly showing: FileShowing }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const popup = usePopup();
	const narrow = useNarrowViewport();
	const { viewers, viewer, choose } = showing;
	if (viewers.length < 2) return null;
	return (
		<Menu.Root popup={popup}>
			<Menu.Trigger
				render={
					<Button
						aria-label={t("viewersOf", text(viewer.title))}
						className={styles.viewerTrigger}
						data-files-viewers=""
						data-narrow={narrow ? "" : undefined}
						density="compact"
						hierarchy="tertiary"
					/>
				}
			>
				{text(viewer.title)}
				<ExpandMoreIcon />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup data-files-viewer-menu="">
						<Menu.Group>
							<Menu.GroupLabel>{t("viewers")}</Menu.GroupLabel>
							{viewers.map((each) => (
								<Menu.Item
									aria-checked={each === viewer}
									data-files-viewer={each.viewer}
									icon={each === viewer ? <CheckIcon /> : <span />}
									key={each.viewer}
									onClick={() => choose(each.viewer)}
									role="menuitemradio"
								>
									{text(each.title)}
								</Menu.Item>
							))}
						</Menu.Group>
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

/** Why the last Download was refused, if it was. */
function Refusal({ showing }: { readonly showing: FileShowing }) {
	if (showing.refusal === undefined) return null;
	return (
		<Text className={styles.error} role="alert">
			{showing.refusal}
		</Text>
	);
}
