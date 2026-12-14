// The project kind's own view (`ProjectView`, target §20; making spec §7): the start composer at the project ("What do
// you want to do?", the project's name, the composer of a new session there with its model and folder,
// `start-composer.tsx`). Drawn alone where no app draws the project (the view order), or hosted by the coding app under
// its header (☰, the name, the gear). Its host holds the project: one gone or archived for the reader is "Not
// available" in place, the address kept, and a failed hold says why (the composer draws only once the project is held).

import type { WorkspaceViewProps } from "@earendil-works/p4/v1/web";
import styles from "./coding.module.css";
import { StartComposer } from "./contract.web.ts";

/** The view of project `workspace`. */
export function ProjectScreen({ workspace }: WorkspaceViewProps) {
	return (
		<div className={styles.screen} data-coding-project={workspace}>
			<StartComposer place={workspace} />
		</div>
	);
}
