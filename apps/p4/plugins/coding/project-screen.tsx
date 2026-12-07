// The project kind's own view (`ProjectView`, target §20; making spec §7): a project's name, its folder (its Defaults
// here: the nearest defaults' location where they live right here), the first-login ask, and "+ New" (what it makes
// opens). Drawn alone where no app draws the project (the view order), or hosted by the coding app under its header
// (☰, the gear). It reads things, not kinds: with no Defaults here it says "No folder". A project gone or archived for
// the reader is "Not available" in place, the address kept.

import { Heading, Stack, Text } from "@earendil-works/elanor-react";
import {
	FirstLogin,
	NewButton,
	useMessages,
	useWatch,
	useWorkspace,
	type WorkspaceViewProps,
} from "@earendil-works/p4/v1/web";
import { useNearestDefaults } from "../sessions/nearest-defaults.ts";
import styles from "./coding.module.css";
import { Empty } from "./empty.tsx";
import { messages } from "./messages.ts";

/** The view of project `workspace`. */
export function ProjectScreen({ workspace }: WorkspaceViewProps) {
	const { t } = useMessages(messages);
	const held = useWorkspace(workspace);
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	const { row, defaults } = useNearestDefaults(workspace);
	if (held.kind === "denied") return <Empty data="not-available" text={t("notAvailable")} />;
	const folder = row?.from === null ? defaults?.location?.folder : undefined;
	return (
		<div className={styles.screen} data-coding-project={workspace}>
			<Stack gap="small">
				<Heading level={2}>{info?.name ?? ""}</Heading>
				<Text data-coding-project-folder="">{folder === undefined ? t("noFolder") : t("folderLine", folder)}</Text>
				<FirstLogin workspace={workspace} />
				<div>
					<NewButton opens workspace={workspace} />
				</div>
			</Stack>
		</div>
	);
}
