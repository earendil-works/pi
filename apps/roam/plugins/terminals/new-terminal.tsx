// New at the top of the Terminals pane's list: + opens a terminal where the session works, when the person may use its
// machine there; when they may use another machine, its menu offers every place a terminal may open. A person who may
// only watch gets neither.

import { AddIcon, KeyboardArrowDownIcon, Menu, useMessages, usePopup } from "@earendil-works/pi-roam/v1/web";
import { memo } from "react";
import { HOME_WORDS, type MachineRows, type PlaceWords, useLocationWords } from "./location-words.ts";
import { messages } from "./messages.ts";
import styles from "./pane.module.css";
import { PaneButton, PaneIconButton } from "./pane-button.tsx";
import { opensHere, otherMachines, type PaneControls } from "./pane-controls.ts";

/** The list's New: + and, with another machine to open on, its menu (see the file's head). */
export function NewButton({ controls }: { readonly controls: PaneControls }) {
	const { t } = useMessages(messages);
	const here = useHereWords(controls);
	const others = otherMachines(controls);
	const popup = usePopup();
	return (
		<span className={styles.split}>
			{controls.where.kind !== "loading" && !opensHere(controls) ? null : (
				<PaneButton
					data={{ "data-terminals-new": "" }}
					disabled={controls.where.kind === "loading" || controls.pending}
					label={here === undefined ? t("newTerminal") : t("newTerminalAt", here.text)}
					onClick={() => openHere(controls)}
				>
					<AddIcon />
				</PaneButton>
			)}
			{others === undefined || others.length === 0 ? null : (
				<Menu.Root popup={popup}>
					<Menu.Trigger
						render={
							<PaneIconButton
								data={{ "data-terminals-new-on": "" }}
								disabled={controls.pending}
								label={t("newTerminalOn")}
							/>
						}
					>
						<KeyboardArrowDownIcon />
					</Menu.Trigger>
					<Menu.Portal>
						<Menu.Positioner align="end" sideOffset={4}>
							<Menu.Popup data-terminals-new-menu="">
								<NewItems controls={controls} />
							</Menu.Popup>
						</Menu.Positioner>
					</Menu.Portal>
				</Menu.Root>
			)}
		</span>
	);
}

/** Opens a new terminal where the session works, as the pane says it (New is offered only then: `opensHere`). */
export function openHere(controls: PaneControls): void {
	if (controls.where.kind === "somewhere" && opensHere(controls)) controls.open(controls.where.location);
}

/** Where the session works, in words (`undefined` while unknown, or nowhere). */
export function useHereWords(controls: PaneControls): PlaceWords | undefined {
	const place = controls.where.kind === "somewhere" ? controls.where.location : undefined;
	return useLocationWords(controls.session, place, controls.machines);
}

/** Whether the person may open a new terminal anywhere: where the session works, or on another machine. */
export function offersNew(controls: PaneControls): boolean {
	return opensHere(controls) || (otherMachines(controls)?.length ?? 0) > 0;
}

/** A menu's group of places a new terminal opens at: where the session works, then each other machine's home. */
export function NewItems({ controls }: { readonly controls: PaneControls }) {
	const { t } = useMessages(messages);
	const here = useHereWords(controls);
	return (
		<Menu.Group>
			<Menu.GroupLabel>{t("newTerminal")}</Menu.GroupLabel>
			{here === undefined || !opensHere(controls) ? null : (
				<Menu.Item
					data-terminals-new-at="session"
					disabled={controls.pending}
					icon={<AddIcon />}
					onClick={() => openHere(controls)}
					title={here.full}
				>
					{here.text}
				</Menu.Item>
			)}
			<MachineItems controls={controls} />
		</Menu.Group>
	);
}

/** A menu's items opening a new terminal at the home of each machine the person may use but the session's. */
export function MachineItems({ controls }: { readonly controls: PaneControls }) {
	return (otherMachines(controls) ?? []).map((row) => (
		<MachineItem controls={controls} key={row.machine} machine={row} />
	));
}

/** One machine's item (see `MachineItems`): its name and `~` (its home, nothing to look up); out of reach, it waits. */
const MachineItem = memo(function MachineItem({
	controls,
	machine,
}: {
	readonly controls: PaneControls;
	readonly machine: MachineRows[number];
}) {
	const { t } = useMessages(messages);
	const words = t("machineFolder", machine.name, HOME_WORDS);
	return (
		<Menu.Item
			data-terminals-new-at={machine.machine}
			disabled={controls.pending || machine.status === "unavailable"}
			icon={<AddIcon />}
			onClick={() => controls.open({ machine: machine.machine })}
			title={words}
		>
			{words}
		</Menu.Item>
	);
});
