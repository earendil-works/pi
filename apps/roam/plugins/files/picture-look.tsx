// A picture file's mention's quick look (`MentionTypePage.look`): a press on a sent chip naming a picture (by its name's
// extension, `mediaOf`) shows it full screen in the picture viewer's sheet (`PictureSheet`), its Open in tab where the
// chip opens otherwise (the File pane's pending tab). Its bytes come through `Files` held as the reader in the chip's
// workspace (the machine rule judged there), through a single-use download address. A look that can't show (the hold
// refused, the file gone, bytes the browser can't decode) ends `failed`, and the chip opens as it does without one: the
// File pane says why. The blob URL is released when the look leaves.

import { ImageViewer, type ImageViewerItem } from "@earendil-works/elanor-react";
import { type Context, lastName } from "@earendil-works/pi-roam/v1";
import type { LookProps, MentionLook } from "@earendil-works/pi-roam/v1/web/mentions";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { FileSubject } from "./file-mention.ts";
import { mediaOf } from "./file-type.ts";
import { type FilesAccess, NO_READ, useMachineFiles } from "./machine-files.ts";
import { decodedPicture, type Picture, PictureSheet } from "./picture-viewer.tsx";
import { bytesAt, type Loaded, useViewerLoad } from "./viewer-load.ts";

/** The `file` mention type's quick look: a picture file's (never a folder's, whose label ends in a slash). */
export const PICTURE_LOOK: MentionLook<FileSubject> = {
	shows: ({ path }, label) => !label.endsWith("/") && mediaOf(lastName(path))?.kind === "image",
	component: PictureLook,
};

/** The look (see the file's head): the machine's `Files` held, then the picture loaded through them. */
function PictureLook(props: LookProps<FileSubject>) {
	const { subject, where, ended } = props;
	const hold = useMachineFiles(where.workspace, subject.machine, NO_READ);
	const refused = hold.kind === "failed" || hold.kind === "unavailable";
	useEffect(() => {
		if (refused) ended("failed");
	}, [refused, ended]);
	return hold.kind === "ready" ? <Loading {...props} files={hold.held.plain} /> : null;
}

/** What the look loads from: the machine's `Files` and the picture's path there. */
type Source = { readonly files: FilesAccess; readonly path: string };

/** The picture's bytes loading; shown once decoded. */
function Loading(props: LookProps<FileSubject> & { readonly files: FilesAccess }) {
	const { files, subject, ended } = props;
	const source = useMemo(() => ({ files, path: subject.path }), [files, subject.path]);
	const failed = useCallback(() => ended("failed"), [ended]);
	const picture = useViewerLoad(source, pictureAt, (status) => status.kind === "failed" && failed());
	useEffect(() => {
		if (picture === null) failed();
	}, [picture, failed]);
	return picture === undefined || picture === null ? null : <Shown {...props} picture={picture} />;
}

/** The picture at `source`, `null` when the address answers otherwise or its bytes are no picture. */
async function pictureAt({ files, path }: Source, ctx: Context): Promise<Loaded<Picture | null>> {
	const { url } = await files.download({ path, lasts: "once" }, ctx);
	return await decodedPicture(await bytesAt(url, ctx));
}

/** The picture full screen, opened from the chip (`origin`) as it mounts. */
function Shown(props: LookProps<FileSubject> & { readonly picture: Picture }) {
	const { subject, origin, open, ended, picture } = props;
	const [handle] = useState(() => ImageViewer.createHandle<ImageViewerItem>());
	const name = lastName(subject.path);
	const pictures = useMemo(
		() => [{ src: picture.src, width: picture.width, height: picture.height, alt: name, filename: name }],
		[picture, name],
	);
	useEffect(() => handle.open({ pictures, index: 0 }, origin), [handle, pictures, origin]);
	const closed = useCallback(() => ended("closed"), [ended]);
	return <PictureSheet ended={closed} handle={handle} name={name} openTab={open} />;
}
