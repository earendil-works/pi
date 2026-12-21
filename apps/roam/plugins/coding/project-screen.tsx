// The project kind's own view (`ProjectView`, target §20): the start composer at the project, placed as the start
// screen places it (`coding.module.css`, `.startPlace`). Drawn alone where no app draws the project, or hosted by the
// coding app under its header. Its host holds the project; the composer draws only once the project is held.

import type { WorkspaceViewProps } from "@earendil-works/pi-roam/v1/web";
import styles from "./coding.module.css";
import { ProjectCommands } from "./commands.tsx";
import { StartComposer } from "./contract.web.ts";

/** The view of project `workspace`. */
export function ProjectScreen({ workspace }: WorkspaceViewProps) {
	return (
		<div className={`${styles.screen} ${styles.projectScreen}`} data-coding-project={workspace}>
			<div className={styles.startPlace}>
				<StartComposer place={workspace} />
			</div>
			<ProjectCommands project={workspace} />
		</div>
	);
}
