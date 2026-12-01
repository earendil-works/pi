// The conversation's composer in p2 Elanor's dock: p3's composer (the transcript plugin's `Composer`, on Elanor's
// Composer) with p2 Elanor's pickers and figures in its footer (actions.tsx). The dock measures what of it is below
// the field (`data-composer-field`, the composer's contract), so the transcript's content keeps clear of it and the
// iOS app can lift it with the keyboard (chat.module.css, `--dock-under`); it says whether the field hangs out of the
// column (chat.module.css, `--transcript-composer-hang`).

import { useComponent } from "@earendil-works/p3/v1/web";
import { useLayoutEffect, useRef } from "react";
// Other plugins' web contracts by path, never through `/v1/web` (see the transcript plugin's `session-view.tsx`).
import { Composer, type ComposerProps } from "../transcript/contract.web.tsx";
import styles from "./chat/chat.module.css";

/** The composer (see `ComposerProps`), in the dock; `footer`'s children are the items of the row below the field. */
export function RoamComposer(props: ComposerProps) {
	const Placed = useComponent(Composer);
	const dock = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		const element = dock.current;
		if (!element) return;
		// The field comes once the composer knows who the person is: the dock's resize measures it then.
		const measure = (): void => {
			const field = element.querySelector("[data-composer-field]");
			if (!field || document.documentElement.hasAttribute("data-keyboard")) return;
			const under = element.getBoundingClientRect().bottom - field.getBoundingClientRect().bottom;
			(element.parentElement ?? element).style.setProperty("--dock-under", `${Math.max(0, Math.round(under))}px`);
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		return () => observer.disconnect();
	}, []);
	return (
		<div ref={dock} className={styles.dock} data-keyboard-lift="">
			{Placed === undefined ? null : <Placed {...props} />}
		</div>
	);
}
