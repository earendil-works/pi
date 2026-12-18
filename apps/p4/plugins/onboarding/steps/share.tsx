// The share step's control: the place's Share (`ManageDialog`), where the person invites someone. The coding track
// shares the session's project ("Share the project"); the craft track, which makes no project, the session itself
// ("Share the session", optional: its Next never waits). The step is Done once anyone else has a role there.

import { Button } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/p4/v1";
import { ManageDialog, useMessages } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { messages } from "../messages.ts";
import type { TextKey } from "../step-copy.ts";
import type { StepProps } from "../step-props.ts";
import type { Track } from "../steps.ts";
import type { TourFacts } from "../tour-facts.ts";
import styles from "./session-steps.module.css";

/** The share step's control (see the file's head). */
export function ShareStep({ track, facts }: StepProps) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	const place = sharedPlace(track, facts);
	if (place === undefined) return null;
	return (
		<div className={styles.controls}>
			<Button data-tour-share={place.workspace} hierarchy="secondary" onClick={() => setOpen(true)}>
				{t(place.words)}
			</Button>
			{open ? <ManageDialog onClose={() => setOpen(false)} workspace={place.workspace} /> : null}
		</div>
	);
}

/** The place `track` shares and its press's words: the project (coding) or the session (craft); none before it is there. */
function sharedPlace(
	track: Track,
	{ projectFact, sessionFact }: TourFacts,
): { readonly workspace: WorkspaceId; readonly words: TextKey } | undefined {
	switch (track) {
		case "coding":
			return projectFact.kind === "in" ? { workspace: projectFact.project, words: "shareProject" } : undefined;
		case "craft":
			return sessionFact.kind === "live" ? { workspace: sessionFact.session, words: "shareSession" } : undefined;
	}
}
