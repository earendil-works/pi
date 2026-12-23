// The tour's Share (`TourShare`): the coding app's who-is-here chip (`SessionHere`) above the session's composer, which
// alone is Share's person-add glyph and opens Share. On the make step a tip flies in below it, the chip ringed (`tip`):
// any session can be shared with anyone, then Share and Not now. While the tip waits a press on the chip opens the tour's
// own invite sheet (`Invite`) instead of the chip's, the chip's being out of the tour's reach: so either Share goes on
// (`onDone`) once its sheet closes, Not now at once. A press outside leaves the tip open: it waits for one of the two.
// Once the sheet opened the tip fades out (Elanor's popup closing) and stays closed.
//
// A link opens only where the Pi can be reached: Pi Roam serves on this computer alone (127.0.0.1) unless started behind
// a proxy (`--host`, a Public address host name), and Radius reaches it from elsewhere. The tip offers sharing through
// Radius alone, on purpose, also on a Pi behind a proxy: the tour can't tell whether a proxy's host name reaches anyone
// else, Radius it knows does. So with Radius not signed in (or its plugin off) the tip has no sharing at all: Next alone,
// going on at once, and the chip opens nothing more than its own sheet.

import { Button } from "@earendil-works/elanor-react";
import { sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Invite, Popover, useMessages } from "@earendil-works/pi-roam/v1/web";
import { SessionHere } from "@earendil-works/pi-roam/v1/web/coding";
import { useRef, useState } from "react";
import { messages } from "../messages.ts";
import { useRadius } from "./radius.tsx";
import styles from "./session-steps.module.css";

/** What Share takes: Pi, the session, and its tip (`undefined`: the chip alone) with what follows it. */
export type TourShareProps = {
	readonly pi: WorkspaceId;
	readonly session: WorkspaceId;
	readonly tip: { readonly onDone: () => void } | undefined;
};

/** What Share reads of the Radius thing: its sign-in. */
const ACCOUNT = ["account"] as const;

/** The tour's Share (see the file's head). */
export function TourShare({ pi, session, tip }: TourShareProps) {
	const { t } = useMessages(messages);
	const radius = useRadius({ pi, read: ACCOUNT });
	// The invite sheet: not opened yet (the tip shows), open, or closed again.
	const [invite, setInvite] = useState<"never" | "open" | "closed">("never");
	const anchor = useRef<HTMLDivElement>(null);
	const tipped = tip !== undefined && invite === "never";
	const shares = radius.kind === "ready" && radius.held.data.account.status === "signedIn";
	return (
		<>
			<div
				className={styles.share}
				data-tour-share={session}
				data-tour-tipped={tipped ? "" : undefined}
				onClickCapture={
					tipped && shares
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
				<Popover.Root popup={{ open: tipped, onOpenChange: stay }}>
					<Popover.Portal>
						<Popover.Positioner align="end" anchor={anchor} side="bottom" sideOffset={12}>
							<Popover.Popup className={styles.tip} data-tour-tip="" finalFocus={false} initialFocus={false}>
								<Popover.Title className={styles.tipTitle}>{t("shareTipTitle")}</Popover.Title>
								<p className={styles.tipText}>{t("shareTipText")}</p>
								<div className={styles.presses}>
									{shares ? (
										<>
											<Button data-tour-not-now="" hierarchy="tertiary" onClick={tip.onDone}>
												{t("notNow")}
											</Button>
											<Button data-tour-share-now="" hierarchy="primary" onClick={() => setInvite("open")}>
												{t("share")}
											</Button>
										</>
									) : (
										<Button data-tour-tip-next="" hierarchy="primary" onClick={tip.onDone}>
											{t("next")}
										</Button>
									)}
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
