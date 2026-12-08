// The project kind's own view (`ProjectView`, target §20; making spec §7): the start composer at the project ("What do
// you want to do?", the project's name, the composer of a new session there with its model and folder,
// `start-composer.tsx`). Drawn alone where no app draws the project (the view order), or hosted by the coding app under
// its header (☰, the name, the gear). A project gone or archived for the reader is "Not available" in place, the
// address kept.

import { useMessages, useWorkspace, type WorkspaceViewProps } from "@earendil-works/p4/v1/web";
import styles from "./coding.module.css";
import { Empty } from "./empty.tsx";
import { messages } from "./messages.ts";
import { StartComposer } from "./start-composer.tsx";

/** The view of project `workspace`. */
export function ProjectScreen({ workspace }: WorkspaceViewProps) {
	const { t } = useMessages(messages);
	const held = useWorkspace(workspace);
	if (held.kind === "denied") return <Empty data="not-available" text={t("notAvailable")} />;
	return (
		<div className={styles.screen} data-coding-project={workspace}>
			<StartComposer place={workspace} />
		</div>
	);
}
