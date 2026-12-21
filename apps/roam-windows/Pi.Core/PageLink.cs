// The app's link to the page in one web view, as the window's model needs it from its view (PageModel's `IPageView`):
// the host bridge's scripts (WebViewBridge) and the pointer as the page hears of it (PagePointer), wired together. Each
// `hello` the app sends tells the pointer its number (an answer counts only with those values or newer; the model then
// has the pointer given again, `GiveAgain`); the pointer leaves as the cover rises (`Show`); how a script with values
// ended goes to the model with its number (a `hello` that ran, any that failed), a pointer's failure to the model with
// the number of the values before it and to the pointer, each heard on a later turn (ScriptEnd). One place for this
// wiring, so the app's web view (`Pi/PageHost.cs`, which runs the scripts with WebView2) and the conformance tests run
// the same.
namespace Pi.Core;

/// <summary>The app's link to the page in one web view: the bridge's scripts and the pointer, wired together.</summary>
public sealed class PageLink
{
	readonly WebViewBridge bridge;
	readonly PagePointer pointer;
	readonly Action<long> scriptFailed;
	readonly Action<long> delivered;
	readonly Action<Exception> crashed;

	/// <summary>
	/// A link running its scripts with <paramref name="run"/> (WebView2's <c>ExecuteScriptAsync</c>); the number of a
	/// script with values that failed goes to <paramref name="scriptFailed"/> (PageModel's <c>ScriptFailed</c>), of a
	/// <c>hello</c> that ran to <paramref name="delivered"/> (PageModel's <c>Delivered</c>), the point the window may
	/// drag from to <paramref name="dragChanged"/>, and a failure in the work nobody awaits to
	/// <paramref name="crashed"/> (Unawaited).
	/// </summary>
	public PageLink(
		Func<string, Task> run,
		Action<long> scriptFailed,
		Action<long> delivered,
		Action<CssPoint?> dragChanged,
		Action<Exception> crashed)
	{
		this.scriptFailed = scriptFailed;
		this.delivered = delivered;
		this.crashed = crashed;
		bridge = new WebViewBridge(run, ObserveScript, ObservePointer);
		pointer = new PagePointer(bridge.Pointer, dragChanged);
	}

	/// <summary>
	/// The bridge gives the page the values to documents on <paramref name="origin"/> only (none: to none).
	/// </summary>
	public void Trust(Uri? origin) => bridge.Trust(origin);

	/// <summary>Whether the bridge speaks to the page (WebViewBridge's <c>Speak</c>).</summary>
	public void Speak(bool speaks) => bridge.Speak(speaks);

	/// <summary>
	/// Takes <paramref name="values"/> as the window's values: in the next <c>hello</c>, and as a change now.
	/// </summary>
	public void Update(SafeAreas values) => bridge.Update(values);

	/// <summary>
	/// Sends the document there the app's <c>hello</c> with a new number, the pointer told it: the number, none before
	/// any values, while no Pi is trusted or while silent (nothing sent).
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

	/// <summary>
	/// Tells the model, on a later turn, if the script <paramref name="sent"/> with the values numbered
	/// <paramref name="number"/> failed, or ran if it is a <paramref name="hello"/>.
	/// </summary>
	void ObserveScript(Task sent, long number, bool hello) => Unawaited.Run(
		ScriptEnd.ObserveAsync(sent, () =>
		{
			if (hello) delivered(number);
		}, () => scriptFailed(number)),
		crashed);

	/// <summary>
	/// Tells the model, on a later turn, if the pointer's script <paramref name="sent"/> after the values numbered
	/// <paramref name="number"/> failed (a script sent since the latest <c>hello</c> failed, ERNDL-1185), and the
	/// pointer, if it is still the <paramref name="latest"/> pointer then: given again at the next look.
	/// </summary>
	void ObservePointer(Task sent, long number, Func<bool> latest) => Unawaited.Run(
		ScriptEnd.ObserveAsync(sent, () => { }, () =>
		{
			if (latest()) pointer.Lost();
			scriptFailed(number);
		}),
		crashed);
}
