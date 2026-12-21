// The session step's control: the track's session is made on arrival (the shell's `openSession`, the server's `open`),
// as the reference's; while it is under way the step says so, the session's frame drawing in the map once it is live.
// A session gone (archived, removed) or a make refused offers Make a new one; nothing is made again without that press.

import { Button } from "@earendil-works/elanor-react";
import { ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef } from "react";
import { messages } from "../messages.ts";
import type { StepProps } from "../step-props.ts";
import styles from "./session-steps.module.css";

/** The session step's control (see the file's head). */
export function SessionStep({ state, facts, opening, moves }: StepProps) {
	const { t } = useMessages(messages);
	const { sessionFact } = facts;
	// Made on arrival: none made yet, none being made, its facts read.
	const arrives =
		sessionFact.kind === "none" && opening.kind === "idle" && state.kind !== "not-yet" && state.kind !== "loading";
	// Asked once per showing: React's development check runs an effect twice, and the shell's one call at a time would
	// answer the second busy.
	const asked = useRef(false);
	useEffect(() => {
		if (!arrives || asked.current) return;
		asked.current = true;
		moves.openSession();
	}, [arrives, moves]);
	const failed = opening.kind === "failed" ? opening.error : undefined;
	if (sessionFact.kind === "live" || sessionFact.kind === "loading" || state.kind === "not-yet") return null;
	if (sessionFact.kind === "none" && failed === undefined)
		return (
			<output className={styles.status} data-tour-making="">
				{t("making")}
			</output>
		);
	return (
		<div className={styles.controls}>
			<Button
				data-tour-make-anew=""
				hierarchy="secondary"
				onClick={moves.openSession}
				pending={opening.kind === "pending"}
			>
				{t("makeAnew")}
			</Button>
			<ErrorLine text={failed} />
		</div>
	);
}
