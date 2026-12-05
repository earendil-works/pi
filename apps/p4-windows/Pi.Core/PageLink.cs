// The app's link to the page in one web view, as the window's model needs it from its view (PageModel's `IPageView`):
// the host bridge's scripts (WebViewBridge) and the pointer as the page hears of it (PagePointer), wired together. Each
// `hello` the app sends tells the pointer its number (an answer counts only with those values or newer; the model then
// has the pointer given again, `GiveAgain`); the pointer leaves as the cover rises (`Show`); a script's failure goes
// to the model with its stamps, a pointer's to the pointer, each heard on a later turn (ScriptFailure). One place for
// this wiring, so the app's web view (`Pi/PageHost.cs`, which runs the scripts with WebView2) and the conformance tests
// run the same.
namespace Pi.Core;

/// <summary>The app's link to the page in one web view: the bridge's scripts and the pointer, wired together.</summary>
public sealed class PageLink
{
	readonly WebViewBridge bridge;
	readonly PagePointer pointer;
	readonly Action<ScriptStamp, ScriptStamp> scriptFailed;
	readonly Action<Exception> crashed;

	/// <summary>
	/// A link running its scripts with <paramref name="run"/> (WebView2's <c>ExecuteScriptAsync</c>), stamped by
	/// <paramref name="stamp"/> (PageModel's <c>Stamp</c>); a script's failure goes to <paramref name="scriptFailed"/>
	/// with its stamps, the point the window may drag from to <paramref name="dragChanged"/>, and a failure in the work
	/// nobody awaits to <paramref name="crashed"/> (Unawaited).
	/// </summary>
	public PageLink(
		Func<string, Task> run,
		Func<long, ScriptStamp> stamp,
		Action<ScriptStamp, ScriptStamp> scriptFailed,
		Action<CssPoint?> dragChanged,
		Action<Exception> crashed)
	{
		this.scriptFailed = scriptFailed;
		this.crashed = crashed;
		bridge = new WebViewBridge(run, stamp, ObserveScript, ObservePointer);
		pointer = new PagePointer(bridge.Pointer, dragChanged);
	}

	/// <summary>The number taken last, for a <c>hello</c> or a change (0: none yet).</summary>
	public long LatestNumber => bridge.LatestNumber;

	/// <summary>
	/// The bridge gives the page the values to documents on <paramref name="origin"/> only (none: to none).
	/// </summary>
	public void Trust(Uri? origin) => bridge.Trust(origin);

	/// <summary>
	/// Takes <paramref name="values"/> as the window's values: in the next <c>hello</c>, and as a change now.
	/// </summary>
	public void Update(SafeAreas values) => bridge.Update(values);

	/// <summary>
	/// Sends the document there the app's <c>hello</c> with a new number, the pointer told it: the number, none before
	/// any values or while no Pi is trusted (nothing sent).
	/// </summary>
	public long? SendHello()
	{
		if (bridge.Hello() is not { } number) return null;
		pointer.Hello(number);
		return number;
	}

	/// <summary>Gives the page the pointer again with a new number; its answers before count no more.</summary>
	public void GiveAgain() => pointer.GiveAgain();

	/// <summary>The page answered about the pointer with <paramref name="answer"/>.</summary>
	public void Answered(PageMessage.Pointer answer) => pointer.Take(answer);

	/// <summary>
	/// The window shows <paramref name="state"/>: covered in every state but shown, and the page's pointer leaves at
	/// once as the cover rises.
	/// </summary>
	public void Show(WindowState state) => pointer.Cover(state is not WindowState.Shown);

	/// <summary>The cursor is at <paramref name="at"/> in the titlebar area (none: not in it).</summary>
	public void PointerAt(CssPoint? at) => pointer.Give(at);

	/// <summary>Tells the model if the script <paramref name="sent"/> fails, with its stamps, on a later turn.</summary>
	void ObserveScript(Task sent, Func<(ScriptStamp Called, ScriptStamp Failed)> stamps) =>
		Unawaited.Run(ScriptFailure.ObserveAsync(sent, () => true, () =>
		{
			var (called, failed) = stamps();
			scriptFailed(called, failed);
		}), crashed);

	/// <summary>
	/// Tells the pointer if its script <paramref name="sent"/> fails while it is still the <paramref name="latest"/>
	/// pointer then, on a later turn: given again at the next look, never a matter for the model (the browser's end, if
	/// that was why, the model hears from WebView2's own events).
	/// </summary>
	void ObservePointer(Task sent, Func<bool> latest) =>
		Unawaited.Run(ScriptFailure.ObserveAsync(sent, latest, pointer.Lost), crashed);
}
