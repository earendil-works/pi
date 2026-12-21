// The glossary's spacing ("Spacing") around a value that may be Latin or Chinese, shared by the catalogs.

/** What meets Chinese text without a space: Chinese (or Japanese) characters and full-width punctuation. */
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Bopomofo}\u3000-\u303f\uff00-\uffef]/u;

/** A half-width space where `edge` (a value's first or last character) is not Chinese; none for an empty value. */
const gap = (edge: string | undefined) => (edge === undefined || CJK.test(edge) ? "" : " ");

/** `value` (a name, a title) after Chinese words: a half-width space before it unless it starts Chinese. */
export const afterHan = (value: string) => `${gap(value.at(0))}${value}`;

/** `value` before Chinese words: a half-width space after it unless it ends Chinese. */
export const beforeHan = (value: string) => `${value}${gap(value.at(-1))}`;

/** `value` between Chinese words: a half-width space on each side where it does not meet them Chinese. */
export const spaced = (value: string) => `${gap(value.at(0))}${value}${gap(value.at(-1))}`;
