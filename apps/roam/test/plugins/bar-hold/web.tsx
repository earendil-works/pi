// A page hold with a compact title-bar link on every page, for the frame and shared phone bar tests; and the app
// `roam-test-bar-hold.close` (not listed): the chrome around it, no rail, and in the title bar a Close link with its icon
// to Home (`data-bar-close`), a page item wider than the hold's that grows with the text size, for the bar's fold.

import { ButtonLink } from "@earendil-works/elanor-react";
import { defineFacet, plugin, Translations } from "@earendil-works/pi-roam/v1";
import {
	appView,
	CloseIcon,
	FolderIcon,
	homePath,
	pageHold,
	type RouteShape,
	useLinkHref,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";

/** The maker of the plugin's names. */
const barHoldPlugin = plugin("roam-test-bar-hold");

/** The app's title and its link's words. */
const messages = barHoldPlugin.messages({ en: { app: "Bar close", close: "Close" } });

/** The app's piece: none. */
const NO_PIECE: RouteShape<undefined> = {
	parse: (segments) => (segments.length === 0 ? { value: undefined, inner: [] } : undefined),
	format: () => [],
};

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	pageHold(self, BarHold);
	appView(self, {
		id: barHoldPlugin.app("close"),
		title: messages.message("app"),
		icon: FolderIcon,
		component: CloseApp,
		route: NO_PIECE,
		listed: false,
	});
});

/** The control, in the bar wherever the page is. */
function BarHold() {
	const href = useLinkHref();
	return (
		<TitleBarItem>
			<ButtonLink data-bar-hold="" density="compact" hierarchy="tertiary" href={href(homePath([]))}>
				Aa
			</ButtonLink>
		</TitleBarItem>
	);
}

/** The app: its Close link in the title bar, and an empty page. */
function CloseApp() {
	const { t } = useMessages(messages);
	const href = useLinkHref();
	return (
		<>
			<TitleBarItem>
				<ButtonLink data-bar-close="" hierarchy="tertiary" href={href(homePath([]))} iconStart={<CloseIcon />}>
					{t("close")}
				</ButtonLink>
			</TitleBarItem>
			<main data-bar-close-app="" />
		</>
	);
}
