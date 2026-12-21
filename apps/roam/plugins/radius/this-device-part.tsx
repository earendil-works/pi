// This device's Radius agent on This device's Settings (a `MachineSettingsParts` part): the switch of Global → Radius's
// machines (`device-agent-rows.tsx`) under a Radius heading, for an owner, and only on This device's Settings (read
// only where the Settings are). Nothing for anyone else (the object admits owners only), on any other machine, or
// while it loads.

import {
	ErrorLine,
	type PlainAccess,
	RowHeading,
	RowList,
	useHeld,
	useLinks,
	useMessages,
	useWatch,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import type { MachineSettingsPartProps } from "@earendil-works/pi-roam/v1/web/environments";
import { InPi } from "./address-parts.tsx";
import { DeviceAgentRows, isShown } from "./device-agent-rows.tsx";
import { messages } from "./messages.ts";
import { RadiusThisDevice, SETTINGS } from "./own.ts";

/** What the part reads first: This device's id (the agent's state is watched only on its Settings). */
const READ = ["machine"] as const;

/** The part: see the file's head. */
export function ThisDevicePart({ machine, readOnly }: MachineSettingsPartProps) {
	const hold = useHeld(RadiusThisDevice, {}, READ);
	switch (hold.kind) {
		case "loading":
		case "unavailable":
			return null;
		case "failed":
			return <ErrorLine text={hold.error} />;
		case "ready":
			return hold.held.data.machine === machine ? <AgentPart held={hold.held.plain} readOnly={readOnly} /> : null;
	}
}

/** The agent's rows under their heading, its changes unless `readOnly`. */
function AgentPart({
	held,
	readOnly,
}: {
	readonly held: PlainAccess<typeof RadiusThisDevice>;
	readonly readOnly: boolean;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const device = useWatch(held.device);
	if (device === undefined || !isShown(device)) return null;
	return (
		<div data-radius-this-device="">
			<RowHeading>{t("plugin")}</RowHeading>
			<DeviceAgentRows changes={readOnly ? undefined : held} device={device} />
			{device.kind === "unavailable" && device.why === "signedOut" ? (
				<InPi>
					{({ pi, thing }) => (
						<RowList>
							<ValueRow
								label={t("openSettings")}
								href={links.href({ kind: "thing", workspace: pi, thing }, SETTINGS)}
							/>
						</RowList>
					)}
				</InPi>
			) : null}
		</div>
	);
}
