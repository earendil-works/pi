// The setup panel beside a session (the mockup's): what `configure_session` set, changed here by whoever has Configure
// on the session's agent thing (`TabsSetup`'s Edit); read-only for anyone else. Where the session sits and works are
// shown, not changed here: the agent moves its folder, and a session moves with the things layer's Move.

import { Dropdown, SegmentedControl } from "@earendil-works/elanor-react";
import { withTicks } from "@earendil-works/p4/v1";
import { CheckIcon, useAction, useHeld, useLive, useMessages, useWatch } from "@earendil-works/p4/v1/web";
import { type SetupChange, TabsSetup } from "./contract.ts";
import { messages } from "./messages.ts";
import { shortFolder } from "./session-pane.tsx";
import styles from "./tabs.module.css";
import { useTabsApp } from "./tabs-app.tsx";
import { sessionsOf } from "./tree.tsx";

/** No one to report to: the dropdown's value for `null`. */
const NOBODY = "";

/** Session `session`'s setup panel; `place` and `folder` as its header shows them. */
export function SetupPanel(props: {
	readonly session: string;
	readonly place: string;
	readonly folder: string | undefined;
}) {
	const { t } = useMessages(messages);
	const app = useTabsApp();
	const action = useAction();
	const held = useLive(useHeld(TabsSetup, { session: props.session }));
	const setup = useWatch(withTicks(held, "read")?.setup);
	const editor = withTicks(held, "edit");
	const apply = (change: SetupChange) => {
		if (editor !== undefined) action.run((ctx) => editor.configure(change, ctx));
	};
	const others = sessionsOf(app.tree).filter(({ row }) => row.id !== props.session);
	return (
		<aside aria-label={t("setup")} className={styles.setupPanel} data-roam-tabs-setup="">
			<h2 className={styles.setupTitle}>{t("setup")}</h2>
			<p className={styles.setupNote}>{t("setupNote")}</p>
			<div className={styles.field}>
				<span>{t("kind")}</span>
				<SegmentedControl.Root
					aria-label={t("kind")}
					density="compact"
					disabled={editor === undefined}
					onValueChange={(value) => {
						const [use] = value;
						if (use === "chat" || use === "work") apply({ use });
					}}
					value={[setup?.use ?? "chat"]}
				>
					<SegmentedControl.Item value="chat">{t("chat")}</SegmentedControl.Item>
					<SegmentedControl.Item value="work">{t("work")}</SegmentedControl.Item>
				</SegmentedControl.Root>
			</div>
			<div className={styles.field}>
				<span>{t("workspace")}</span>
				<span>{props.place}</span>
			</div>
			<div className={styles.field}>
				<span>{t("folder")}</span>
				<code>{props.folder === undefined ? t("noFolder") : shortFolder(props.folder)}</code>
			</div>
			{setup?.use === "work" ? (
				<div className={styles.field}>
					<span>{t("reportTo")}</span>
					<Dropdown.Root
						disabled={editor === undefined}
						// The labels `Dropdown.Value` shows for a value.
						items={[
							{ value: NOBODY, label: t("nobody") },
							...others.map(({ row }) => ({ value: row.id, label: row.name === "" ? t("newName") : row.name })),
						]}
						onValueChange={(next) => {
							if (next !== null) apply({ reportTo: next === NOBODY ? null : next });
						}}
						value={setup.reportTo ?? NOBODY}
					>
						<Dropdown.Trigger aria-label={t("reportTo")} data-roam-tabs-report-to="" density="compact">
							<Dropdown.Value />
						</Dropdown.Trigger>
						<Dropdown.Portal>
							<Dropdown.Positioner>
								<Dropdown.Popup>
									<Dropdown.List>
										<Dropdown.Item value={NOBODY}>
											{t("nobody")}
											<Dropdown.ItemIndicator>
												<CheckIcon />
											</Dropdown.ItemIndicator>
										</Dropdown.Item>
										{others.map(({ row }) => (
											<Dropdown.Item key={row.id} value={row.id}>
												{row.name === "" ? t("newName") : row.name}
												<Dropdown.ItemIndicator>
													<CheckIcon />
												</Dropdown.ItemIndicator>
											</Dropdown.Item>
										))}
									</Dropdown.List>
								</Dropdown.Popup>
							</Dropdown.Positioner>
						</Dropdown.Portal>
					</Dropdown.Root>
				</div>
			) : null}
			<div className={styles.field}>
				<span>{t("configured")}</span>
				<span>{setup?.configured === true ? t("yes") : t("notYet")}</span>
			</div>
			{action.error === undefined ? null : (
				<p className={styles.setupFailure} role="alert">
					{action.error}
				</p>
			)}
		</aside>
	);
}
