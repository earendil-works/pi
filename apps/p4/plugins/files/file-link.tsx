// `FileLink`'s implementation: a path that opens in the Files pane (`useSessionSide`), placed on the session's start
// machine (its location's, else This device) and, when relative, in its location's folder; plain text where the pane
// can't open (no side pane here) or the path can't be placed (relative without a location, or from `~`).

import { Button, Text } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/p4/v1";
import { useMessages, useSessionSide } from "@earendil-works/p4/v1/web";
import { FILES_PANE } from "./contract.web.ts";
import styles from "./files.module.css";
import { messages } from "./messages.ts";
import { filesRoute, fullPath } from "./spot.ts";
import { useFilesStart } from "./start.ts";

/** Path `path` of session `session`, opening in the Files pane. */
export function FileLinkPart({ session, path }: { readonly session: SessionId; readonly path: string }) {
	const side = useSessionSide();
	if (side === undefined) return <Text className={styles.linkText}>{path}</Text>;
	return <Placed open={side.open} path={path} session={session} />;
}

/** The link, once the session's start is known. */
function Placed({
	session,
	path,
	open,
}: {
	readonly session: SessionId;
	readonly path: string;
	readonly open: (part: string, piece?: readonly string[]) => void;
}) {
	const { t } = useMessages(messages);
	const start = useFilesStart(session);
	const full = start.kind === "at" ? fullPath(path, start.folder) : undefined;
	if (start.kind !== "at" || full === undefined) return <Text className={styles.linkText}>{path}</Text>;
	const { machine } = start;
	return (
		<Button
			title={t("open")}
			className={styles.link}
			data-files-link={full}
			density="compact"
			hierarchy="tertiary"
			onClick={() => open(FILES_PANE, filesRoute.format({ machine, path: full }))}
		>
			{path}
		</Button>
	);
}
