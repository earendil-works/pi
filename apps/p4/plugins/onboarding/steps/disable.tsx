// The disable step's control (the reference's "hide"): Disable the coding tools here disables Global's coding tools in
// the session alone (the session's Hide of them, as its Settings' switch does); once they are, nothing (the embedded
// session's composer then holds the question again, `promptOf`).

import { Button } from "@earendil-works/elanor-react";
import { idOf, type ThingListRow, type WorkspaceId } from "@earendil-works/p4/v1";
import { CodingToolsKind } from "@earendil-works/p4/v1/tools";
import { ErrorLine, useAction, useMessages, useThings, useWorkspace } from "@earendil-works/p4/v1/web";
import { messages } from "../messages.ts";
import type { StepProps } from "../step-props.ts";
import styles from "./session-steps.module.css";

/** The disable step's control (see the file's head). */
export function DisableStep({ facts }: StepProps) {
	const { sessionFact, toolsDisabled } = facts;
	if (sessionFact.kind !== "live" || toolsDisabled !== false) return null;
	return <DisableTools session={sessionFact.session} />;
}

/** The coding tools coming down to the session. */
const CODING_TOOLS = { kind: CodingToolsKind, from: "above" } as const;

/** What the press reads of the session: nothing (its Hide tick's `hideThing` is a call). */
const NO_READ = [] as const;

/** Disable the coding tools here, in session `session`. */
function DisableTools({ session }: { readonly session: WorkspaceId }) {
	const { t } = useMessages(messages);
	const held = useWorkspace(session, NO_READ);
	const listed = useThings(session, CODING_TOOLS);
	const action = useAction(held.kind === "ready" ? held.held : undefined);
	if (listed.kind === "failed") return <ErrorLine text={listed.error} />;
	switch (held.kind) {
		case "loading":
		case "unavailable":
			return null;
		case "failed":
			return <ErrorLine text={held.error} />;
		case "ready": {
			const hide = held.held.can.hide;
			const tools = listed.kind === "ready" ? listed.rows.find(isShownTools) : undefined;
			if (hide === undefined || tools === undefined) return null;
			return (
				<div className={styles.controls}>
					<Button
						data-tour-disable=""
						hierarchy="secondary"
						onClick={() => void action.run((ctx) => hide.hideThing({ thing: tools.thing, shown: false }, ctx))}
						pending={action.pending}
					>
						{t("disableTools")}
					</Button>
					<ErrorLine text={action.error} />
				</div>
			);
		}
	}
}

/** Whether `row` is coding tools from above still shown in the session. */
function isShownTools(row: ThingListRow): boolean {
	return !row.hidden && idOf(CodingToolsKind, row) !== undefined;
}
