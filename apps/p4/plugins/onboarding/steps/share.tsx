// The tour's Share (`TourShare`): the coding app's who-is-here chip (`SessionHere`) above the session's composer, which
// alone is Share's person-add glyph and opens Share. On the make step a tip flies in below it, the chip ringed (`tip`):
// any session can be shared with anyone, then Share and Not now. While the tip waits a press on the chip opens the tour's
// own invite sheet (`Invite`) instead of the chip's, the chip's being out of the tour's reach: so either Share goes on
// (`onDone`) once its sheet closes, Not now at once. A press outside leaves the tip open: it waits for one of the two.
// Once the sheet opened the tip fades out (Elanor's popup closing) and stays closed.

import { Button } from "@earendil-works/elanor-react";
import { sessionOf, type WorkspaceId } from "@earendil-works/p4/v1";
import { Invite, Popover, useMessages } from "@earendil-works/p4/v1/web";
import { SessionHere } from "@earendil-works/p4/v1/web/coding";
import { useRef, useState } from "react";
import { messages } from "../messages.ts";
import styles from "./session-steps.module.css";

/** What Share takes: the session, and its tip (`undefined`: the chip alone) with what follows it. */
export type TourShareProps = {
	readonly session: WorkspaceId;
	readonly tip: { readonly onDone: () => void } | undefined;
};

/** The tour's Share (see the file's head). */
export function TourShare({ session, tip }: TourShareProps) {
	const { t } = useMessages(messages);
	// The invite sheet: not opened yet (the tip shows), open, or closed again.
	const [invite, setInvite] = useState<"never" | "open" | "closed">("never");
	const anchor = useRef<HTMLDivElement>(null);
	const tipped = tip !== undefined && invite === "never";
	return (
		<>
			<div
				className={styles.share}
				data-tour-share={session}
				data-tour-tipped={tipped ? "" : undefined}
				onClickCapture={
					tipped
						? (event) => {
								event.stopPropagation();
								setInvite("open");
							}
						: undefined
				}
				ref={anchor}
			>
				<SessionHere session={sessionOf(session)} />
			</div>
			{tip === undefined ? null : (
				<Popover.Root popup={{ open: invite === "never", onOpenChange: stay }}>
					<Popover.Portal>
						<Popover.Positioner align="end" anchor={anchor} side="bottom" sideOffset={12}>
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
