// The host bridge's calls into one web view (the scripts and the message rules: HostBridge.cs; the spec: ERNDL-1474),
// without WebView2: it runs each script through the web view's runner (`Pi/PageHost.cs` gives it WebView2's
// `ExecuteScriptAsync`). It numbers the values it sends: the number grows with each `hello` and `values` and never
// starts again for this web view, also not at a sign-in, so a number of the document before never counts for the next.
// Each new document is asked for `ready` with the app's `hello` (`Hello`): the current values with a new number, taken
// first (`TakeNumber`) so the window's model has counted the `hello` before its script is sent and observed (what a
// script's failure was sent to: PageModel's `Sending`). A change goes to the document there now as `values`. The
// pointer in the titlebar area goes as `pointer`, the latest one once the one before was run (a pointer moves faster
// than the page needs to hear of it).
//
// The scripts go out one after the other, in the order sent: each is run once the one before was (WebView2 promises
// no order between scripts in flight), so a pointer given again after a `hello` reaches the page after it, and the page
// takes no pointer before its first `hello` (ERNDL-1474, section 4, the host's rule 4). A script that failed holds up
// none after it. Every script sent to the document is observed, also one that fails before it returns a task: its
// failure goes to the window's model (PageModel) on a later turn (PageHost), which decides by state what it means. A
// script that throws in the page completes all the same (WebView2 gives `null`, as for one that found another origin),
// so the app cannot tell: the scripts throw only in a page that replaced what they use (README, Known limits).
namespace Pi.Core;

/// <summary>The bridge to the page in one web view: the app's messages in.</summary>
/// <param name="run">Runs a script in the document there (WebView2's <c>ExecuteScriptAsync</c>).</param>
/// <param name="script">Observes each script sent to the document there.</param>
/// <param name="failed">Takes a failure of the bridge's own work nobody awaits (the app ends: Unawaited).</param>
public sealed class WebViewBridge(Func<string, Task> run, Action<Task> script, Action<Exception> failed)
{
	SafeAreas? areas;
	Uri? origin;
	/// <summary>How many times the Pi trusted was set: a script waiting to run goes nowhere once that changed.</summary>
	int connection;
	/// <summary>The number of the values sent last: it grows with each, never starting again.</summary>
	long sequence;
	/// <summary>The script sent last: the next one runs once it was run.</summary>
	Task last = Task.CompletedTask;
	/// <summary>Whether a pointer sent to the page is on its way.</summary>
	bool pointerOnItsWay;
	/// <summary>The pointer still to give the page, while one before it is on its way.</summary>
	(long Ask, CssPoint? At)? nextPointer;

	/// <summary>
	/// The Pi whose page gets the messages: documents on other origins get none. None while signed out. A script still
	/// waiting for the one before it, and a pointer waiting, are the sign-in's before: they go nowhere (the origin's
	/// guard cannot tell two sign-ins to the same Pi apart).
	/// </summary>
	public void Trust(Uri? trusted)
	{
		origin = trusted;
		connection++;
		nextPointer = null;
	}

	/// <summary>
	/// Takes <paramref name="next"/> as the values: in the next <c>hello</c>, and as a change now (changed values only:
	/// TitlebarLayout gives no others).
	/// </summary>
	public void Update(SafeAreas next)
	{
		areas = next;
		if (TakeNumber() is { } number) Send(HostBridge.Values(next, number, origin!));
	}

	/// <summary>
	/// Numbers the current values anew: the number, none before any values or while signed out. The next send carries
	/// it (a change, or a <c>hello</c>: <see cref="Hello"/>).
	/// </summary>
	public long? TakeNumber() => areas is null || origin is null ? null : ++sequence;

	/// <summary>
	/// Sends the document there the app's <c>hello</c>: the current values with <paramref name="number"/>, taken from
	/// <see cref="TakeNumber"/> in this turn. The document's ready with that number or a later one answers it.
	/// </summary>
	public void Hello(long number) => Send(HostBridge.Hello(areas!, number, origin!));

	/// <summary>
	/// Gives the page the pointer numbered <paramref name="ask"/> at <paramref name="at"/> (none: it left the area),
	/// once the pointer before it was run; a later one replaces it meanwhile. Nothing while signed out.
	/// </summary>
	public void Pointer(long ask, CssPoint? at)
	{
		nextPointer = (ask, at);
		if (!pointerOnItsWay) SendPointer();
	}

	void SendPointer()
	{
		if (nextPointer is not { } next) return;
		nextPointer = null;
		if (origin is not { } trusted) return;
		pointerOnItsWay = true;
		Unawaited.Run(DeliveredAsync(Send(HostBridge.Pointer(next.Ask, next.At, trusted))), failed);
	}

	/// <summary>Once the pointer <paramref name="sent"/> was run (or failed), the one waiting goes out.</summary>
	async Task DeliveredAsync(Task sent)
	{
		try
		{
			await sent;
		}
		catch (Exception)
		{
			// Observed with the script (`script`): the next pointer goes all the same.
		}
		pointerOnItsWay = false;
		SendPointer();
	}

	/// <summary>
	/// Sends <paramref name="source"/> to the document there once the script before it was run; observed.
	/// </summary>
	Task Send(string source)
	{
		var sent = RunAfterAsync(last, source, connection);
		last = sent;
		script(sent);
		return sent;
	}

	/// <summary>
	/// Runs <paramref name="source"/> once <paramref name="before"/> was run, whether it failed or not, if the Pi
	/// trusted is still the one of <paramref name="sentIn"/>.
	/// </summary>
	async Task RunAfterAsync(Task before, string source, int sentIn)
	{
		try
		{
			await before;
		}
		catch (Exception)
		{
			// Observed with its own script.
		}
		if (sentIn != connection) return;
		// WebView2 may refuse at once (a closed web view): the same failure as a task's.
		await run(source);
	}
}
