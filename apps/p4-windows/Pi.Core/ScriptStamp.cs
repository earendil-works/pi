// When a script the host bridge sent into the page was run and when it failed (WebViewBridge stamps it, PageModel's
// `Stamp` makes the stamp, PageModel's `ScriptFailed` reads both): what tells a script a later one superseded, or one a
// navigation aborted, from one that failed for the document there (RetryState).
namespace Pi.Core;

/// <summary>
/// A stamp of a script the bridge sent, taken when WebView2 was called for it and again when it failed: the number of
/// the values it carries (<paramref name="Number"/>, a <c>hello</c>'s or a change's), how many navigations had started
/// (<paramref name="Navigations"/>) and whether one was under way (<paramref name="Navigating"/>). From the call's,
/// its failure tells a script a later one superseded; from both (the failure's <c>Navigations</c> only), one a
/// navigation aborted from one that failed for the document there (RetryState).
/// </summary>
public readonly record struct ScriptStamp(long Number, int Navigations, bool Navigating);
