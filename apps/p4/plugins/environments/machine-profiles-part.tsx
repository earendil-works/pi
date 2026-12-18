// A machine's shell for commands in its Settings: the terminal profiles its daemon found, the one the agents' commands
// run in checked. Picking one sets it for every session on the machine; the machine's default is a choice of its own,
// so a pick can be undone. Look again has the daemon look for shells anew (one installed since).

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
import { MachineProfiles, type TerminalProfile } from "./contract.ts";
import type { MachineSettingsPartProps } from "./machine-settings-parts.ts";
import { messages } from "./messages.ts";

/** What the part reads: the choice and the machine's profiles, in its hold's first answer. */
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
	const pick = readOnly
		? undefined
		: (profile: TerminalProfile | null) =>
				void action.overlap((ctx) => choose({ profile: profile?.id ?? null }, ctx));
	const again = (
		<Button
			data-machine-profiles-refresh=""
			disabled={action.pending}
			onClick={() => void action.run((ctx) => refresh({}, ctx))}
			hierarchy="secondary"
		>
			{t("profilesRefresh")}
		</Button>
	);
	const found = listed.kind === "found" ? listed.profiles : undefined;
	const profiles = found?.profiles ?? [];
	const fallback = profiles.find((profile) => profile.id === found?.execution);
	return (
		<div data-machine-profiles="">
			<RowHeading>{t("profilesHeading")}</RowHeading>
			<RowNote>{t("profilesNote")}</RowNote>
			{listed.kind === "failed" ? (
				// The list can't be read (an old daemon, the machine away); a choice can still go back to the default.
				<ErrorLine text={listed.message === undefined ? listed.details : text(listed.message)} />
			) : null}
			<RowList>
				<ChoiceRow
					current={chosen === null}
					data={{ "data-machine-profile": "" }}
					end={chosen === null ? <CheckIcon /> : undefined}
					Icon={TerminalIcon}
					name={fallback === undefined ? t("profileDefault") : t("profileDefaultIs", fallback.name)}
					{...(pick === undefined ? {} : { onChoose: () => pick(null), disabled: action.pending })}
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
						{...(pick === undefined ? {} : { onChoose: () => pick(profile), disabled: action.pending })}
					/>
				))}
				{chosen === null || profiles.some((profile) => profile.id === chosen.id) ? null : (
					// Chosen once and not in the list: said missing only once the machine's lookup is complete (uninstalled),
					// never while it still looks or can't be read.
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
			<ErrorLine text={action.error} />
			{again}
		</div>
	);
}
