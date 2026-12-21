// The stroke font the board's image draws text in (`raster.ts`): the Hershey simplex roman glyphs, each a few
// polylines, so text draws at any size and any rotation through the same line rasterizer as everything else. Covers
// printable ASCII; an accented Latin letter draws as its base letter, any other character as a box (an item's words are
// in the JSON beside the image anyway). The page draws text in its own font: this is for the agent's image only.
//
// The Hershey Fonts were originally created by Dr. A. V. Hershey while working at the U. S. National Bureau of
// Standards. The format of the font data in this distribution was originally created by James Hurt, Cognition, Inc.,
// 900 Technology Park Drive, Billerica, MA 01821. The glyphs below are that data (`futural.jhf`), one string per
// character from U+0020 to U+007E: its left and right bearing, then its points, " R" lifting the pen.

/** A glyph: its strokes (each a polyline of `[x, y]` in font units, y down) and its advance. */
export type Glyph = { readonly strokes: readonly (readonly (readonly [number, number])[])[]; readonly advance: number };

/** How many font units the glyphs' em is: a text of size `s` scales them by `s / EM`. */
export const EM = 32;

/** How far below a line's top the glyphs' baseline is, in font units. */
export const BASELINE = 21;

/** How high a line of text is, in font units. */
export const LINE = 40;

/** Each glyph for U+0020 to U+007E (see the file's head). */
const GLYPHS = [
	"JZ",
	"MWRFRT RRYQZR[SZRY",
	"JZNFNM RVFVM",
	"H]SBLb RYBRb RLOZO RKUYU",
	"H\\PBP_ RTBT_ RYIWGTFPFMGKIKKLMMNOOUQWRXSYUYXWZT[P[MZKX",
	"F^[FI[ RNFPHPJOLMMKMIKIIJGLFNFPGSHVHYG[F RWTUUTWTYV[X[ZZ[X[VYTWT",
	"E_\\O\\N[MZMYNXPVUTXRZP[L[JZIYHWHUISJRQNRMSKSIRGPFNGMIMKNNPQUXWZY[[[\\Z\\Y",
	"MWRHQGRFSGSIRKQL",
	"KYVBTDRGPKOPOTPYR]T`Vb",
	"KYNBPDRGTKUPUTTYR]P`Nb",
	"JZRLRX RMOWU RWOMU",
	"E_RIR[ RIR[R",
	"NVSWRXQWRVSWSYQ[",
	"E_IR[R",
	"NVRVQWRXSWRV",
	"G][BIb",
	"H\\QFNGLJKOKRLWNZQ[S[VZXWYRYOXJVGSFQF",
	"H\\NJPISFS[",
	"H\\LKLJMHNGPFTFVGWHXJXLWNUQK[Y[",
	"H\\MFXFRNUNWOXPYSYUXXVZS[P[MZLYKW",
	"H\\UFKTZT RUFU[",
	"H\\WFMFLOMNPMSMVNXPYSYUXXVZS[P[MZLYKW",
	"H\\XIWGTFRFOGMJLOLTMXOZR[S[VZXXYUYTXQVOSNRNOOMQLT",
	"H\\YFO[ RKFYF",
	"H\\PFMGLILKMMONSOVPXRYTYWXYWZT[P[MZLYKWKTLRNPQOUNWMXKXIWGTFPF",
	"H\\XMWPURRSQSNRLPKMKLLINGQFRFUGWIXMXRWWUZR[P[MZLX",
	"NVROQPRQSPRO RRVQWRXSWRV",
	"NVROQPRQSPRO RSWRXQWRVSWSYQ[",
	"F^ZIJRZ[",
	"E_IO[O RIU[U",
	"F^JIZRJ[",
	"I[LKLJMHNGPFTFVGWHXJXLWNVORQRT RRYQZR[SZRY",
	"E`WNVLTKQKOLNMMPMSNUPVSVUUVS RQKOMNPNSOUPV RWKVSVUXVZV\\T]Q]O\\L[JYHWGTFQFNGLHJJILHOHRIUJWLYNZQ[T[WZYYZX RXKWSWUXV",
	"I[RFJ[ RRFZ[ RMTWT",
	"G\\KFK[ RKFTFWGXHYJYLXNWOTP RKPTPWQXRYTYWXYWZT[K[",
	"H]ZKYIWGUFQFOGMILKKNKSLVMXOZQ[U[WZYXZV",
	"G\\KFK[ RKFRFUGWIXKYNYSXVWXUZR[K[",
	"H[LFL[ RLFYF RLPTP RL[Y[",
	"HZLFL[ RLFYF RLPTP",
	"H]ZKYIWGUFQFOGMILKKNKSLVMXOZQ[U[WZYXZVZS RUSZS",
	"G]KFK[ RYFY[ RKPYP",
	"NVRFR[",
	"JZVFVVUYTZR[P[NZMYLVLT",
	"G\\KFK[ RYFKT RPOY[",
	"HYLFL[ RL[X[",
	"F^JFJ[ RJFR[ RZFR[ RZFZ[",
	"G]KFK[ RKFY[ RYFY[",
	"G]PFNGLIKKJNJSKVLXNZP[T[VZXXYVZSZNYKXIVGTFPF",
	"G\\KFK[ RKFTFWGXHYJYMXOWPTQKQ",
	"G]PFNGLIKKJNJSKVLXNZP[T[VZXXYVZSZNYKXIVGTFPF RSWY]",
	"G\\KFK[ RKFTFWGXHYJYLXNWOTPKP RRPY[",
	"H\\YIWGTFPFMGKIKKLMMNOOUQWRXSYUYXWZT[P[MZKX",
	"JZRFR[ RKFYF",
	"G]KFKULXNZQ[S[VZXXYUYF",
	"I[JFR[ RZFR[",
	"F^HFM[ RRFM[ RRFW[ R\\FW[",
	"H\\KFY[ RYFK[",
	"I[JFRPR[ RZFRP",
	"H\\YFK[ RKFYF RK[Y[",
	"KYOBOb RPBPb ROBVB RObVb",
	"KYKFY^",
	"KYTBTb RUBUb RNBUB RNbUb",
	"JZRDJR RRDZR",
	"I[Ib[b",
	"NVSKQMQORPSORNQO",
	"I\\XMX[ RXPVNTMQMONMPLSLUMXOZQ[T[VZXX",
	"H[LFL[ RLPNNPMSMUNWPXSXUWXUZS[P[NZLX",
	"I[XPVNTMQMONMPLSLUMXOZQ[T[VZXX",
	"I\\XFX[ RXPVNTMQMONMPLSLUMXOZQ[T[VZXX",
	"I[LSXSXQWOVNTMQMONMPLSLUMXOZQ[T[VZXX",
	"MYWFUFSGRJR[ ROMVM",
	"I\\XMX]W`VaTbQbOa RXPVNTMQMONMPLSLUMXOZQ[T[VZXX",
	"I\\MFM[ RMQPNRMUMWNXQX[",
	"NVQFRGSFREQF RRMR[",
	"MWRFSGTFSERF RSMS^RaPbNb",
	"IZMFM[ RWMMW RQSX[",
	"NVRFR[",
	"CaGMG[ RGQJNLMOMQNRQR[ RRQUNWMZM\\N]Q][",
	"I\\MMM[ RMQPNRMUMWNXQX[",
	"I\\QMONMPLSLUMXOZQ[T[VZXXYUYSXPVNTMQM",
	"H[LMLb RLPNNPMSMUNWPXSXUWXUZS[P[NZLX",
	"I\\XMXb RXPVNTMQMONMPLSLUMXOZQ[T[VZXX",
	"KXOMO[ ROSPPRNTMWM",
	"J[XPWNTMQMNNMPNRPSUTWUXWXXWZT[Q[NZMX",
	"MYRFRWSZU[W[ ROMVM",
	"I\\MMMWNZP[S[UZXW RXMX[",
	"JZLMR[ RXMR[",
	"G]JMN[ RRMN[ RRMV[ RZMV[",
	"J[MMX[ RXMM[",
	"JZLMR[ RXMR[P_NaLbKb",
	"J[XMM[ RMMXM RM[X[",
	"KYTBRCQDPFPHQJRKSMSOQQ RRCQEQGRISJTLTNSPORSTTVTXSZR[Q]Q_Ra RQSSUSWRYQZP\\P^Q`RaTb",
	"NVRBRb",
	"KYPBRCSDTFTHSJRKQMQOSQ RRCSESGRIQJPLPNQPURQTPVPXQZR[S]S_Ra RSSQUQWRYSZT\\T^S`RaPb",
	"F^IUISJPLONOPPTSVTXTZS[Q RISJQLPNPPQTTVUXUZT[Q[O",
];

/** The glyph drawing a code point (a box for one the font lacks), decoded once per font module. */
export function glyphOf(char: string): Glyph {
	const code = baseOf(char).codePointAt(0) ?? 0;
	if (code < 0x20 || code > 0x7e) return BOX;
	return decoded[code - 0x20]!;
}

/** Every glyph decoded: 95 small arrays, made once with the module. */
const decoded: readonly Glyph[] = GLYPHS.map(decode);

/** A glyph for a character the font lacks: an outlined box. */
const BOX: Glyph = {
	strokes: [
		[
			[-6, -10],
			[6, -10],
			[6, 9],
			[-6, 9],
			[-6, -10],
		],
	],
	advance: 16,
};

/** `char` without its accents (NFD's first code point): an accented Latin letter draws as its base letter. */
function baseOf(char: string): string {
	return char.normalize("NFD").charAt(0);
}

/** One glyph's string decoded: coordinates are characters, `R` the origin, `" R"` a lift of the pen. */
function decode(data: string): Glyph {
	const at = (index: number) => data.charCodeAt(index) - 82;
	const left = at(0);
	const strokes: [number, number][][] = [];
	let stroke: [number, number][] = [];
	for (let i = 2; i < data.length; i += 2) {
		if (data[i] === " " && data[i + 1] === "R") {
			if (stroke.length > 0) strokes.push(stroke);
			stroke = [];
			continue;
		}
		stroke.push([at(i) - left, at(i + 1) + BASELINE - 9]);
	}
	if (stroke.length > 0) strokes.push(stroke);
	return { strokes, advance: at(1) - left };
}
