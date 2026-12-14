// "Forward a port", an owner's sheet from a machine's section of the port forwards' Settings (Back closes it): the
// port, an optional name, "Anyone with the link", and Forward; a port already forwarded gets the name and switch given
// (one forward per port). Done, it closes, and the forward's row shows in the section. A modal on a desktop, a drawer
// on a phone.

import { Button, Stack } from "@earendil-works/elanor-react";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { ErrorLine, InputRow, RowList, SheetFrame, SwitchRow, useAction, useMessages } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { NAME_MAX } from "./contract.ts";
import type { Managed } from "./forwards-settings.tsx";
import { messages } from "./messages.ts";

/** The sheet forwarding a port of `machine` through `manage`. */
export function OpenSheet({
	machine,
	manage,
	onClose,
}: {
	readonly machine: MachineId;
	readonly manage: Managed;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(manage);
	const [port, setPort] = useState("");
	const [name, setName] = useState("");
	const [open, setOpen] = useState(false);
	const [invalid, setInvalid] = useState(false);
	const forward = async () => {
		const number = portOf(port);
		setInvalid(number === undefined);
		if (number === undefined) return;
		const named = name.trim().slice(0, NAME_MAX);
		const opened = await action.run((ctx) =>
			manage.open({ machine, port: number, public: open, ...(named === "" ? {} : { name: named }) }, ctx),
		);
		if (opened.kind === "done") onClose();
	};
	// Enter forwards under Forward's own guard: none while a forward is under way.
	const submit = action.pending ? undefined : forward;
	return (
		<SheetFrame onClose={onClose} title={t("forwardPort")}>
			<Stack align="stretch" data-ports-open-sheet={machine} gap="medium">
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
					<InputRow
						data={{ "data-ports-name": "" }}
						label={t("name")}
						onChange={setName}
						onSubmit={submit}
						placeholder={t("namePlaceholder")}
						value={name}
					/>
					<SwitchRow
						checked={open}
						data={{ "data-ports-open-public": "" }}
						description={t("publicHint")}
						label={t("publicLabel")}
						onChange={setOpen}
					/>
				</RowList>
				<ErrorLine text={invalid ? t("badPort") : action.error} />
				<Stack align="end">
					<Button data-ports-submit="" disabled={action.pending} onClick={forward}>
						{t("forward")}
					</Button>
				</Stack>
			</Stack>
		</SheetFrame>
	);
}

/** `text` as a port: digits making 1 to 65535, else `undefined`. */
function portOf(text: string): number | undefined {
	const trimmed = text.trim();
	if (!/^[0-9]{1,5}$/.test(trimmed)) return undefined;
	const port = Number(trimmed);
	return port >= 1 && port <= 65535 ? port : undefined;
}
