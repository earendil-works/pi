// The Terminals pane without a terminal: Elanor's empty state centred where the terminal would be, the terminal icon
// over what the pane says, with New terminal where the person may use the session's machine and, when they may use
// another machine, "On another machine…". Where New opens is the footer's (`OpensFooter`), as a terminal's place is.

import { Button, EmptyState } from "@earendil-works/elanor-react";
import { AddIcon, Menu, TerminalIcon, useMessages, useNarrowViewport, usePopup } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import { MachineItems, openHere } from "./new-terminal.tsx";
import styles from "./pane.module.css";
import { opensHere, otherMachines, type PaneControls } from "./pane-controls.ts";

/** The empty pane (see the file's head). */
export function EmptyPane({ controls }: { readonly controls: PaneControls }) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const others = otherMachines(controls);
	const popup = usePopup();
	const nowhere = controls.where.kind === "nowhere";
	const offersNew = controls.where.kind === "loading" || opensHere(controls);
	const offersOthers = others !== undefined && others.length > 0;
	return (
		<div className={styles.empty}>
			<EmptyState.Root
				className={styles.emptyState}
				data-terminals-empty={nowhere ? undefined : ""}
				data-terminals-nowhere={nowhere ? "" : undefined}
			>
				<EmptyState.Illustration className={styles.emptyIcon}>
					<TerminalIcon aria-hidden />
				</EmptyState.Illustration>
				<EmptyState.Body>
					<EmptyState.Copy>
						<EmptyState.Title level={3}>{nowhere ? t("nowhere") : t("empty")}</EmptyState.Title>
					</EmptyState.Copy>
					{offersNew || offersOthers ? (
						<EmptyState.Actions className={styles.emptyActions}>
							{offersNew ? (
								<Button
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
							) : null}
							{offersOthers ? (
								<Menu.Root popup={popup}>
									<Menu.Trigger
										render={
											<Button
												className={styles.wide}
												data-narrow={narrow ? "" : undefined}
												data-terminals-elsewhere=""
												disabled={controls.pending}
												hierarchy="secondary"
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
							) : null}
						</EmptyState.Actions>
					) : null}
				</EmptyState.Body>
			</EmptyState.Root>
		</div>
	);
}
