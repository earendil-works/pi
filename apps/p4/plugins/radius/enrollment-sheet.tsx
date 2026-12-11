// "Add a machine", the owner's sheet from the Radius thing's Settings (Back closes it): a new enrollment code with its
// expiry and the commands that install pi-env's agent with it (macOS and Linux, Windows), each with its copy button beside
// its label, and "New code"; once the agent runs, the sync adds the machine to Pi. A modal on a desktop, a drawer on a
// phone.

import { Button, CodeSnippet, CopyButton, Stack, Text } from "@earendil-works/elanor-react";
import { formatTime } from "@earendil-works/p4/v1";
import { ErrorLine, SheetFrame, useMessages } from "@earendil-works/p4/v1/web";
import type { Enrollment } from "./contract.ts";
import { messages } from "./messages.ts";

/** What the sheet shows: the code once it came, whether one is being asked for, why the last ask failed. */
export type EnrollmentSheetProps = {
	readonly enrollment: Enrollment | undefined;
	readonly pending: boolean;
	readonly error: string | undefined;
	readonly onNewCode: () => void;
	readonly onClose: () => void;
};

/** The sheet: see the file's head. */
export function EnrollmentSheet({ enrollment, pending, error, onNewCode, onClose }: EnrollmentSheetProps) {
	const { t } = useMessages(messages);
	return (
		<SheetFrame onClose={onClose} title={t("addMachine")}>
			<Stack data-radius-enrollment={enrollment === undefined ? "asking" : "shown"} align="stretch" gap="medium">
				<Text>{t("addHint")}</Text>
				{enrollment === undefined ? (
					pending ? (
						<Text role="status">{t("asking")}</Text>
					) : null
				) : (
					<Commands enrollment={enrollment} />
				)}
				<ErrorLine text={error} />
				<Stack align="start">
					<Button data-radius-new-code disabled={pending} hierarchy="secondary" onClick={onNewCode}>
						{t("newCode")}
					</Button>
				</Stack>
			</Stack>
		</SheetFrame>
	);
}

/** An enrollment code's install commands, each with its copy button, and the code's expiry. */
function Commands({ enrollment }: { readonly enrollment: Enrollment }) {
	const { t } = useMessages(messages);
	const commands = [
		{ label: t("shell"), command: enrollment.install.sh, data: "sh" },
		{ label: t("powershell"), command: enrollment.install.ps1, data: "ps1" },
	];
	return (
		<>
			{commands.map(({ label, command, data }) => (
				<Stack align="stretch" data-radius-install={data} gap="xxSmall" key={data}>
					<Stack align="center" direction="row" gap="small">
						<Text>{label}</Text>
						{/* Beside the label, not in the snippet's actions: those show only on hover, never on a phone. */}
						<CopyButton aria-label={t("copyCommand")} copiedLabel={t("copied")} value={command}>
							{t("copy")}
						</CopyButton>
					</Stack>
					<CodeSnippet>{command}</CodeSnippet>
				</Stack>
			))}
			<Text>{t("expires", formatTime(enrollment.expiresAt))}</Text>
		</>
	);
}
