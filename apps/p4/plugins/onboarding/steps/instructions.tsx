// The instructions step's control (the reference's "projectThing"): Add instructions to the project makes instructions
// in the session's project ("Answer like a pirate."); once they are there, nothing (the embedded session's composer
// then holds "Tell me about yourself.", `promptOf`, so the answer shows them at work).

import { Button } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/p4/v1";
import { InstructionsKind } from "@earendil-works/p4/v1/prompt";
import { ErrorLine, useAction, useMakeIn, useMessages } from "@earendil-works/p4/v1/web";
import { messages } from "../messages.ts";
import type { StepProps } from "../step-props.ts";
import styles from "./session-steps.module.css";

/** The instructions step's control (see the file's head). */
export function InstructionsStep({ facts }: StepProps) {
	const { projectFact, instructions } = facts;
	if (projectFact.kind !== "in" || instructions !== false) return null;
	return <AddInstructions project={projectFact.project} />;
}

/** Add instructions to project `project`. */
function AddInstructions({ project }: { readonly project: WorkspaceId }) {
	const { t } = useMessages(messages);
	const makeIn = useMakeIn();
	const action = useAction();
	const press = () =>
		void action.run((ctx) =>
			makeIn(project, InstructionsKind, { name: t("instructionsName"), input: { text: t("pirate") } }, ctx),
		);
	return (
		<div className={styles.controls}>
			<Button data-tour-add-instructions="" hierarchy="secondary" onClick={press} pending={action.pending}>
				{t("addInstructions")}
			</Button>
			<ErrorLine text={action.error} />
		</div>
	);
}
