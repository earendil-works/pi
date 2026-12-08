// The divider between a session's conversation and its side pane on a desktop (target §20, "The session frame"):
// dragged with the pointer or stepped with the arrow keys (Left widens the pane, Right narrows it), a separator whose
// value is the pane's share of the frame's body in percent. A drag follows one pointer (a second contact is ignored);
// while it moves, it sets the pane's flex basis on the element itself, so nothing renders per move; its end (let go,
// cancelled, or the capture lost) keeps and stores the width once (`side-width.ts`). Design tokens over a plain
// element: Elanor has no divider.

import { useMessages } from "@earendil-works/p4/v1/web";
import { type KeyboardEvent, type PointerEvent, type RefObject, useRef } from "react";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";
import { clampSideWidth, SIDE_MAX, SIDE_MIN, SIDE_STEP } from "./side-width.ts";

/** What ends a drag. */
const ENDS = ["pointerup", "pointercancel", "lostpointercapture"] as const;

/** The divider of `pane` in `body`, at `width`; `onWidth` keeps a width the person ended on. */
export function SideDivider({
	body,
	pane,
	width,
	onWidth,
}: {
	readonly body: RefObject<HTMLElement | null>;
	readonly pane: RefObject<HTMLElement | null>;
	readonly width: number;
	readonly onWidth: (width: number) => void;
}) {
	const { t } = useMessages(messages);
	// The one pointer a drag follows (a second touch is ignored), so the drag ends and stores once.
	const dragging = useRef<number | undefined>(undefined);
	const start = (event: PointerEvent<HTMLDivElement>) => {
		if (event.button !== 0 || dragging.current !== undefined) return;
		event.preventDefault();
		const divider = event.currentTarget;
		const pointer = event.pointerId;
		dragging.current = pointer;
		divider.setPointerCapture(pointer);
		// Read once: the body doesn't move while the pane's width does.
		const box = body.current!.getBoundingClientRect();
		let dragged = width;
		const move = (moved: globalThis.PointerEvent) => {
			if (moved.pointerId !== pointer) return;
			dragged = clampSideWidth((box.right - moved.clientX) / box.width);
			pane.current!.style.flexBasis = `${dragged * 100}%`;
		};
		// Let go, cancelled, or the capture lost (the element gone, the browser's own gesture): the drag ends once.
		const end = (ended: globalThis.PointerEvent) => {
			if (ended.pointerId !== pointer) return;
			dragging.current = undefined;
			for (const type of ENDS) divider.removeEventListener(type, end);
			divider.removeEventListener("pointermove", move);
			onWidth(dragged);
		};
		divider.addEventListener("pointermove", move);
		for (const type of ENDS) divider.addEventListener(type, end);
	};
	const step = (event: KeyboardEvent<HTMLDivElement>) => {
		const by = event.key === "ArrowLeft" ? SIDE_STEP : event.key === "ArrowRight" ? -SIDE_STEP : 0;
		if (by === 0) return;
		event.preventDefault();
		onWidth(width + by);
	};
	return (
		// biome-ignore lint/a11y/useSemanticElements: a focusable separator that resizes; `<hr>` takes no focus or keys.
		<div
			aria-label={t("resizeSide")}
			aria-orientation="vertical"
			aria-valuemax={SIDE_MAX * 100}
			aria-valuemin={SIDE_MIN * 100}
			aria-valuenow={Math.round(width * 100)}
			className={styles.sideDivider}
			data-coding-side-divider=""
			onKeyDown={step}
			onPointerDown={start}
			role="separator"
			tabIndex={0}
		/>
	);
}
