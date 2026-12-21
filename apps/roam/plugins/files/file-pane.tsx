// The File pane, a side entry of a session view (`SessionParts`, `FilePane`): one file of a machine as the person
// reaches it from the session (`Files { workspace: session, machine }`), at the spot its piece names, shown by its
// viewers, flat (`file-view.tsx`). The Files pane and a file's chip open it (no toggle does), a tab per file
// (`tabs: "each"`, named after the file, grouped beside the chat), as the area's pending tab the next file opens in
// the place of, until the person keeps it; a file open already shows its tab. A refused hold shows the refusal, a path
// that names a folder (an address written by hand) says so and offers it in the Files pane, and no spot says no file is
// open. What the spot names is followed (`FileShown`): an upload replacing the file shows its new size and content.
import { Button, Text } from "@earendil-works/elanor-react";
import { lastName, type SessionId } from "@earendil-works/pi-roam/v1";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type SidePartProps, useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { HeldPart, Spot } from "./answer.tsx";
import { FilesPane } from "./contract.web.ts";
import { FileView, LoadingFile } from "./file-view.tsx";
import styles from "./files.module.css";
import { NO_READ, useMachineFiles } from "./machine-files.ts";
import { messages } from "./messages.ts";
import type { FilesSpot } from "./spot.ts";

/** The File pane of session `session` at its route's spot. */
export function FilePaneView({ session, route }: SidePartProps<FilesSpot | undefined>) {
	const { t } = useMessages(messages);
	const spot = route.value;
	if (spot === undefined)
		return (
			<Text className={styles.faded} data-files-no-file="">
				{t("noFile")}
			</Text>
		);
	// Keyed by the session: nothing it shows leaks into another session's pane.
	return <SessionFile key={session} session={session} spot={spot} />;
}

/** File `spot` of session `session`. */
function SessionFile({ session, spot }: { readonly session: SessionId; readonly spot: FilesSpot }) {
	const { t } = useMessages(messages);
	const hold = useMachineFiles(session, spot.machine, NO_READ);
	const side = useSessionSide();
	// The file's frame and foot while it loads: the pane keeps its shape from the first frame on.
	const loading = <LoadingFile name={lastName(spot.path)} />;
	return (
		<section className={styles.filePane} data-files-pane-file={spot.path}>
			<HeldPart hold={hold} loading={loading}>
				{(held) => (
					<Spot loading={loading} machine={spot.machine} path={spot.path} workspace={session}>
						{(entry) =>
							entry.kind === "directory" ? (
								<div className={styles.folderNote} data-files-folder-spot="">
									<Text className={styles.faded}>{t("isFolder")}</Text>
									{side === undefined ? null : (
										<Button
											data-files-show-folder=""
											hierarchy="secondary"
											onClick={() => side.open(FilesPane, { spot })}
										>
											{t("openFolder")}
										</Button>
									)}
								</div>
							) : (
								<FileView entry={entry} files={held.plain} machine={spot.machine} />
							)
						}
					</Spot>
				)}
			</HeldPart>
		</section>
	);
}
