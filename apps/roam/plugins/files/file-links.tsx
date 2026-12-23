// `FileLinks`' implementation: the links to a session's files it gives what it holds (`FileLinking`, read through
// `useFileLink`). A path is placed on the session's start machine (`fullPath`: full, or in the session's location's
// folder) and links from its form alone, asking nothing while it draws; a press asks the machine what it names
// (`Files.info`, as the reader: without Use there no `Files` is held and nothing links): a file opens in the File
// pane's pending tab of the session's area, its line asked first (`AskedLines`) so the pane marks it and brings it into
// sight, at the spelling the machine answered. A path naming no file there is searched for below the folder it was
// placed in (`endingIn`, as an answer's path chip is): the one file ending in it opens, several are offered in a
// popover at the link, and none is said there; only a found file is kept, so the next press on a miss asks again. A
// refusal (a path outside the folders a reader without Use may see) or another failure is said there in its words and
// keeps nothing. Nothing links where the session shows without an area.

import { Button, Text } from "@earendil-works/elanor-react";
import { isFullPath, type Reference } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import {
	type Action,
	Popover,
	slotOf,
	useAction,
	useHost,
	useMessages,
	usePopup,
} from "@earendil-works/pi-roam/v1/web";
import { type SessionSide, useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { AskedLines } from "./asked-line.ts";
import type { Files } from "./contract.ts";
import { type FileLinking, FileLinkingContext, type FileLinksProps, FilePane } from "./contract.web.ts";
import styles from "./file-links.module.css";
import { fileKey } from "./file-open.ts";
import { type EndingEntry, endingIn } from "./file-path.ts";
import { namesNothing } from "./file-source.ts";
import { NO_READ, useMachineFiles } from "./machine-files.ts";
import { messages } from "./messages.ts";
import { fullPath } from "./spot.ts";
import { useFilesStart } from "./start.tsx";

/** Links to session `session`'s files for `children` (see the file's head). */
export function FileLinksPart({ session, children }: FileLinksProps) {
	const start = useFilesStart(session);
	const side = useSessionSide();
	const machine = start.kind === "at" ? start.machine : undefined;
	const folder = start.kind === "at" ? start.folder : undefined;
	const hold = useMachineFiles(session, machine, NO_READ);
	const files = hold.kind === "ready" ? hold.held.plain : undefined;
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	// The run of the language now, for a path asked later: one answer per path while what it reads with stays.
	const run = useRef(action.overlap);
	useLayoutEffect(() => {
		run.current = action.overlap;
	});
	const host = useHost();
	const popup = usePopup();
	const [found, setFound] = useState<Found | undefined>(undefined);
	const { onOpenChange } = popup;
	const linking = useMemo(
		() =>
			files === undefined || machine === undefined || side === undefined
				? undefined
				: new Links({
						files,
						machine,
						folder,
						side,
						askLine: (key, line) => slotOf(host, AskedLines, key).set({ line, reveal: true }),
						runOf: () => run.current,
						show: (shown) => {
							setFound(shown);
							onOpenChange(true);
						},
					}),
		[files, machine, folder, side, host, onOpenChange],
	);
	// Always the same tree, links or none: what it holds keeps its state as the links come.
	return (
		<FileLinkingContext value={linking}>
			{children}
			<FoundPopover found={found} linking={linking} popup={popup} />
		</FileLinkingContext>
	);
}

/** What a press on a link to a path naming no file found: several files ending in it, none, or a refusal's words. */
type Found = {
	readonly anchor: Element;
	readonly path: string;
	readonly line: number | undefined;
	readonly answer:
		| { readonly kind: "several"; readonly entries: readonly EndingEntry[]; readonly partial: boolean }
		| { readonly kind: "none"; readonly searched: string | undefined; readonly partial: boolean }
		| { readonly kind: "refused"; readonly text: string };
};

/** The popover at a pressed link: the files to choose from (each opening at the link's line), or why none opens. */
function FoundPopover(props: {
	readonly found: Found | undefined;
	readonly linking: Links | undefined;
	readonly popup: ReturnType<typeof usePopup>;
}) {
	const { found, linking, popup } = props;
	const { t } = useMessages(messages);
	if (found === undefined) return null;
	const { answer } = found;
	return (
		<Popover.Root popup={popup}>
			<Popover.Portal>
				<Popover.Positioner align="start" anchor={found.anchor} side="bottom" sideOffset={4}>
					<Popover.Popup className={styles.found} data-files-link-found={answer.kind}>
						{answer.kind === "several" ? (
							<>
								<Popover.Title className={styles.title}>{t("linkChoose")}</Popover.Title>
								<div className={styles.list}>
									{answer.entries.map((entry) => (
										<Button
											className={styles.choice}
											data-files-link-choice={entry.shown}
											density="compact"
											hierarchy="tertiary"
											key={entry.path}
											onClick={() => {
												popup.onOpenChange(false);
												linking?.openFile(entry.path, found.line);
											}}
										>
											{entry.shown}
										</Button>
									))}
								</div>
								{answer.partial ? <Text className={styles.note}>{t("linkPartial")}</Text> : null}
							</>
						) : answer.kind === "none" ? (
							<Text className={styles.note} data-files-link-none="">
								{answer.searched === undefined
									? t("linkNotThere", found.path)
									: t("linkNotFound", found.path, answer.searched)}
								{answer.partial ? ` ${t("linkPartial")}` : ""}
							</Text>
						) : (
							<Text className={styles.note} data-files-link-refused="" role="alert">
								{answer.text}
							</Text>
						)}
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/** What the links read and open with. */
type Linked = {
	readonly files: Pick<Reference<typeof Files>, "info" | "search">;
	readonly machine: MachineId;
	/** Where relative paths are placed: the session's location's folder (none: only full paths link). */
	readonly folder: string | undefined;
	readonly side: SessionSide;
	/** Asks the File pane to mark `line` of the file keyed `key` (`fileKey`) and bring it into sight. */
	readonly askLine: (key: string, line: number) => void;
	/** The caller's latest run, each ask through it. */
	readonly runOf: () => Action["overlap"];
	/** Shows what a press on a path naming no file found, at the link. */
	readonly show: (found: Found) => void;
};

/** What a press found a path names (as the machine spells it), kept per path: the file. */
type Answer = { readonly kind: "file"; readonly path: string };

/** A `FileLinks`' links: the files presses found per path (see the file's head). */
class Links implements FileLinking {
	readonly #linked: Linked;
	readonly #answers = new Map<string, Answer>();

	constructor(linked: Linked) {
		this.#linked = linked;
	}

	readonly named = (path: string): boolean | undefined => fullPath(path, this.#linked.folder) !== undefined;

	// What links never changes after it is placed: a miss is the press's answer alone.
	readonly follow = (_path: string, _changed: () => void): (() => void) => NOT_FOLLOWED;

	readonly open = (path: string, line: number | undefined, origin?: Element): void => {
		// The link can stay mounted after Back. A late answer belongs only on the entry that asked.
		const entry = window.navigation.currentEntry?.key;
		void this.#check(path).then((answer) => {
			if (answer === undefined || window.navigation.currentEntry?.key !== entry) return;
			if (answer.kind === "file") {
				this.openFile(answer.path, line);
				return;
			}
			if (origin !== undefined) this.#linked.show({ anchor: origin, path, line, answer });
		});
	};

	/** Opens file `path` (full, as the machine spells it) in the File pane's pending tab at `line`. */
	openFile(path: string, line: number | undefined): void {
		const { machine, side, askLine } = this.#linked;
		const spot = { machine, path };
		if (line !== undefined) askLine(fileKey(spot), line);
		side.open(FilePane, spot, PENDING);
	}

	/**
	 * What `path` names: as a press found it before, else asked of the machine now, a miss searched for below where it
	 * was placed; `undefined`: it can't be asked.
	 */
	async #check(path: string): Promise<Answer | Found["answer"] | undefined> {
		const known = this.#answers.get(path);
		if (known !== undefined) return known;
		const { files, folder, runOf } = this.#linked;
		const full = fullPath(path, folder);
		if (full === undefined) return NOT_SEARCHED;
		const result = await runOf()(async (ctx): Promise<Answer | Found["answer"]> => {
			try {
				const entry = await files.info({ path: full }, ctx);
				if (entry.kind !== "directory") return { kind: "file", path: entry.path };
			} catch (error) {
				if (!namesNothing(error)) throw error;
			}
			// A full path names one place: nothing to search for.
			if (isFullPath(path) || folder === undefined) return NOT_SEARCHED;
			const { entries, partial } = await endingIn(files, folder, path, "file", ctx);
			const [only, second] = entries;
			if (only !== undefined && second === undefined) return { kind: "file", path: only.path };
			if (only !== undefined) return { kind: "several", entries, partial };
			return { kind: "none", searched: folder, partial };
		});
		if (result.kind === "failed") return { kind: "refused", text: result.error };
		if (result.value.kind === "file") this.#answers.set(path, result.value);
		return result.value;
	}
}

/** A press's answer where nothing was searched (a full path, one that can't be placed). */
const NOT_SEARCHED: Found["answer"] = { kind: "none", searched: undefined, partial: false };

/** The end of no following. */
const NOT_FOLLOWED = () => {};

/** A file opens as the area's pending tab. */
const PENDING = { pending: true } as const;
