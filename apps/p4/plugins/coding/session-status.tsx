// A session's status mark in the coding app (at its rail row's end, its header's mark): while its agent works, the
// transcript's `WorkingMark` (the Pi pieces' cube, as the transcript's running line starts with it); else the sessions plugin's
// `SessionMark` (unread, failed). The sessions plugin draws no working mark: the transcript is the coding plugin's
// requirement, not the sessions plugin's.

import { messages as sessionsMessages } from "@earendil-works/p4/v1/sessions";
import { useMessages } from "@earendil-works/p4/v1/web";
import { SessionMark, type SessionStatus } from "@earendil-works/p4/v1/web/sessions";
import { WorkingMark } from "@earendil-works/p4/v1/web/transcript";
import styles from "./session-status.module.css";

/** Status `status`'s mark (a failed one named by its `reason`); an idle session has none. */
export function SessionStatusMark({
	status,
	reason,
}: {
	readonly status: Exclude<SessionStatus, "idle">;
	readonly reason: string | undefined;
}) {
	const { t } = useMessages(sessionsMessages);
	if (status !== "working") return <SessionMark reason={reason} status={status} />;
	// The working mark is decorative: its name says the state, in the sessions mark's words and with its hook, so every status
	// reads alike (to a person and to a test).
	return (
		<span aria-label={t("markWorking")} className={styles.working} data-session-mark="working" role="img">
			<WorkingMark working />
		</span>
	);
}
