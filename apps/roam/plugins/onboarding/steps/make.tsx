// The make step: no control. The session stands alone, "With Pi Roam you can craft anything" over its composer, and the
// tip on the composer's Share (`TourShare`) goes on. A thing the agent opens (`open`: what it made) shows beside the
// session, under the box (`SessionWidget`), as the coding app shows it beside the conversation.

import type { ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { HostedView } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { StepProps } from "../step-props.ts";
import styles from "./session-steps.module.css";

/** The make step's control: none (see the file's head). */
export function MakeStep(_props: StepProps) {
	return null;
}

/** A thing the agent opened in the session, its first view hosted: beside the session, under the box. */
export function SessionWidget({ session, widget }: { readonly session: WorkspaceId; readonly widget: ThingId }) {
	const [piece, setPiece] = useState<readonly string[]>([]);
	return (
		<div className={styles.widget} data-tour-widget={widget}>
			<HostedView onPiece={setPiece} piece={piece} target={{ kind: "thing", workspace: session, thing: widget }} />
		</div>
	);
}
