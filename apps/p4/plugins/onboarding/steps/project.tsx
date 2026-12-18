// The project step's control (the coding track; the craft track shows it Handled): Make a project makes a project in
// Global at the folder the session works in, on its machine, then moves the session into it, as the coding app's New
// project and Move do. A session working in no folder can't give the project one: the step says so.

import { Button } from "@earendil-works/elanor-react";
import { sessionOf, type WorkspaceId } from "@earendil-works/p4/v1";
import { Project } from "@earendil-works/p4/v1/coding";
import type { Location } from "@earendil-works/p4/v1/harness";
import { ErrorLine, useAction, useMessages, useWorkspace } from "@earendil-works/p4/v1/web";
import { useConversationLocation } from "@earendil-works/p4/v1/web/sessions";
import { messages } from "../messages.ts";
import type { StepProps } from "../step-props.ts";
import styles from "./session-steps.module.css";

/** The project step's control (see the file's head). */
export function ProjectStep({ pi, facts }: StepProps) {
	const { sessionFact } = facts;
	if (sessionFact.kind !== "live" || facts.project !== false) return null;
	return <MakeProject parent={sessionFact.parent} pi={pi} session={sessionFact.session} />;
}

/** What Make a project takes: Pi, the session and where it sits now (Global, or where a move by hand put it). */
type MakeProjectProps = { readonly pi: WorkspaceId; readonly session: WorkspaceId; readonly parent: WorkspaceId };

/** Make a project, at the session's folder. */
function MakeProject({ pi, session, parent }: MakeProjectProps) {
	const { t } = useMessages(messages);
	const location = useConversationLocation(sessionOf(session), undefined);
	switch (location.kind) {
		case "loading":
		case "unavailable":
			return null;
		case "failed":
			return <ErrorLine text={location.error} />;
		case "ready":
			return location.chosen === null ? (
				<p className={styles.status} data-tour-no-folder="">
					{t("noFolder")}
				</p>
			) : (
				<MakeAt at={location.chosen} parent={parent} pi={pi} session={session} />
			);
	}
}

/** What the workspaces are read for: nothing (their Make and Move ticks' methods are calls). */
const NO_READ = [] as const;

/** Make a project at `at`: made in Pi, the session moved from `parent` into it. */
function MakeAt({ pi, session, parent, at }: MakeProjectProps & { readonly at: Location }) {
	const { t } = useMessages(messages);
	const global = useWorkspace(pi, NO_READ);
	const above = useWorkspace(parent, NO_READ);
	const action = useAction(global.kind === "ready" ? global.held : undefined);
	if (global.kind === "failed") return <ErrorLine text={global.error} />;
	if (above.kind === "failed") return <ErrorLine text={above.error} />;
	if (global.kind !== "ready" || above.kind !== "ready") return null;
	const make = global.held.can.make;
	const move = above.held.can.move;
	if (make === undefined || move === undefined) return null;
	const press = () =>
		void action.run(async (ctx) => {
			const made = await make.makeWorkspace(
				{ kind: Project.name, name: t("projectName"), input: { folder: at.folder, machine: at.machine } },
				ctx,
			);
			await move.moveWorkspace({ workspace: session, to: made.workspace }, ctx);
		});
	return (
		<div className={styles.controls}>
			<Button data-tour-make-project="" hierarchy="secondary" onClick={press} pending={action.pending}>
				{t("makeProject")}
			</Button>
			<ErrorLine text={action.error} />
		</div>
	);
}
