// The section of the person's own modal route that puts Pi on the device they hold: "Add to home screen" on a phone,
// "Open Pi as an app" on a computer. On an iPhone it is the sign-in plugin's (`AddToHomeScreen`), as an icon there
// has to sign in by itself. Elsewhere the app shares the browser's storage and with it the sign-in: a button opens the
// browser's own prompt while it offers one, else a line says where its menu has it. Once the prompt closed the button is
// gone: the focus goes to the section's heading, and that Pi is there now is said.

import { announce, Button } from "@earendil-works/elanor-react";
import { ErrorLine, RowNote, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { AddToHomeScreen } from "@earendil-works/pi-roam/v1/web/sign-in";
import { type RefObject, useState } from "react";
import { useInstallPrompt } from "./install-prompt.ts";
import sections from "./me-sections.module.css";
import styles from "./me-this-device.module.css";
import { messages } from "./messages.ts";
import { type DeviceWay, isPhoneWay } from "./this-device.ts";

/** The section for a device of `way` (see the file's head); `heading` the section's. */
export function ThisDevice({
	way,
	heading,
}: {
	readonly way: DeviceWay;
	readonly heading: RefObject<HTMLElement | null>;
}) {
	return (
		<div className={sections.body} data-this-device={way}>
			{way === "iphone" ? <AddToHomeScreen /> : <ByBrowser heading={heading} way={way} />}
		</div>
	);
}

/** The browser's menu, by its way: where it makes an app of the page. */
const MENUS = { android: "androidMenu", chrome: "chromeMenu", edge: "edgeMenu" } as const;

function ByBrowser({
	way,
	heading,
}: {
	readonly way: Exclude<DeviceWay, "iphone">;
	readonly heading: RefObject<HTMLElement | null>;
}) {
	const { t } = useMessages(messages);
	const prompt = useInstallPrompt();
	const action = useAction();
	const [isDone, setDone] = useState(false);
	const isPhone = isPhoneWay(way);
	const done = t(isPhone ? "isOnHome" : "isApp");
	if (isDone) return <RowNote data={{ "data-this-device-done": "" }}>{done}</RowNote>;
	return (
		<>
			<RowNote>{t(isPhone ? "toHomeScreenLine" : "asAppLine")}</RowNote>
			{prompt === undefined ? (
				<RowNote data={{ "data-this-device-menu": "" }}>{t(MENUS[way])}</RowNote>
			) : (
				<Button
					className={styles.add}
					data-this-device-add=""
					hierarchy="secondary"
					onClick={() =>
						void action.run(async () => {
							const isTaken = await prompt();
							if (isTaken) setDone(true);
							const target = heading.current;
							// Gone with the settings, closed while the prompt was open.
							if (target === null) return;
							target.focus();
							if (isTaken) announce(done, target);
						})
					}
					pending={action.pending}
				>
					{t(isPhone ? "toHomeScreen" : "asApp")}
				</Button>
			)}
			<ErrorLine text={action.error} />
		</>
	);
}
