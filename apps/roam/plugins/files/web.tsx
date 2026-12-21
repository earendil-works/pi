// The files plugin's web facet: the Files pane and the File pane as side entries of a session view (`SessionParts`,
// piece `<machine>/<path…>`; the File pane opened only by what opens a file, a tab per file named after it, grouped
// beside the chat), the registry of viewers (`FileViewers`, by name, the first by plugin name keeping one) with its
// own (text, picture, sound, video, PDF, page, Markdown rendered), the registry of file types (`FileTypes`, by
// extension, the same rule) with the extensions it knows, the tokens' implementations (`FileLinks`: links to a session's files, at a line; the pickers), the `file` mention type's page side (`file-mention-web.tsx`: `@` lists files), the composer's
// `attach` part (`attach.tsx`: a file from the browser uploaded to the session's uploads folder), and the plugin's
// texts.

import { collectedByKey, defineFacet, lastName, Translations } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, DescriptionIcon, FolderIcon } from "@earendil-works/pi-roam/v1/web";
import { SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { attachPart } from "./attach.tsx";
import { type FileType, FileTypes, fileTypes } from "./contract.ts";
import {
	FileLinksProvider,
	FilePane,
	FilePicker,
	FilesPane,
	type FileViewer,
	FileViewers,
	FolderPicker,
	fileViewer,
} from "./contract.web.ts";
import { FileLinksPart } from "./file-links.tsx";
import { fileMentionPage } from "./file-mention-web.tsx";
import { FilePaneView } from "./file-pane.tsx";
import { KNOWN_TYPES } from "./file-type.ts";
import { FilesCommands, filesCommands } from "./files-commands.tsx";
import { FilesPane as FilesPaneView } from "./files-pane.tsx";
import { MARKDOWN_VIEWER } from "./markdown-viewer.tsx";
import { SOUND_VIEWER, VIDEO_VIEWER } from "./media-viewer.tsx";
import { messages } from "./messages.ts";
import { PAGE_VIEWER } from "./page-viewer.tsx";
import { PDF_VIEWER } from "./pdf-viewer.tsx";
import { FilePickerSheet, FolderPickerSheet } from "./picker.tsx";
import { PICTURE_VIEWER } from "./picture-viewer.tsx";
import { filesPaneRoute, filesRoute } from "./spot.ts";

export default defineFacet((host, self) => {
	host.serve(FileViewers, {
		compose: (table, { report }) => collectedByKey<FileViewer>(table, (entry) => entry.viewer, report),
	});
	host.serve(FileTypes, {
		compose: (table, { report }) => collectedByKey<FileType>(table, (entry) => entry.extension, report),
	});
	fileTypes(self, KNOWN_TYPES);
	for (const viewer of [PICTURE_VIEWER, SOUND_VIEWER, VIDEO_VIEWER, PDF_VIEWER, PAGE_VIEWER, MARKDOWN_VIEWER])
		fileViewer(self, viewer);
	self.contribute(SessionParts, [
		sidePart({
			token: FilesPane,
			title: messages.message("title"),
			icon: FolderIcon,
			component: FilesPaneView,
			route: filesPaneRoute,
			commands: FilesCommands,
			// Drawing it again lists every open folder anew and drops the scroll: kept mounted while another view shows.
			keepMounted: true,
		}),
		sidePart({
			token: FilePane,
			title: messages.message("fileTitle"),
			icon: DescriptionIcon,
			component: FilePaneView,
			route: filesRoute,
			placement: "grouped",
			opens: "open",
			tabs: "each",
			tabTitle: (spot) => (spot === undefined ? undefined : lastName(spot.path)),
		}),
	]);
	self.contribute(Components, [
		componentOf(FileLinksProvider, FileLinksPart),
		componentOf(FolderPicker, FolderPickerSheet),
		componentOf(FilePicker, FilePickerSheet),
	]);
	fileMentionPage(self);
	filesCommands(self);
	attachPart(self);
	self.contribute(Translations, messages.translations);
});
