// The coding rail's desktop Rename. A double click asks for the same item as the menu, holding its levels only
// while checking and editing. The first click is still a link, so a session can open while its name is being edited.

import { Input } from "@earendil-works/elanor-react";
import { NAME_MAX, thingsMessages } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import {
	type KeyboardEvent,
	type MouseEvent,
	type PointerEvent,
	useId,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { messages } from "./messages.ts";
import styles from "./rail.module.css";
import type { RailDialog } from "./rail-model.ts";

/** The desktop link's events. Only the second plain click on the same link replaces navigation with a rename. */
export function useRenameLink(check: () => void) {
	const mouse = useRef(false);
	const first = useRef(false);
	return {
		onPointerDown(event: PointerEvent<HTMLAnchorElement>) {
			// A touch screen can send mouse clicks too, even a double click. The pointer knows which it was.
			mouse.current = event.pointerType === "mouse";
		},
		onClick(event: MouseEvent<HTMLAnchorElement>) {
			const plain = mouse.current && !event.defaultPrevented && event.button === 0 && !modified(event);
			const second = first.current && plain && event.detail === 2;
			first.current = plain && event.detail === 1;
			if (!second) return;
			// Waiting for dblclick would let the page's document listener open the link twice.
			event.preventDefault();
			event.currentTarget.focus();
			check();
		},
	};
}

/** Leave modified clicks to the browser and key chords to the page. */
function modified(event: MouseEvent | KeyboardEvent): boolean {
	return event.altKey || event.ctrlKey || event.metaKey || event.shiftKey;
}

/** The field in the link's place. The menu's name is the one the edit started with, even after a live rename. */
export function RenameField({
	dialog,
	name,
	onEnd,
}: {
	readonly dialog: Extract<RailDialog, { kind: "rename" }>;
	readonly name: string;
	readonly onEnd: (focus: "row" | "leave") => void;
}) {
	const { t } = useMessages(messages);
	const things = useMessages(thingsMessages);
	const action = useAction();
	const [draft, setDraft] = useState(dialog.name);
	const [refused, setRefused] = useState<string>();
	const errorId = useId();
	const field = useRef<HTMLInputElement>(null);
	useLayoutEffect(() => {
		field.current?.focus();
		field.current?.select();
	}, []);
	// Enter and the following blur can run in the same turn, before pending renders. Only a refusal reopens the edit.
	const ending = useRef(false);
	const save = async (by: "enter" | "blur") => {
		if (ending.current || (by === "blur" && refused !== undefined)) return;
		ending.current = true;
		const next = draft.trim();
		if (next !== "" && next !== dialog.name.trim() && next !== name.trim()) {
			const result = await action.run((ctx) => dialog.rename(next, ctx));
			if (result.kind === "failed") {
				ending.current = false;
				setRefused(result.error);
				return;
			}
		}
		onEnd(by === "enter" && document.activeElement === field.current ? "row" : "leave");
	};
	const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
		const { isComposing, keyCode } = event.nativeEvent;
		// WebKit can end composition before delivering its confirming key (229).
		if (event.defaultPrevented || isComposing || keyCode === 229 || modified(event)) return;
		if (event.key === "Enter") {
			event.preventDefault();
			void save("enter");
		} else if (event.key === "Escape" && !ending.current) {
			event.preventDefault();
			ending.current = true;
			onEnd("row");
		}
	};
	return (
		<div className={styles.rename}>
			<Input
				aria-describedby={refused === undefined ? undefined : errorId}
				aria-invalid={refused !== undefined}
				aria-label={t("rename")}
				autoComplete="off"
				className={styles.renameField}
				data-coding-rename=""
				maxLength={NAME_MAX}
				onBlur={() => void save("blur")}
				onValueChange={(value) => {
					setDraft(value);
					setRefused(undefined);
				}}
				onKeyDown={onKeyDown}
				readOnly={action.pending}
				ref={field}
				value={draft}
			/>
			{refused === undefined ? null : (
				<div id={errorId}>
					<ErrorLine text={things.t("renameFailed", refused)} />
				</div>
			)}
		</div>
	);
}
