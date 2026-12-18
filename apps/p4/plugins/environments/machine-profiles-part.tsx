// A machine's shells in its Settings: the terminal profiles its daemon found, twice: its shell for commands (where the
// agents' commands run) and its shell for terminals (what a new terminal opens, the agents' too), the one chosen for
// each checked. A pick holds for every session on the machine; the machine's default is a choice of its own, so a pick
// can be undone. Look again has the daemon look for shells anew (one installed since).

import { Button } from "@earendil-works/elanor-react";
import {
	CheckIcon,
	ChoiceRow,
	ErrorLine,
	RowHeading,
	RowList,
	RowNote,
	TerminalIcon,
	useAction,
	useHeld,
	useMessages,
	useMessageText,
} from "@earendil-works/p4/v1/web";
import { MachineProfiles, type ShellUse, type TerminalProfile, type TerminalProfiles } from "./contract.ts";
import type { MachineSettingsPartProps } from "./machine-settings-parts.ts";
import { messages } from "./messages.ts";

/** What the part reads: the choices and the machine's profiles, in its hold's first answer. */
const READ = ["chosen", "listed"] as const;

/** The part (see the file's head). */
export function MachineProfilesPart({ workspace, machine, readOnly }: MachineSettingsPartProps) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const hold = useHeld(MachineProfiles, { workspace, machine }, READ);
	const action = useAction(hold.kind === "ready" ? hold.held.plain : undefined);
	switch (hold.kind) {
		case "loading":
		case "unavailable":
			// A machine the reader may not use: nothing of it, as the other parts.
			return null;
		case "failed":
			return (
				<div data-machine-profiles="">
					<RowHeading>{t("profilesHeading")}</RowHeading>
					<ErrorLine text={hold.error} />
				</div>
			);
		case "ready":
			break;
	}
	const { chosen, listed } = hold.held.data;
	const { choose, refresh } = hold.held.plain;
	const found = listed.kind === "found" ? listed.profiles : undefined;
	const pick = (use: ShellUse) =>
		readOnly
			? undefined
			: (profile: TerminalProfile | null) =>
					void action.overlap((ctx) => choose({ use, profile: profile?.id ?? null }, ctx));
	return (
		<div data-machine-profiles="">
			{listed.kind === "failed" ? (
				// The list can't be read (an old daemon, the machine away); a choice can still go back to the default.
				<ErrorLine text={listed.message === undefined ? listed.details : text(listed.message)} />
			) : null}
			<ShellChoice
				chosen={chosen.commands}
				defaultId={found?.execution}
				found={found}
				heading={t("profilesHeading")}
				note={t("profilesNote")}
				pending={action.pending}
				pick={pick("commands")}
				use="commands"
			/>
			<ShellChoice
				chosen={chosen.terminals}
				defaultId={found?.interactive}
				found={found}
				heading={t("terminalShellHeading")}
				note={t("terminalShellNote")}
				pending={action.pending}
				pick={pick("terminals")}
				use="terminals"
			/>
			<ErrorLine text={action.error} />
			<Button
				data-machine-profiles-refresh=""
				disabled={action.pending}
				onClick={() => void action.run((ctx) => refresh({}, ctx))}
				hierarchy="secondary"
			>
				{t("profilesRefresh")}
			</Button>
		</div>
	);
}

/**
 * One of a machine's shell choices: the machine's default (`defaultId`, named once the list is found), each shell
 * listed, and a chosen one the list lacks, said missing only once the machine's lookup is complete (uninstalled),
 * never while it still looks or can't be read.
 */
function ShellChoice({
	use,
	heading,
	note,
	chosen,
	found,
	defaultId,
	pick,
	pending,
}: {
	readonly use: ShellUse;
	readonly heading: string;
	readonly note: string;
	readonly chosen: TerminalProfile | null;
	readonly found: TerminalProfiles | undefined;
	readonly defaultId: string | undefined;
	readonly pick: ((profile: TerminalProfile | null) => void) | undefined;
	readonly pending: boolean;
}) {
	const { t } = useMessages(messages);
	const profiles = found?.profiles ?? [];
	const fallback = profiles.find((profile) => profile.id === defaultId);
	const choose = (profile: TerminalProfile | null) =>
		pick === undefined ? {} : { onChoose: () => pick(profile), disabled: pending };
	return (
		<div data-machine-shells-for={use}>
			<RowHeading>{heading}</RowHeading>
			<RowNote>{note}</RowNote>
			<RowList>
				<ChoiceRow
					current={chosen === null}
					data={{ "data-machine-profile": "" }}
					end={chosen === null ? <CheckIcon /> : undefined}
					Icon={TerminalIcon}
					name={fallback === undefined ? t("profileDefault") : t("profileDefaultIs", fallback.name)}
					{...choose(null)}
				/>
				{profiles.map((profile) => (
					<ChoiceRow
						current={chosen?.id === profile.id}
						data={{ "data-machine-profile": profile.id }}
						description={profile.language}
						end={chosen?.id === profile.id ? <CheckIcon /> : undefined}
						Icon={TerminalIcon}
						key={profile.id}
						name={profile.name}
						{...choose(profile)}
					/>
				))}
				{chosen === null || profiles.some((profile) => profile.id === chosen.id) ? null : (
					<ChoiceRow
						current
						data={{ "data-machine-profile-missing": chosen.id }}
						{...(found?.complete ? { description: t("profileMissing") } : {})}
						end={<CheckIcon />}
						Icon={TerminalIcon}
						name={chosen.name}
					/>
				)}
			</RowList>
		</div>
	);
}
