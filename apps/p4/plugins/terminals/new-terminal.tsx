// New at the top of the Terminals pane's list: + opens a terminal where the session works, in the shell last picked on
// its machine on this device (`LastShells`), else the machine's shell for terminals; its menu offers each shell of the
// session's machine (the one picked is what + opens next there) and every other place a terminal may open.

import { nul, str, union } from "@earendil-works/p4/v1";
import { MachineProfiles, type TerminalProfile } from "@earendil-works/p4/v1/environments";
import {
	AddIcon,
	KeyboardArrowDownIcon,
	Menu,
	TerminalIcon,
	useHeld,
	useMessages,
	usePageSlot,
	usePopup,
} from "@earendil-works/p4/v1/web";
import { memo } from "react";
import { HOME_WORDS, type MachineRows, type PlaceWords, useLocationWords } from "./location-words.ts";
import { messages } from "./messages.ts";
import styles from "./pane.module.css";
import { PaneButton, PaneIconButton } from "./pane-button.tsx";
import { otherMachines, type PaneControls } from "./pane-controls.ts";
import { terminalsWeb } from "./web-plugin.ts";

/** The list's New: + and, with another machine to open on, its menu (see the file's head). */
export function NewButton({ controls }: { readonly controls: PaneControls }) {
	const { t } = useMessages(messages);
	const here = useHereWords(controls);
	const others = otherMachines(controls);
	const profiles = useProfiles(controls);
	const opens = useNewHere(controls);
	const popup = usePopup();
	return (
		<span className={styles.split}>
			{controls.where.kind === "nowhere" || controls.where.kind === "failed" ? null : (
				<PaneButton
					data={{ "data-terminals-new": "" }}
					disabled={controls.where.kind === "loading" || controls.pending}
					label={here === undefined ? t("newTerminal") : t("newTerminalAt", here.text)}
					onClick={opens.here}
				>
					<AddIcon />
				</PaneButton>
			)}
			{(others === undefined || others.length === 0) && profiles.length < 2 ? null : (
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

/**
 * The shell New opens on each machine, on this device (per person, a part per machine): the id last picked in "New
 * terminal with" there; `null` (none) opens the machine's shell for terminals.
 */
export const LastShells = terminalsWeb.pageSlot<string | null>("last-shells", {
	initial: null,
	stored: { version: 1, schema: union([str(), nul()]) },
});

/**
 * New where the session works (offered only once the pane says where): `here` opens in the shell last picked on its
 * machine while the machine still lists it, else in the machine's shell for terminals; `pick` opens in `profile` and
 * remembers it for `here`.
 */
export function useNewHere(controls: PaneControls): {
	readonly here: () => void;
	readonly pick: (profile: TerminalProfile) => void;
} {
	const profiles = useProfiles(controls);
	const where = controls.where.kind === "somewhere" ? controls.where.location : undefined;
	const [last, setLast] = usePageSlot(LastShells, where?.machine ?? "");
	const remembered = profiles.find((profile) => profile.id === last);
	return {
		here: () => {
			if (where !== undefined) controls.open(where, remembered);
		},
		pick: (profile) => {
			if (where === undefined) return;
			setLast(profile.id);
			controls.open(where, profile);
		},
	};
}

/** Where the session works, in words (`undefined` while unknown, or nowhere). */
export function useHereWords(controls: PaneControls): PlaceWords | undefined {
	const place = controls.where.kind === "somewhere" ? controls.where.location : undefined;
	return useLocationWords(controls.session, place, controls.machines);
}

/** What the menu reads of the session's machine's profiles: its list, in the hold's first answer. */
const PROFILES_READ = ["listed"] as const;

/** No profiles to pick from. */
const NO_PROFILES: readonly TerminalProfile[] = [];

/** The shells of the machine the session works on, to open one in (none while unknown, or nowhere). */
export function useProfiles(controls: PaneControls): readonly TerminalProfile[] {
	const machine = controls.where.kind === "somewhere" ? controls.where.location.machine : undefined;
	const params = machine === undefined ? undefined : { workspace: controls.session, machine };
	const hold = useHeld(MachineProfiles, params, PROFILES_READ);
	if (hold.kind !== "ready") return NO_PROFILES;
	const { listed } = hold.held.data;
	return listed.kind === "found" ? listed.profiles.profiles : NO_PROFILES;
}

/**
 * A menu's group of places a new terminal opens at: where the session works, in each of its machine's shells when it
 * has more than one, then each other machine's home.
 */
export function NewItems({ controls }: { readonly controls: PaneControls }) {
	const { t } = useMessages(messages);
	const here = useHereWords(controls);
	const profiles = useProfiles(controls);
	const opens = useNewHere(controls);
	return (
		<>
			{here === undefined || profiles.length < 2 ? null : (
				<Menu.Group>
					<Menu.GroupLabel>{t("newShell")}</Menu.GroupLabel>
					{profiles.map((profile) => (
						<Menu.Item
							data-terminals-new-profile={profile.id}
							disabled={controls.pending}
							icon={<TerminalIcon />}
							key={profile.id}
							onClick={() => opens.pick(profile)}
						>
							{profile.name}
						</Menu.Item>
					))}
				</Menu.Group>
			)}
			<Menu.Group>
				<Menu.GroupLabel>{t("newTerminal")}</Menu.GroupLabel>
				{here === undefined ? null : (
					<Menu.Item
						data-terminals-new-at="session"
						disabled={controls.pending}
						icon={<AddIcon />}
						onClick={opens.here}
						title={here.full}
					>
						{here.text}
					</Menu.Item>
				)}
				<MachineItems controls={controls} />
			</Menu.Group>
		</>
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
