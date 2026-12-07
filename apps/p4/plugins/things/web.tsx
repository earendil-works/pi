// The things plugin's web facet: its page registries and texts (`page-registries.ts`), the page's components behind
// `/v1/web`'s tokens (target §18, §21: Settings, What is here, Who is here, the add dialog, the manage dialog, the from
// label, the Settings button, Share, the invite dialog, the move dialog and its notice, the sheet frame, a person's
// details, and the views' hosts `PageView` and `HostedView`), the views of persons and groups
// (`p4.things.person`, `p4.things.group`: the person and group pages, target §10), and
// two page holds: the install's default app (`DefaultApp`) held for the page's life, so home reads it without a fetch,
// and the page's view host bound to what the page shows (`PageHostBinding`).

import { DefaultApp, defineFacet } from "@earendil-works/p4/v1";
// `PageHostBinding` through `/v1/web`, not by path: the page's one view host, which every part's `useViewHost` reaches.
import {
	Components,
	componentOf,
	groupView,
	PageHostBinding,
	pageHold,
	personView,
	useHeld,
} from "@earendil-works/p4/v1/web";
import { AddThing as AddThingView } from "./add-thing.tsx";
import { GroupView, PersonView } from "./contract.ts";
import {
	AddThing,
	FromLabel,
	HostedView,
	Invite,
	ManageDialog,
	MoveDialog,
	MovedNotice,
	NewButton,
	PageView,
	PersonDetails,
	PrivateChoice,
	Settings,
	SettingsButton,
	ShareAndTicks,
	SheetFrame,
	WhatIsHere,
	WhoIsHere,
} from "./contract.web.ts";
import { FromLabel as FromLabelView } from "./from-label.tsx";
import { GroupScreen } from "./group-view.tsx";
import { HostedViewPart } from "./hosted-view.tsx";
import { Invite as InviteView } from "./invite-dialog.tsx";
import { ManageDialog as ManageDialogView } from "./manage-dialog.tsx";
import { MoveDialog as MoveDialogView } from "./move-dialog.tsx";
import { MovedNotice as MovedNoticeView } from "./moved-notice.tsx";
import { NewButton as NewButtonView } from "./new-button.tsx";
import { page } from "./page-messages.ts";
import { servePageRegistries } from "./page-registries.ts";
import { PageViewPart } from "./page-view.tsx";
import { PersonDetails as PersonDetailsView } from "./person-details.tsx";
import { PersonScreen } from "./person-view.tsx";
import { PlainMake } from "./plain-make.tsx";
import { PrivateChoice as PrivateChoiceView } from "./private-choice.tsx";
import { SettingsButton as SettingsButtonView } from "./settings-button.tsx";
import { Settings as SettingsView } from "./settings-view.tsx";
import { ShareAndTicks as ShareAndTicksView } from "./share-and-ticks.tsx";
import { FramedSheet } from "./sheet-frame.tsx";
import { WhatIsHere as WhatIsHereView } from "./what-is-here.tsx";
import { WhoIsHere as WhoIsHereView } from "./who-is-here.tsx";

export default defineFacet((host, self) => {
	servePageRegistries(host, self, PlainMake);
	self.contribute(Components, [
		componentOf(SheetFrame, FramedSheet),
		componentOf(Settings, SettingsView),
		componentOf(WhatIsHere, WhatIsHereView),
		componentOf(WhoIsHere, WhoIsHereView),
		componentOf(AddThing, AddThingView),
		componentOf(NewButton, NewButtonView),
		componentOf(PrivateChoice, PrivateChoiceView),
		componentOf(ManageDialog, ManageDialogView),
		componentOf(FromLabel, FromLabelView),
		componentOf(SettingsButton, SettingsButtonView),
		componentOf(ShareAndTicks, ShareAndTicksView),
		componentOf(Invite, InviteView),
		componentOf(PersonDetails, PersonDetailsView),
		componentOf(MoveDialog, MoveDialogView),
		componentOf(MovedNotice, MovedNoticeView),
		componentOf(HostedView, HostedViewPart),
		componentOf(PageView, PageViewPart),
	]);
	personView(self, { view: PersonView, title: page.message("personView"), View: PersonScreen });
	groupView(self, { view: GroupView, title: page.message("groupView"), View: GroupScreen });
	pageHold(self, DefaultAppHold);
	pageHold(self, PageHostBinding);
});

/** The install's default app, held for the page's life (home's pick, the switcher's owner item). */
function DefaultAppHold() {
	useHeld(DefaultApp, {});
	return null;
}
