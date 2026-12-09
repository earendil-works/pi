// The files plugin's web facet: the Files pane as a side entry of a session view (`SessionParts`, piece
// `<machine>/<path…>`), the `FileLink` token's implementation (a path that opens there), the `file` mention type's
// page side (`file-mention-web.tsx`: `@` lists files), and the plugin's texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { Components, componentOf, FolderIcon, SessionParts, sidePart } from "@earendil-works/p4/v1/web";
import { FileLink, FilePicker, FilesPane, FolderBrowse, FolderPicker } from "./contract.web.ts";
import { FileLinkPart } from "./file-link.tsx";
import { fileMentionPage } from "./file-mention-web.tsx";
import { FilesPane as FilesPaneView } from "./files-pane.tsx";
import { messages } from "./messages.ts";
import { FilePickerSheet, FolderBrowseButton, FolderPickerSheet } from "./picker.tsx";
import { filesRoute } from "./spot.ts";

export default defineFacet((_host, self) => {
	self.contribute(SessionParts, [
		sidePart({
			token: FilesPane,
			title: messages.message("title"),
			Icon: FolderIcon,
			component: FilesPaneView,
			route: filesRoute,
		}),
	]);
	self.contribute(Components, [
		componentOf(FileLink, FileLinkPart),
		componentOf(FolderPicker, FolderPickerSheet),
		componentOf(FilePicker, FilePickerSheet),
		componentOf(FolderBrowse, FolderBrowseButton),
	]);
	fileMentionPage(self);
	self.contribute(Translations, messages.translations);
});
