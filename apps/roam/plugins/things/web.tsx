// The things plugin's web facet: the page's components behind `/v1/web`'s tokens (target §18, §21) and the views of
// persons and groups (target §10).

import {
	defineFacet,
	GroupView,
	PersonView,
	PublicBase,
	Question,
	type RequestId,
	Translations,
} from "@earendil-works/pi-roam/v1";
import {
	ActionRow,
	AddThing,
	AppCannotShow,
	ChatBubbleIcon,
	CheckRow,
	ChoiceForm,
	ChoiceRow,
	Components,
	ConfirmPopover,
	ConfirmSheet,
	componentOf,
	ErrorLine,
	groupView,
	HereRows,
	HostedView,
	InputRow,
	Invite,
	ManageDialog,
	MoveDialog,
	NotAvailable,
	PageView,
	PersonAddIcon,
	PersonDetails,
	PickerShell,
	PickRow,
	PrivateChoice,
	pageHold,
	personView,
	RequestCard,
	RequestSheet,
	RowHeading,
	RowList,
	RowNote,
	RowSheet,
	requestForm,
	SearchField,
	Settings,
	ShapesIcon,
	Share,
	SheetFrame,
	SwitchRow,
	TextRow,
	TitleRow,
	useHeld,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import {
	AskElevation,
	AskRole,
	FromLabel,
	PersonName,
	ThingRequestAnswer,
	ThingRequestForm,
} from "@earendil-works/pi-roam/v1/web/kit";
import { type ComponentProps, useState } from "react";
import { AddThing as AddThingView } from "./add-thing.tsx";
import { AppCannotShowView } from "./app-cannot-show.tsx";
import { ConfirmPopover as ConfirmPopoverView } from "./confirm-popover.tsx";
import {
	PublicAddressPartsAt,
	QrCode,
	RequestBrowser,
	SettingsDetailSheet,
	TargetCommands,
	ThingSettingsPane,
	TitledPage,
	WorkspaceSettingsPane,
} from "./contract.web.ts";
import { ErrorLine as ErrorLineView } from "./error-line.tsx";
import { FromLabel as FromLabelView } from "./from-label.tsx";
import { GroupScreen } from "./group-view.tsx";
import { HostedViewPart } from "./hosted-view.tsx";
import { Invite as InviteView } from "./invite-dialog.tsx";
import { ManageDialog as ManageDialogView } from "./manage-dialog.tsx";
import { MoveDialog as MoveDialogView } from "./move-dialog.tsx";
import { NotAvailable as NotAvailableView } from "./not-available.tsx";
import { page } from "./page-messages.ts";
import { PageViewPart } from "./page-view.tsx";
import { PersonDetails as PersonDetailsView, PersonName as PersonNameView } from "./person-details.tsx";
import { PersonScreen } from "./person-view.tsx";
import { PickerShell as PickerShellView } from "./picker-shell.tsx";
import { PrivateChoice as PrivateChoiceView } from "./private-choice.tsx";
import { composePublicAddressParts, PublicAddressParts, PublicAddressPartsView } from "./public-address-parts.ts";
import { QrImage } from "./qr-image.tsx";
import { QuestionDrafts, QuestionForm } from "./question-form.tsx";
import { ElevationDescription, ElevationForm, MakeDescription, MakeForm, RoleDescription } from "./request-actions.tsx";
import { ChoiceFormView, RequestCardView, RequestSheetView } from "./request-card.tsx";
import { ConfirmSheet as ConfirmSheetView, RowSheetView } from "./row-sheet.tsx";
import * as rows from "./rows.tsx";
import { Settings as SettingsView } from "./settings-view.tsx";
import { composeShareParts, ShareParts } from "./share-parts.ts";
import { ShareRows } from "./share-rows.tsx";
import { FramedSheet, RequestFrame, SettingsDetailFrame } from "./sheet-frame.tsx";
import { TargetCommandsView, targetCommands } from "./target-commands.tsx";
import { ThingSettingsPaneView } from "./thing-settings.tsx";
import { TitleRow as TitleRowView } from "./title-row.tsx";
import { TitledPageView } from "./titled-page.tsx";
import { HereRowsView, WorkspaceSettingsPaneView } from "./workspace-settings.tsx";

export default defineFacet((host, self) => {
	host.serve(PublicAddressParts, { compose: composePublicAddressParts });
	host.serve(ShareParts, { compose: composeShareParts });
	// Its pages' own texts; the things layer's are the base's.
	self.contribute(Translations, page.translations);
	self.contribute(Components, [
		componentOf(ChoiceForm, ChoiceFormView),
		componentOf(RequestCard, RequestCardView),
		componentOf(RequestSheet, RequestSheetView),
		componentOf(SheetFrame, FramedSheet),
		componentOf(SettingsDetailSheet, SettingsDetailFrame),
		componentOf(RequestBrowser, RequestBrowserView),
		componentOf(RowSheet, RowSheetView),
		componentOf(ConfirmSheet, ConfirmSheetView),
		componentOf(ConfirmPopover, ConfirmPopoverView),
		componentOf(Settings, SettingsView),
		componentOf(TitledPage, TitledPageView),
		componentOf(WorkspaceSettingsPane, WorkspaceSettingsPaneView),
		componentOf(ThingSettingsPane, ThingSettingsPaneView),
		componentOf(AppCannotShow, AppCannotShowView),
		componentOf(AddThing, AddThingView),
		componentOf(PrivateChoice, PrivateChoiceView),
		componentOf(ManageDialog, ManageDialogView),
		componentOf(QrCode, QrImage),
		componentOf(PublicAddressPartsAt, PublicAddressPartsView),
		componentOf(FromLabel, FromLabelView),
		// One Share: the Settings faces' rows, in the sheet every other way in opens.
		componentOf(Share, ShareSheetRows),
		componentOf(Invite, InviteView),
		componentOf(PersonDetails, PersonDetailsView),
		componentOf(PersonName, PersonNameView),
		componentOf(MoveDialog, MoveDialogView),
		componentOf(HostedView, HostedViewPart),
		componentOf(HereRows, HereRowsView),
		componentOf(PageView, PageViewPart),
		componentOf(ErrorLine, ErrorLineView),
		componentOf(NotAvailable, NotAvailableView),
		componentOf(PickerShell, PickerShellView),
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
		componentOf(ChoiceRow, rows.ChoiceRow),
		componentOf(SearchField, rows.SearchField),
		componentOf(TargetCommands, TargetCommandsView),
	]);
	personView(self, { id: PersonView, title: page.message("personView"), component: PersonScreen });
	groupView(self, { id: GroupView, title: page.message("groupView"), component: GroupScreen });
	pageHold(self, PublicBaseHold);
	targetCommands(self);
	requestForm(self, Question, QuestionForm, {
		title: page.message("questionCard"),
		icon: ChatBubbleIcon,
		keepDraft: true,
	});
	requestForm(self, AskElevation, ElevationForm, {
		title: page.message("requestElevationLabel"),
		description: ElevationDescription,
		icon: PersonAddIcon,
		keepDraft: true,
	});
	// The Role asks elevations replaced, all settled: kept so their old rows read.
	requestForm(self, AskRole, NoForm, {
		title: page.message("roleLabel"),
		description: RoleDescription,
		icon: PersonAddIcon,
	});
	// The Make call takes the kind's input. Only its name and kind survive in the stored answer.
	requestForm(self, { ...ThingRequestForm, answer: ThingRequestAnswer }, MakeForm, {
		title: page.message("make"),
		description: MakeDescription,
		icon: ShapesIcon,
		keepDraft: true,
	});
});

/** Keep unsent Question answers while browsing the requests, without holding the other requests or their forms. */
function RequestBrowserView(props: ComponentProps<typeof RequestBrowser>) {
	const [drafts] = useState(() => new Map<RequestId, string>());
	return (
		<QuestionDrafts.Provider value={drafts}>
			<RequestFrame {...props} />
		</QuestionDrafts.Provider>
	);
}

/**
 * The form of a type whose requests are all settled. Without one, their sheet would say this type can't be answered here
 * yet (`requestOtherType`).
 */
function NoForm(): null {
	return null;
}

/** A hold reading no member. */
const NO_READ = [] as const;

/** Hold Copy link's origin from the first wave. Only its readers (`usePublicHref`) render when it changes. */
function PublicBaseHold(): null {
	useHeld(PublicBase, {}, NO_READ);
	return null;
}

/** `Share`: the Settings faces' Share rows, without their heading. */
function ShareSheetRows(props: ComponentProps<typeof Share>) {
	return <ShareRows {...props} headed={false} />;
}
