// The things plugin's web facet: the page's components behind
// `/v1/web`'s tokens (target §18, §21: Settings, an app's "can't show" screen, Share, the add dialog, the
// manage dialog, the from label, the invite dialog, the move dialog and its notice, the sheet frame, the row and
// confirm sheets, a person's details, the settings rows, the failure line, "Not available", the picker shell, the
// titles and the title row, and the views' hosts `PageView` and `HostedView`), the views of persons and groups
// (`pi.things.person`, `pi.things.group`: the person and group pages, target §10), and the cards of the agents' `open`,
// `rename` and `remove` tools. The registries these and every kind's page parts meet in are the base's
// (`src/things/page-registries.ts`).

import {
	defineFacet,
	GroupView,
	type PersonId,
	PersonView,
	type ThingId,
	Translations,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import {
	ActionRow,
	AddThing,
	AppCannotShow,
	CheckRow,
	ChoiceList,
	ChoiceRow,
	Components,
	ConfirmSheet,
	componentOf,
	ErrorLine,
	FromLabel,
	groupView,
	HereRows,
	HostedView,
	InputRow,
	Invite,
	ManageDialog,
	MoveDialog,
	MovedNotice,
	NotAvailable,
	PageView,
	PersonDetails,
	PersonName,
	PickerShell,
	PickRow,
	PrivateChoice,
	personView,
	RowHeading,
	RowList,
	RowNote,
	RowSheet,
	SearchField,
	Settings,
	Share,
	SheetFrame,
	SwitchRow,
	TextRow,
	ThingTitle,
	TitleRow,
	ValueRow,
	WorkspaceTitle,
} from "@earendil-works/p4/v1/web";
import { toolCard } from "@earendil-works/p4/v1/web/transcript";
import { AddThing as AddThingView } from "./add-thing.tsx";
import { AppCannotShowView } from "./app-cannot-show.tsx";
import { ErrorLine as ErrorLineView } from "./error-line.tsx";
import { FromLabel as FromLabelView } from "./from-label.tsx";
import { GroupScreen } from "./group-view.tsx";
import { HostedViewPart } from "./hosted-view.tsx";
import { Invite as InviteView } from "./invite-dialog.tsx";
import { ManageDialog as ManageDialogView } from "./manage-dialog.tsx";
import { MoveDialog as MoveDialogView } from "./move-dialog.tsx";
import { MovedNotice as MovedNoticeView } from "./moved-notice.tsx";
import { NotAvailable as NotAvailableView } from "./not-available.tsx";
import { OPEN_CARD } from "./open-card.tsx";
import { OPEN_TOOL } from "./open-shown.ts";
import { page } from "./page-messages.ts";
import { PageViewPart } from "./page-view.tsx";
import { PersonDetails as PersonDetailsView, PersonName as PersonNameView } from "./person-details.tsx";
import { PersonScreen } from "./person-view.tsx";
import { PickerShell as PickerShellView } from "./picker-shell.tsx";
import { PrivateChoice as PrivateChoiceView } from "./private-choice.tsx";
import { REMOVE_CARD, REMOVE_TOOL } from "./remove-card.ts";
import { RENAME_CARD, RENAME_TOOL } from "./rename-card.ts";
import { ConfirmSheet as ConfirmSheetView, RowSheetView } from "./row-sheet.tsx";
import * as rows from "./rows.tsx";
import { Settings as SettingsView } from "./settings-view.tsx";
import { ShareRows } from "./share-rows.tsx";
import { FramedSheet } from "./sheet-frame.tsx";
import { ThingTitle as ThingTitleView, WorkspaceTitle as WorkspaceTitleView } from "./thing-title.tsx";
import { TitleRow as TitleRowView } from "./title-row.tsx";
import { HereRowsView } from "./workspace-settings.tsx";

export default defineFacet((_host, self) => {
	// Its pages' own texts; the things layer's are the base's.
	self.contribute(Translations, page.translations);
	self.contribute(Components, [
		componentOf(SheetFrame, FramedSheet),
		componentOf(RowSheet, RowSheetView),
		componentOf(ConfirmSheet, ConfirmSheetView),
		componentOf(Settings, SettingsView),
		componentOf(AppCannotShow, AppCannotShowView),
		componentOf(AddThing, AddThingView),
		componentOf(PrivateChoice, PrivateChoiceView),
		componentOf(ManageDialog, ManageDialogView),
		componentOf(FromLabel, FromLabelView),
		// One Share: the Settings faces' rows, in the sheet every other way in opens.
		componentOf(Share, ShareSheetRows),
		componentOf(Invite, InviteView),
		componentOf(PersonDetails, PersonDetailsView),
		componentOf(PersonName, PersonNameView),
		componentOf(MoveDialog, MoveDialogView),
		componentOf(MovedNotice, MovedNoticeView),
		componentOf(HostedView, HostedViewPart),
		componentOf(HereRows, HereRowsView),
		componentOf(PageView, PageViewPart),
		componentOf(ErrorLine, ErrorLineView),
		componentOf(NotAvailable, NotAvailableView),
		componentOf(PickerShell, PickerShellView),
		componentOf(ThingTitle, ThingTitleView),
		componentOf(WorkspaceTitle, WorkspaceTitleView),
		componentOf(TitleRow, TitleRowView),
		componentOf(RowList, rows.RowList),
		componentOf(RowHeading, rows.RowHeading),
		componentOf(RowNote, rows.RowNote),
		componentOf(SwitchRow, rows.SwitchRow),
		componentOf(CheckRow, rows.CheckRow),
		componentOf(ValueRow, rows.ValueRow),
		componentOf(PickRow, rows.PickRow),
		componentOf(InputRow, rows.InputRow),
		componentOf(TextRow, rows.TextRow),
		componentOf(ActionRow, rows.ActionRow),
		componentOf(ChoiceList, rows.ChoiceList),
		componentOf(ChoiceRow, rows.ChoiceRow),
		componentOf(SearchField, rows.SearchField),
	]);
	personView(self, { view: PersonView, title: page.message("personView"), View: PersonScreen });
	groupView(self, { view: GroupView, title: page.message("groupView"), View: GroupScreen });
	toolCard(self, OPEN_TOOL, OPEN_CARD);
	toolCard(self, RENAME_TOOL, RENAME_CARD);
	toolCard(self, REMOVE_TOOL, REMOVE_CARD);
});

/** `Share`: the Settings faces' Share rows, without their heading (the sheet that shows them is titled Share). */
function ShareSheetRows({
	workspace,
	thing,
	here,
}: {
	readonly workspace: WorkspaceId;
	readonly thing?: ThingId;
	readonly here?: ReadonlySet<PersonId>;
}) {
	return <ShareRows headed={false} here={here} thing={thing} workspace={workspace} />;
}
