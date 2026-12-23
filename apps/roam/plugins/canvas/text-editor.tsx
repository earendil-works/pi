// Writing a text on the board (`board-view.tsx`): a field over the board where the text goes (a new one where the
// person pressed, an existing one in place of the text it edits), in the text's size and colour at the camera's zoom,
// growing with what is written. Escape or a press outside commits; an empty text adds nothing (an existing one emptied
// is erased). It stops at `TEXT_MAX` characters and says so under the field.

import { ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import styles from "./board.module.css";
import type { Camera } from "./camera.ts";
import { fieldCaret } from "./caret.ts";
import { type ItemStyle, TEXT_MAX } from "./contract.ts";
import type { BoardPoint } from "./geometry.ts";
import { messages } from "./messages.ts";

/** What is being written: where (its top left on the board), at what size, and the words so far. */
export type Editing = {
	readonly at: BoardPoint;
	readonly size: number;
	readonly text: string;
	/** The width it wraps at, in board units (an existing text's); none: as wide as its words. */
	readonly width: number | undefined;
};

/** A text's words written, with the box they take on the board. */
export type Written = { readonly text: string; readonly w: number; readonly h: number };

/** The field writing `editing` over the board, at `camera`; `onDone` with what was written once it commits. */
export function TextEditor(props: {
	readonly editing: Editing;
	readonly camera: Camera;
	readonly color: ItemStyle["color"];
	readonly onDone: (written: Written) => void;
	/** The caret moved (typing, a click, the arrows): its place on the page, for the others to see. */
	readonly onCaret?: (at: { readonly x: number; readonly y: number }) => void;
	/** The words as they stand while typed, with the box they take: for the others to see them written. */
	readonly onTyped?: (written: Written) => void;
}) {
	const { t } = useMessages(messages);
	const { editing, camera } = props;
	const [text, setText] = useState(editing.text);
	const field = useRef<HTMLTextAreaElement>(null);
	// Committed once: a blur after Escape commits nothing more.
	const done = useRef(false);
	useEffect(() => {
		field.current?.focus();
	}, []);
	const commit = () => {
		if (done.current) return;
		done.current = true;
		const element = field.current;
		const w = element === null ? 0 : element.scrollWidth / camera.zoom;
		const h = element === null ? 0 : element.scrollHeight / camera.zoom;
		props.onDone({ text: text.trim() === "" ? "" : text, w: editing.width ?? Math.max(w, editing.size), h });
	};
	const left = (editing.at[0] - camera.x) * camera.zoom;
	const top = (editing.at[1] - camera.y) * camera.zoom;
	return (
		<div className={styles.editor} style={{ left, top }}>
			<textarea
				aria-label={t("toolText")}
				className={styles.field}
				data-canvas-text-editor=""
				maxLength={TEXT_MAX}
				onBlur={commit}
				onChange={(event) => {
					const field = event.target;
					setText(field.value);
					props.onCaret?.(fieldCaret(field));
					props.onTyped?.({
						text: field.value,
						w: editing.width ?? Math.max(field.scrollWidth / camera.zoom, editing.size),
						h: field.scrollHeight / camera.zoom,
					});
				}}
				onSelect={(event) => props.onCaret?.(fieldCaret(event.currentTarget))}
				onKeyDown={(event) => {
					const { isComposing, keyCode } = event.nativeEvent;
					if (event.key !== "Escape" || isComposing || keyCode === 229) return;
					event.preventDefault();
					commit();
				}}
				ref={field}
				rows={1}
				style={{
					color: `var(--canvas-${props.color})`,
					fontSize: editing.size * camera.zoom,
					...(editing.width === undefined ? {} : { inlineSize: editing.width * camera.zoom }),
				}}
				value={text}
			/>
			{text.length >= TEXT_MAX ? <ErrorLine text={t("textTooLong", TEXT_MAX)} /> : null}
		</div>
	);
}
