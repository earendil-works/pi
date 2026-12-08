// The confirm the rail's menu opens (Remove), a sheet (`useDialog`: Back closes it first; a modal on a desktop, a
// drawer on a phone, `SheetFrame`). It ends with its caller's call; a refusal shows as the server words it, the sheet
// staying open.

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/p4/v1";
import { SheetFrame, useAction, useDialog, useMessages } from "@earendil-works/p4/v1/web";
import type { ReactNode } from "react";
import { messages } from "./messages.ts";
import styles from "./rail.module.css";

/**
 * A confirm (Remove, Use the one above again): `text`, what goes in words (no counts), then `confirm` and Cancel; the
 * sheet closes once `onConfirm` is done; a refusal shows as the server words it.
 */
export function ConfirmDialog({
	title,
	text,
	confirm,
	onConfirm,
	onClose,
}: {
	readonly title: string;
	readonly text: ReactNode;
	readonly confirm: string;
	readonly onConfirm: (ctx: Context) => Promise<unknown>;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const { sheet, open } = useDialog(onClose);
	const action = useAction();
	if (!open) return null;
	return (
		<SheetFrame onClose={sheet.close} title={title}>
			<Stack data-coding-confirm="" gap="medium">
				<div>{text}</div>
				{action.error === undefined ? null : <Text role="alert">{action.error}</Text>}
				<Stack direction="row" gap="small">
					<Button
						className={styles.touch}
						data-coding-confirm-yes=""
						disabled={action.pending}
						onClick={() =>
							action.run(async (ctx) => {
								await onConfirm(ctx);
								sheet.close();
							})
						}
						semantic="negative"
					>
						{confirm}
					</Button>
					<Button className={styles.touch} hierarchy="secondary" onClick={sheet.close}>
						{t("cancel")}
					</Button>
				</Stack>
			</Stack>
		</SheetFrame>
	);
}
