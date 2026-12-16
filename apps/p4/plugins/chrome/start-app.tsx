// The current Pi's shared Start app setting, offered in Preferences to its owners.

import { DefaultApp, type ViewId } from "@earendil-works/p4/v1";
import {
	Apps,
	ErrorLine,
	RowHeading,
	useHeld,
	useMe,
	useMessages,
	useMessageText,
	useRegistry,
} from "@earendil-works/p4/v1/web";
import { PreferenceChoice } from "@earendil-works/p4/v1/web/preferences";
import styles from "./me-sections.module.css";
import { messages } from "./messages.ts";
import { SettingRow, SettingRows } from "./setting-row.tsx";

/** The current Pi's Start app row, only while the person has its live set tick. */
export function StartAppPreference() {
	const me = useMe();
	const hold = useHeld(DefaultApp, me?.kind === "person" && me.owner ? {} : undefined, APP);
	const apps = useRegistry(Apps);
	const { t } = useMessages(messages);
	const text = useMessageText();
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (hold.kind !== "ready") return null;
	const current = hold.held.data.app;
	const setter = hold.held.can.set;
	if (setter === undefined) return null;
	const options = [...(apps?.byId.values() ?? [])]
		.filter(({ value }) => value.listed)
		.map(({ value }) => ({ value: value.id, label: text(value.title) }));
	return (
		<section className={styles.group}>
			<RowHeading>{t("thisPi")}</RowHeading>
			<SettingRows>
				<SettingRow description={t("startAppLine")} label={t("startApp")}>
					{(named) => (
						<PreferenceChoice<ViewId>
							data={{ "data-start-app": "" }}
							onPick={async (app, ctx) => {
								await setter.setApp({ app }, ctx);
							}}
							options={options}
							placeholder={t("chooseStartApp")}
							value={options.find(({ value }) => value === current)?.value ?? null}
							{...named}
						/>
					)}
				</SettingRow>
			</SettingRows>
		</section>
	);
}

/** The setting's single value on the current Pi. */
const APP = ["app"] as const;
