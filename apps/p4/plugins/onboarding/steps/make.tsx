// The make step ("Craft anything."): the composer holds the ask, a bubble wrap app, for the person to send themselves
// (`promptOf`); until the session has a widget the step shows no card and no Back or Next, only the session. The agent
// brings up the finished bubble wrap, a plugin of its own, as the session's instructions say (`bubble-wrap.ts`).
// Once what it made is there, the card has no control: the widget shows beside the session, under the box
// (`SessionWidget`), as the agent's `open` shows a thing beside the conversation in the coding app.

import type { ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import { HostedView } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import type { StepProps } from "../step-props.ts";
import styles from "./session-steps.module.css";

/** The make step's control: none (see the file's head). */
export function MakeStep(_props: StepProps) {
	return null;
}

/** What the agent made in the session (a widget, a bubble wrap sheet), its first view hosted: beside the session, under the box, from the make step on. */
export function SessionWidget({ session, widget }: { readonly session: WorkspaceId; readonly widget: ThingId }) {
	const [piece, setPiece] = useState<readonly string[]>([]);
	return (
		<div className={styles.widget} data-tour-widget={widget}>
			<HostedView onPiece={setPiece} piece={piece} target={{ kind: "thing", workspace: session, thing: widget }} />
		</div>
	);
}
