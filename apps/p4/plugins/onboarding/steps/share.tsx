// The tour's Share (`TourShare`), at the end of its session's composer footer, after the figures, where the footer's own
// Share will stand once the composer has one: it opens the session's invite sheet (`Invite`). On the make step a tip
// flies in above it, the button ringed (`tip`): any session can be shared with anyone, then Share (the sheet) and Not
// now. Either goes on (`onDone`), Share once its sheet closes. A press outside leaves the tip open: it waits for one of
// the two. Once the sheet opened the tip fades out (Elanor's popup closing) and stays closed.

import { Button, IconButton } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/p4/v1";
import { Invite, PersonAddIcon, Popover, useMessages } from "@earendil-works/p4/v1/web";
import { useRef, useState } from "react";
import { messages } from "../messages.ts";
import styles from "./session-steps.module.css";

/** What Share takes: the session, and its tip (`undefined`: the button alone) with what follows it. */
export type TourShareProps = {
	readonly session: WorkspaceId;
	readonly tip: { readonly onDone: () => void } | undefined;
};

/** The tour's Share (see the file's head). */
export function TourShare({ session, tip }: TourShareProps) {
	const { t } = useMessages(messages);
	// The invite sheet: not opened yet (the tip shows), open, or closed again.
	const [invite, setInvite] = useState<"never" | "open" | "closed">("never");
	const button = useRef<HTMLButtonElement>(null);
	return (
		<>
			<IconButton
				aria-label={t("shareLabel")}
				className={styles.share}
				data-tour-share={session}
				data-tour-tipped={tip === undefined ? undefined : ""}
				hierarchy="tertiary"
				onClick={() => setInvite("open")}
				ref={button}
			>
				<PersonAddIcon />
			</IconButton>
			{tip === undefined ? null : (
				<Popover.Root popup={{ open: invite === "never", onOpenChange: stay }}>
					<Popover.Portal>
						<Popover.Positioner align="end" anchor={button} side="top" sideOffset={12}>
							<Popover.Popup className={styles.tip} data-tour-tip="" finalFocus={false} initialFocus={false}>
								<Popover.Title className={styles.tipTitle}>{t("shareTipTitle")}</Popover.Title>
								<p className={styles.tipText}>{t("shareTipText")}</p>
								<div className={styles.presses}>
									<Button data-tour-not-now="" hierarchy="tertiary" onClick={tip.onDone}>
										{t("notNow")}
									</Button>
									<Button data-tour-share-now="" hierarchy="primary" onClick={() => setInvite("open")}>
										{t("share")}
									</Button>
								</div>
							</Popover.Popup>
						</Popover.Positioner>
					</Popover.Portal>
				</Popover.Root>
			)}
			{invite === "open" ? (
				<Invite
					onClose={() => {
						setInvite("closed");
						tip?.onDone();
					}}
					workspace={session}
				/>
			) : null}
		</>
	);
}

/** The tip's open state stays as it is: only Share and Not now end it. */
function stay() {}
