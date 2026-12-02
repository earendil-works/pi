// The things plugin's web facet: its page registries and texts (`page-registries.ts`), the page's components behind
// `/v1/web`'s tokens (target §18, §21: Settings, What is here, Who is here, the add dialog, the manage dialog, the from
// label, the Settings button, Who may, the invite dialog, the sheet frame, and the views' hosts `PageView` and
// `HostedView`), and the install's default home view (`HomeDefault`) held for the page's life, so `/` reads it without
// a fetch.

import { defineFacet, HomeDefault } from "@earendil-works/p4/v1";
import { Components, componentOf, pageHold, useHeld } from "@earendil-works/p4/v1/web";
import { AddThing as AddThingView } from "./add-thing.tsx";
import {
	AddThing,
	FromLabel,
	HostedView,
	Invite,
	ManageDialog,
	PageView,
	Settings,
	SettingsButton,
	ShareAndTicks,
	SheetFrame,
	WhatIsHere,
	WhoIsHere,
} from "./contract.web.ts";
import { FromLabel as FromLabelView } from "./from-label.tsx";
import { HostedViewPart } from "./hosted-view.tsx";
import { Invite as InviteView } from "./invite-dialog.tsx";
import { ManageDialog as ManageDialogView } from "./manage-dialog.tsx";
import { servePageRegistries } from "./page-registries.ts";
import { PageViewPart } from "./page-view.tsx";
import { SettingsButton as SettingsButtonView } from "./settings-button.tsx";
import { Settings as SettingsView } from "./settings-view.tsx";
import { ShareAndTicks as ShareAndTicksView } from "./share-and-ticks.tsx";
import { FramedSheet } from "./sheet-frame.tsx";
import { WhatIsHere as WhatIsHereView } from "./what-is-here.tsx";
import { WhoIsHere as WhoIsHereView } from "./who-is-here.tsx";

export default defineFacet((host, self) => {
	servePageRegistries(host, self);
	self.contribute(Components, [
		componentOf(SheetFrame, FramedSheet),
		componentOf(Settings, SettingsView),
		componentOf(WhatIsHere, WhatIsHereView),
		componentOf(WhoIsHere, WhoIsHereView),
		componentOf(AddThing, AddThingView),
		componentOf(ManageDialog, ManageDialogView),
		componentOf(FromLabel, FromLabelView),
		componentOf(SettingsButton, SettingsButtonView),
		componentOf(ShareAndTicks, ShareAndTicksView),
		componentOf(Invite, InviteView),
		componentOf(HostedView, HostedViewPart),
		componentOf(PageView, PageViewPart),
	]);
	pageHold(self, HomeDefaultHold);
});

/** The install's default home view, held for the page's life (the view order at home, the View menu's owner item). */
function HomeDefaultHold() {
	useHeld(HomeDefault, {});
	return null;
}
