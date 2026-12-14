// The Terminals pane without a terminal: Elanor's empty state with one way in, New terminal (where it opens said above
// it: "Opens on This device · ~/webshop"), and "On another machine…" when the person may use another machine (a menu of
// them).
// A session working nowhere says so instead of New, and still offers the other machines; where the lookup of where it
// works failed, no New either (the pane says why).

import { Button, EmptyState, Menu, Text } from "@earendil-works/elanor-react";
import { AddIcon, useMessages, useNarrowViewport, usePopup } from "@earendil-works/p4/v1/web";
import { PANE_OPENS } from "@earendil-works/p4/v1/web/layout";
import { messages } from "./messages.ts";
import { MachineItems, openHere, useHereWords } from "./new-terminal.tsx";
import styles from "./pane.module.css";
import { otherMachines, type PaneControls } from "./pane-controls.ts";

/** The empty pane (see the file's head). */
export function EmptyPane({ controls }: { readonly controls: PaneControls }) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const here = useHereWords(controls);
	const others = otherMachines(controls);
	const popup = usePopup();
	const nowhere = controls.where.kind === "nowhere";
	return (
		<EmptyState.Root
			data-terminals-empty={nowhere ? undefined : ""}
			data-terminals-nowhere={nowhere ? "" : undefined}
		>
			<EmptyState.Body>
				<EmptyState.Copy>
					<EmptyState.Title level={3}>{nowhere ? t("nowhere") : t("empty")}</EmptyState.Title>
					{here === undefined ? null : (
						<Text className={styles.faded} data-terminals-opens-at="" title={here.full}>
							{t("opensAt", here.text)}
						</Text>
					)}
				</EmptyState.Copy>
				<EmptyState.Actions>
					{nowhere || controls.where.kind === "failed" ? null : (
						<Button
							{...PANE_OPENS}
							className={styles.wide}
							data-narrow={narrow ? "" : undefined}
							data-terminals-new=""
							disabled={controls.where.kind === "loading"}
							hierarchy="primary"
							iconStart={<AddIcon />}
							onClick={() => openHere(controls)}
							pending={controls.pending}
						>
							{t("newTerminal")}
						</Button>
					)}
					{others === undefined || others.length === 0 ? null : (
						<Menu.Root {...popup}>
							<Menu.Trigger
								render={
									<Button
										{...PANE_OPENS}
										className={styles.wide}
										data-narrow={narrow ? "" : undefined}
										data-terminals-elsewhere=""
										disabled={controls.pending}
										hierarchy="tertiary"
									/>
								}
							>
								{t("newElsewhere")}
							</Menu.Trigger>
							<Menu.Portal>
								<Menu.Positioner sideOffset={4}>
									<Menu.Popup data-terminals-new-menu="">
										<MachineItems controls={controls} />
									</Menu.Popup>
								</Menu.Positioner>
							</Menu.Portal>
						</Menu.Root>
					)}
				</EmptyState.Actions>
			</EmptyState.Body>
		</EmptyState.Root>
	);
}
