// Editing a text item's words together (`board-view.tsx`): the item's shared text (`BoardTextView`, keyed by the
// item's id) in the base's editor over the item, everyone's typing merged live and their cursors shown, a reader's
// read only; the caret goes to the others as the person's cursor (`caret.ts`). Escape or a press on the board closes it; what was typed is already the text's (and its row's).

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { TextEditor, useCollabText, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useMemo, useRef } from "react";
import styles from "./board.module.css";
import type { Camera } from "./camera.ts";
import { selectionCaret } from "./caret.ts";
import { type BoardId, BoardText, BoardTextView, type Item } from "./contract.ts";
import { messages } from "./messages.ts";

/** What the view's hold reads: nothing (the text follows its own log). */
const NOTHING = [] as const;

/** Text item `item`'s words in the shared editor over it, at `camera`; `onClose` as it closes. */
export function SharedTextEditor(props: {
	readonly workspace: WorkspaceId;
	readonly board: BoardId;
	readonly item: Item;
	readonly camera: Camera;
	readonly writable: boolean;
	readonly onClose: () => void;
	/** The caret moved in the editor: its place on the page, for the others to see. */
	readonly onCaret: (at: { readonly x: number; readonly y: number }) => void;
	/** The words as the editor shows them now, as they change: for the others to see them written. */
	readonly onTyped: (text: string) => void;
}) {
	const { t } = useMessages(messages);
	const { workspace, board, item, camera, writable, onClose, onCaret, onTyped } = props;
	const params = useMemo(() => ({ workspace, board, item: item.id }), [workspace, board, item.id]);
	const hold = useHeld(BoardTextView, params, NOTHING);
	const plain = hold.kind === "ready" ? hold.held.plain : undefined;
	const text = useCollabText(BoardText, plain, writable ? plain : undefined);
	const box = useRef<HTMLDivElement>(null);
	// Escape closes it, wherever the focus is in it.
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;
			event.preventDefault();
			onClose();
		};
		const element = box.current;
		element?.addEventListener("keydown", onKey);
		return () => element?.removeEventListener("keydown", onKey);
	}, [onClose]);
	// The caret wherever it moves in the editor (the selection is the document's: one listener for it).
	useEffect(() => {
		const moved = () => {
			const element = box.current;
			const at = element === null ? undefined : selectionCaret(element);
			if (at !== undefined) onCaret(at);
		};
		document.addEventListener("selectionchange", moved);
		return () => document.removeEventListener("selectionchange", moved);
	}, [onCaret]);
	// The words as they change on screen (anyone's typing merged in), read from the editor's lines.
	useEffect(() => {
		const element = box.current;
		if (element === null) return;
		const changed = () => {
			const lines = [...element.querySelectorAll(".cm-line")].map((line) => line.textContent ?? "");
			if (lines.length > 0) onTyped(lines.join("\n"));
		};
		const watch = new MutationObserver(changed);
		watch.observe(element, { subtree: true, childList: true, characterData: true });
		return () => watch.disconnect();
	}, [onTyped]);
	if (item.body.kind !== "text") return null;
	const size = item.body.size * camera.zoom;
	return (
		<div
			className={styles.shared}
			data-canvas-shared-text={item.id}
			ref={box}
			style={{
				left: (item.x - camera.x) * camera.zoom,
				top: (item.y - camera.y) * camera.zoom,
				minInlineSize: Math.max(item.w * camera.zoom, 4 * size),
				color: `var(--canvas-${item.style.color})`,
				fontSize: size,
			}}
		>
			{text.kind === "open" ? <TextEditor label={t("toolText")} language="plain" text={text} /> : null}
		</div>
	);
}
