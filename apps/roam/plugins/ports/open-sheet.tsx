// The owner's Forward a port action. Port, optional name and initial access are one draft, submitted together.

import { Button, Stack } from "@earendil-works/elanor-react";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import {
	ActionRow,
	CheckRow,
	ErrorLine,
	InputRow,
	RowList,
	RowSheet,
	SettingsEthernetIcon,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { NAME_MAX } from "./contract.ts";
import type { Managed } from "./machine-forwards-part.tsx";
import { messages } from "./messages.ts";

type Target = { readonly machine: MachineId; readonly name: string; readonly manage: Managed };

/** The draft goes away with the action if forwarding becomes unavailable or the owner loses access. */
export function ForwardPort(props: Target) {
	const { t } = useMessages(messages);
	const [opening, setOpening] = useState(false);
	return (
		<>
			<ActionRow
				data={{ "data-ports-forward-port": props.machine }}
				label={t("forwardPort")}
				onChoose={() => setOpening(true)}
			/>
			{opening ? <OpenSheet {...props} onClose={() => setOpening(false)} /> : null}
		</>
	);
}

/** The form in the shared short drawer or desktop modal. */
export function OpenSheet({ machine, name, manage, onClose }: Target & { readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	const action = useAction(manage);
	const [port, setPort] = useState("");
	const [label, setLabel] = useState("");
	const [open, setOpen] = useState(false);
	const [submitted, setSubmitted] = useState(false);
	const number = portOf(port);
	const named = label.trim();
	const forward = async (close: () => void) => {
		if (action.pending) return;
		setSubmitted(true);
		if (number === undefined || named.length > NAME_MAX) return;
		const opened = await action.run((ctx) =>
			manage.open({ machine, port: number, public: open, ...(named === "" ? {} : { name: named }) }, ctx),
		);
		if (opened.kind === "done") close();
	};
	return (
		<RowSheet
			data={{ "data-ports-open-sheet": machine }}
			Icon={SettingsEthernetIcon}
			line={name}
			onClose={onClose}
			title={t("forwardPort")}
		>
			{({ close }) => {
				const submit = () => forward(close);
				return (
					<Stack align="stretch" gap="medium">
						<RowList>
							<InputRow
								autoFocus
								data={{ "data-ports-port": "" }}
								label={t("port")}
								onChange={setPort}
								onSubmit={submit}
								placeholder="5173"
								value={port}
							/>
							{submitted && number === undefined ? (
								<li>
									<ErrorLine text={t("badPort")} />
								</li>
							) : null}
							<InputRow
								data={{ "data-ports-name": "" }}
								label={t("name")}
								onChange={setLabel}
								onSubmit={submit}
								placeholder={t("namePlaceholder")}
								value={label}
							/>
							{named.length > NAME_MAX ? (
								<li>
									<ErrorLine text={t("badName", NAME_MAX)} />
								</li>
							) : null}
							<CheckRow
								checked={open}
								data={{ "data-ports-open-public": "" }}
								description={t("openPublicHint")}
								disabled={action.pending}
								label={t("publicLabel")}
								onChange={setOpen}
							/>
						</RowList>
						<ErrorLine text={action.error} />
						<Stack align="end">
							<Button data-ports-submit="" pending={action.pending} onClick={submit}>
								{t("forward")}
							</Button>
						</Stack>
					</Stack>
				);
			}}
		</RowSheet>
	);
}

/** `text` as a port: digits making 1 to 65535, else `undefined`. */
function portOf(text: string): number | undefined {
	const trimmed = text.trim();
	if (!/^[0-9]{1,5}$/.test(trimmed)) return undefined;
	const port = Number(trimmed);
	return port >= 1 && port <= 65535 ? port : undefined;
}
