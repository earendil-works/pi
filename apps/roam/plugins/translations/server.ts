// Contributes every language's sign-in texts on the server too: the sign-in plugin makes its pages for a home screen
// there. No other text is drawn on the server, so each catalog is named here and the others are not loaded.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { catalog as german } from "./catalogs/de/sign-in.ts";
import { catalog as spanish } from "./catalogs/es/sign-in.ts";
import { catalog as french } from "./catalogs/fr/sign-in.ts";
import { catalog as japanese } from "./catalogs/ja/sign-in.ts";
import { catalog as korean } from "./catalogs/ko/sign-in.ts";
import { catalog as simplifiedChinese } from "./catalogs/zh-Hans/sign-in.ts";
import { catalog as traditionalChinese } from "./catalogs/zh-Hant/sign-in.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, [german, spanish, french, japanese, korean, simplifiedChinese, traditionalChinese]);
});
