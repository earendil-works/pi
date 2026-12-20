// The public address's Settings part: what its host names do, a row per host name (its ✎ opens a sheet changing it,
// its ✕ asks before removing it), a row adding one, then the host names other plugins allow (else that no other name is
// answered). Changing or removing the page's own host name warns that the page stops working. A reader sees the names
// and no controls. Last, for everyone, the sign-in plugin's "Sign in another device": a one-time link at the address
// set here, for whoever came to sign in from elsewhere (without this plugin's own offer of a host name, which leads
// here).

import { IconButton, Stack } from "@earendil-works/elanor-react";
import {
	AddIcon,
	CloseIcon,
	ConfirmPopover,
	ConfirmSheet,
	EditIcon,
	ErrorLine,
	InputRow,
	PublicIcon,
	RowHeading,
	RowList,
	RowNote,
	type ThingSettingsProps,
	useAction,
	useMessages,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { SignInAnotherDevice } from "@earendil-works/p4/v1/web/sign-in";
import { useState } from "react";
import { InAddressSettings } from "./address-parts.tsx";
import type { PublicAddressKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { hostOf } from "./own.ts";

/** What the part reads: its registration's `read` (`web.tsx`). */
export const SETTINGS_READ = ["hosts", "others"] as const;

/** The public address's host names, changed in place where Edit is granted (and the part not shown read only). */
export function AddressSettings({
	held,
	readOnly,
}: ThingSettingsProps<typeof PublicAddressKind, typeof SETTINGS_READ>) {
	const { hosts, others } = held.data;
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	const { t } = useMessages(messages);
	const [draft, setDraft] = useState("");
	const [problem, setProblem] = useState<string>();
	// The host name the sheet changes, and what is typed there.
	const [changing, setChanging] = useState<string>();
	const [changed, setChanged] = useState("");
	const here = window.location.host.toLowerCase();
	const add = async () => {
		if (edit === undefined || draft.trim() === "") return;
		const host = hostOf(draft);
		if (host === undefined) return setProblem(t("notHost"));
		if (hosts.includes(host)) return setProblem(t("already"));
		setProblem(undefined);
		const result = await action.run((ctx) => edit.change({ add: [host] }, ctx));
		if (result.kind === "done") setDraft("");
	};
	return (
		<Stack align="stretch" gap="small" data-public-address="">
			<RowNote>{t("help")}</RowNote>
			<RowHeading>{t("hosts")}</RowHeading>
			{hosts.length === 0 ? <RowNote>{t("none")}</RowNote> : null}
			<RowList>
				{hosts.map((host) => (
					<ValueRow
						key={host}
						data={{ "data-public-address-host": host }}
						Icon={PublicIcon}
						label={host}
						description={host === here ? t("current") : undefined}
						control={
							edit === undefined ? undefined : (
								<Stack direction="row" gap="xxSmall">
									<IconButton
										aria-label={t("change", host)}
										data-public-address-change-open={host}
										onClick={() => {
											setChanging(host);
											setChanged(host);
										}}
									>
										<EditIcon />
									</IconButton>
									<ConfirmPopover
										data={{ "data-public-address-remove": host }}
										trigger={
											<IconButton aria-label={t("remove", host)}>
												<CloseIcon />
											</IconButton>
										}
										title={t("removeTitle", host)}
										text={host === here ? t("removeHere") : t("removeText")}
										act={t("removeAct")}
										onConfirm={async (ctx) => {
											await edit.change({ remove: [host] }, ctx);
										}}
									/>
								</Stack>
							)
						}
					/>
				))}
				{edit === undefined ? null : (
					<InputRow
						data={{ "data-public-address-new": "" }}
						label={t("add")}
						placeholder="p4.example.com"
						value={draft}
						onChange={(value) => {
							setDraft(value);
							setProblem(undefined);
						}}
						onSubmit={() => void add()}
						end={
							<IconButton
								aria-label={t("add")}
								disabled={draft.trim() === "" || action.pending}
								onClick={() => void add()}
							>
								<AddIcon />
							</IconButton>
						}
					/>
				)}
			</RowList>
			<ErrorLine text={problem ?? action.error} />
			<RowNote>{others.length === 0 ? t("onlyLocal") : t("others", others.join(", "))}</RowNote>
			<RowHeading>{t("signInElsewhere")}</RowHeading>
			{/* Its offer of a host name would lead here: these Settings leave it out. */}
			<InAddressSettings.Provider value={true}>
				<SignInAnotherDevice />
			</InAddressSettings.Provider>
			{edit === undefined || changing === undefined ? null : (
				<ConfirmSheet
					data={{ "data-public-address-change": changing }}
					title={t("editTitle")}
					text={changing === here ? t("editHere") : t("editText")}
					act={t("save")}
					danger={changing === here}
					onClose={() => setChanging(undefined)}
					onConfirm={async (ctx) => {
						const host = hostOf(changed);
						if (host === undefined) throw new Error(t("notHost"));
						if (host === changing) return;
						if (hosts.includes(host)) throw new Error(t("already"));
						await edit.change({ remove: [changing], add: [host] }, ctx);
					}}
				>
					<RowList>
						<InputRow
							data={{ "data-public-address-changed": "" }}
							label={t("hostName")}
							placeholder="p4.example.com"
							value={changed}
							onChange={setChanged}
							autoFocus
						/>
					</RowList>
				</ConfirmSheet>
			)}
		</Stack>
	);
}
