// The share step's control ("Use with anyone."), the tour's next once the bubble wrap is there: how to invite someone
// to only the app the agent made, and Invite at its bottom right, Not now (on to the next step) beside it. Invite opens the session's
// invite sheet (`Invite`) with that app picked under To, so the link lets them see and pop it alone; This place there
// takes them into the whole session. Optional: the step is Done once anyone else has a role in the session.

import { Button } from "@earendil-works/elanor-react";
import { Invite, useMessages } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { Bolded } from "../bolded.tsx";
import { messages } from "../messages.ts";
import type { StepProps } from "../step-props.ts";
import styles from "./session-steps.module.css";

/** The share step's control (see the file's head). */
export function ShareStep({ facts, moves }: StepProps) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	const { sessionFact, widgetThing } = facts;
	if (sessionFact.kind !== "live") return null;
	return (
		<div className={styles.invite}>
			<p className={styles.how}>
				<Bolded text={t("shareHow")} />
			</p>
			<div className={styles.presses}>
				<Button data-tour-not-now="" hierarchy="tertiary" onClick={moves.next}>
					{t("notNow")}
				</Button>
				<Button data-tour-share={sessionFact.session} hierarchy="primary" onClick={() => setOpen(true)}>
					{t("shareSession")}
				</Button>
			</div>
			{open ? <Invite onClose={() => setOpen(false)} thing={widgetThing} workspace={sessionFact.session} /> : null}
		</div>
	);
}
