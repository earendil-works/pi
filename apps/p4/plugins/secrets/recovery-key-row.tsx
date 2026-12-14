// The owner's recovery key row (`RecoveryKeyRow`): "Recovery key" in Settings' This Pi (`PiSettings`) and beside the
// backup's notice; tapping it opens a sheet that reads the key from the server (`VaultRecovery.recoveryKey`) as it
// opens, shows it grouped for reading with Copy, and says why to keep it. The key is kept in the sheet only while it
// shows, never in state the page holds.

import { CopyButton, Stack, Text } from "@earendil-works/elanor-react";
import {
	ErrorLine,
	SheetFrame,
	useAction,
	useHeld,
	useMe,
	useMessages,
	useSheet,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { useEffect, useState } from "react";
import { VaultRecovery } from "./contract.ts";
import { messages } from "./messages.ts";

/** The row, for Pi's owner; nothing for anyone else. */
export function RecoveryKeyRowPart() {
	const { t } = useMessages(messages);
	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	const sheet = useSheet();
	if (!owner) return null;
	return (
		<>
			<ValueRow
				data={{ "data-secrets-recovery-key-row": "" }}
				label={t("recoveryKey")}
				onChoose={() => sheet.open(SHEET)}
				value={t("recoveryKeyShow")}
			/>
			{sheet.isOpen(SHEET) ? (
				<SheetFrame onClose={sheet.close} title={t("recoveryKey")}>
					<RecoveryKeyShown />
				</SheetFrame>
			) : null}
		</>
	);
}

/** The row's sheet. */
const SHEET = "recovery-key";

/** The owner's object holds no state the sheet reads: its call is the key. */
const NO_READ = [] as const;

/** The key, read once as the sheet opens, with Copy and why to keep it. */
function RecoveryKeyShown() {
	const { t } = useMessages(messages);
	const hold = useHeld(VaultRecovery, {}, NO_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	const { run } = action;
	const [key, setKey] = useState<string>();
	useEffect(() => {
		if (held === undefined) return;
		void run((ctx) => held.plain.recoveryKey({}, ctx)).then((read) => {
			if (read.kind === "done") setKey(read.value);
		});
	}, [held, run]);
	return (
		<Stack gap="medium">
			<Text>{t("recoveryKeyWhy")}</Text>
			{key === undefined ? null : (
				<Stack align="start" direction="row" gap="small">
					<code data-secrets-recovery-key="">{key}</code>
					<CopyButton aria-label={t("recoveryKeyCopy")} copiedLabel={t("recoveryKeyCopied")} value={key} />
				</Stack>
			)}
			<ErrorLine text={action.error} />
		</Stack>
	);
}
