// New at the top of the pane's list: + opens a terminal where the session works (its tooltip says where), and, when the
// person may use another machine, its chevron's menu offers every place a terminal may open (`NewItems`: where the
// session works, then each other machine's home), as a phone's switcher's menu does. The empty pane's "On another machine…" offers the
// other machines alone (`MachineItems`).

import { Menu } from "@earendil-works/elanor-react";
import { AddIcon, KeyboardArrowDownIcon, useMessages, usePopup } from "@earendil-works/p4/v1/web";
import { PANE_OPENS } from "@earendil-works/p4/v1/web/layout";
import { type MachineRows, type PlaceWords, useLocationWords } from "./location-words.ts";
import { messages } from "./messages.ts";
import styles from "./pane.module.css";
import { PaneButton, PaneIconButton } from "./pane-button.tsx";
import { type OpenAt, otherMachines, type PaneControls } from "./pane-controls.ts";

/** The list's New: + and, with another machine to open on, its menu (see the file's head). */
export function NewButton({ controls }: { readonly controls: PaneControls }) {
	const { t } = useMessages(messages);
	const here = useHereWords(controls);
	const others = otherMachines(controls);
	const popup = usePopup();
	return (
		<span className={styles.split}>
			{controls.where.kind === "nowhere" || controls.where.kind === "failed" ? null : (
				<PaneButton
					data={{ ...PANE_OPENS, "data-terminals-new": "" }}
					disabled={controls.where.kind === "loading" || controls.pending}
					label={here === undefined ? t("newTerminal") : t("newTerminalAt", here.text)}
					onClick={() => controls.open(SESSION)}
				>
					<AddIcon />
				</PaneButton>
			)}
			{others === undefined || others.length === 0 ? null : (
				<Menu.Root {...popup}>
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

/** Where the session works. */
const SESSION: OpenAt = { kind: "session" };

/** Where the session works, in words (`undefined` while unknown, or nowhere). */
export function useHereWords(controls: PaneControls): PlaceWords | undefined {
	const place = controls.where.kind === "somewhere" ? controls.where.location : undefined;
	return useLocationWords(controls.session, place, controls.machines);
}

/** A menu's group of places a new terminal opens at: where the session works, then each other machine's home. */
export function NewItems({ controls }: { readonly controls: PaneControls }) {
	const { t } = useMessages(messages);
	const here = useHereWords(controls);
	return (
		<Menu.Group>
			<Menu.GroupLabel>{t("newTerminal")}</Menu.GroupLabel>
			{here === undefined ? null : (
				<Menu.Item
					data-terminals-new-at="session"
					disabled={controls.pending}
					icon={<AddIcon />}
					onClick={() => controls.open(SESSION)}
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

/** One machine's item (see `MachineItems`): its name and `~`; out of reach, it waits. */
function MachineItem({
	controls,
	machine,
}: {
	readonly controls: PaneControls;
	readonly machine: MachineRows[number];
}) {
	const words = useLocationWords(controls.session, { machine: machine.machine }, controls.machines);
	return (
		<Menu.Item
			data-terminals-new-at={machine.machine}
			disabled={controls.pending || machine.status === "unavailable"}
			icon={<AddIcon />}
			onClick={() => controls.open({ kind: "machine", machine: machine.machine })}
			title={words?.full}
		>
			{words?.text ?? machine.name}
		</Menu.Item>
	);
}
