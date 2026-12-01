// A conversation's view: the transcript and the composer below it, in the chat's column. It knows its own width:
// narrow (as a phone's, also a small view beside others), it lays out as on a phone (media.ts, `NarrowView`). And
// the whole view takes files dropped on it, for the composer's draft (`useFileDrop`).

import { UploadFileIcon } from "@earendil-works/p3/v1/web";
import {
	type CSSProperties,
	createContext,
	type ReactNode,
	use,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import styles from "./chat.module.css";
import { NarrowView, useNarrowView } from "./media.ts";

/** Takes dropped files, and the names of dropped folders (which are not attached: said). */
type TakeFiles = (files: File[], folders: string[]) => void;

/** Where the composer of the view says it takes dropped files (`useFileDrop`); `undefined` outside a view. */
const FileDrop = createContext<((take: TakeFiles | undefined) => void) | undefined>(undefined);

/**
 * Makes the conversation's view around take files dropped anywhere on it, for `take` (the composer's draft);
 * `undefined` while nothing takes them (a conversation that is only read).
 */
export function useFileDrop(take: TakeFiles | undefined): void {
	const register = use(FileDrop);
	const latest = useRef(take);
	latest.current = take;
	const takes = take !== undefined;
	useEffect(() => {
		if (!register || !takes) return;
		register((files, folders) => latest.current?.(files, folders));
		return () => register(undefined);
	}, [register, takes]);
}

/**
 * The `.chat` element, with `data-narrow` while it is narrow, and `NarrowView` for what is in it. While files are
 * dragged over it and its composer takes them, the whole view is the drop zone: a scrim over it with a dashed outline
 * and "Drop files to attach". Text dragged within it, or a tab, is left alone.
 */
export function ChatView({ children }: { children: ReactNode }) {
	const element = useRef<HTMLDivElement>(null);
	const narrow = useNarrowView(element);
	const taker = useRef<TakeFiles | undefined>(undefined);
	const register = useCallback((take: TakeFiles | undefined) => {
		taker.current = take;
	}, []);
	// Whether files are over the view, and where the zone is drawn: the view's box from when they came over it, kept
	// after they leave so the zone fades out where it was.
	const [shown, setShown] = useState(false);
	const [zone, setZone] = useState<CSSProperties>();
	// Entering and leaving the view's children fire too: the files are over the view while more came in than left.
	const depth = useRef(0);
	useEffect(() => {
		const view = element.current;
		if (!view) return;
		const over = (event: DragEvent): boolean =>
			taker.current !== undefined && (event.dataTransfer?.types.includes("Files") ?? false);
		const end = (): void => {
			depth.current = 0;
			setShown(false);
		};
		const enter = (event: DragEvent): void => {
			if (!over(event)) return;
			depth.current += 1;
			const box = view.getBoundingClientRect();
			setZone({ top: box.top, left: box.left, width: box.width, height: box.height });
			setShown(true);
		};
		const move = (event: DragEvent): void => {
			if (!over(event) || !event.dataTransfer) return;
			event.preventDefault();
			event.dataTransfer.dropEffect = "copy";
		};
		const leave = (event: DragEvent): void => {
			if (!over(event)) return;
			depth.current -= 1;
			if (depth.current <= 0) end();
		};
		const drop = (event: DragEvent): void => {
			const dropped = over(event) && !event.defaultPrevented ? event.dataTransfer : null;
			end();
			if (!dropped?.files.length) return;
			event.preventDefault();
			// A folder comes as a file too (empty, of no type); its entry says what it is.
			const folders = new Set(
				[...dropped.items]
					.map((item) => item.webkitGetAsEntry?.())
					.filter((entry) => entry?.isDirectory)
					.map((entry) => entry?.name),
			);
			const files = [...dropped.files];
			taker.current?.(
				files.filter((file) => !folders.has(file.name)),
				files.filter((file) => folders.has(file.name)).map((file) => file.name),
			);
		};
		view.addEventListener("dragenter", enter);
		view.addEventListener("dragover", move);
		view.addEventListener("dragleave", leave);
		view.addEventListener("drop", drop);
		// A drag that ends elsewhere, or is given up, leaves no zone behind.
		window.addEventListener("dragend", end);
		window.addEventListener("drop", end);
		return () => {
			view.removeEventListener("dragenter", enter);
			view.removeEventListener("dragover", move);
			view.removeEventListener("dragleave", leave);
			view.removeEventListener("drop", drop);
			window.removeEventListener("dragend", end);
			window.removeEventListener("drop", end);
		};
	}, []);
	return (
		<div ref={element} className={styles.chat} data-narrow={narrow ? "" : undefined}>
			<FileDrop value={register}>
				<NarrowView value={narrow}>{children}</NarrowView>
			</FileDrop>
			<div className={styles.dropZone} style={zone} data-shown={shown ? "" : undefined} aria-hidden="true">
				<div className={styles.dropTarget}>
					<UploadFileIcon className={styles.dropIcon} />
					<span className={styles.dropText}>Drop files to attach</span>
				</div>
			</div>
		</div>
	);
}
