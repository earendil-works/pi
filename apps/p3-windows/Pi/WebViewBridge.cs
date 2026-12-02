// The host bridge's calls into one web view (the scripts and the message rules: HostBridge in Pi.Core). It numbers the
// values it sends: the number grows with each send and never starts again for this web view, also not at a sign-in, so
// a number of the document before never counts for the next. The first values are the document-created script, numbered
// 0, kept current by FirstValuesInstaller (Pi.Core), so a document that loads later starts with the current values; the
// owner link is loaded only once it is in place (`InstalledAsync`). A change goes to the document there now; each new
// document, when it commits, is asked for `ready` with `show` (`Show`): the current values with a new number, taken
// first (`TakeNumber`) so the window's model can wait for it before the show goes out. A document a page reloads itself
// starts with whatever script is in place then; the `show` at its commit corrects it. Every script sent to the document
// is observed, also one that fails before it returns a task: its failure goes to the window's model (PageModel) on a
// later turn (PageHost), which decides by state what it means. An install's failure reaches the model only through the
// owner link's load that waits for it (`InstalledAsync`); one no load waits for is tried again at the next change
// (FirstValuesInstaller). A script that throws in the page completes with `null`, as one that found another origin
// does, so the app cannot tell: the scripts throw only in a page that replaced what they use (README, Known limits).
using Microsoft.Web.WebView2.Core;
using Pi.Core;

namespace Pi;

/// <summary>The bridge to the page in one web view: the safe areas in.</summary>
sealed class WebViewBridge
{
	readonly CoreWebView2 core;
	readonly Action<Task> script;
	readonly FirstValuesInstaller first;
	SafeAreas? areas;
	Uri? origin;
	/// <summary>The number of the values sent last: it grows with each, never starting again.</summary>
	long sequence;

	/// <summary>
	/// The bridge into <paramref name="core"/>; <paramref name="script"/> observes each script sent to the document
	/// there (a change, a <c>show</c>).
	/// </summary>
	public WebViewBridge(CoreWebView2 core, Action<Task> script)
	{
		this.core = core;
		this.script = script;
		first = new FirstValuesInstaller(
			source => core.AddScriptToExecuteOnDocumentCreatedAsync(source).AsTask(),
			core.RemoveScriptToExecuteOnDocumentCreated);
	}

	/// <summary>
	/// The Pi whose page gets the values: documents on other origins get none. None while signed out (then nothing is
	/// sent; the first values' script in place stays, FirstValuesInstaller says why).
	/// </summary>
	public void Trust(Uri? trusted)
	{
		origin = trusted;
		first.Trust(trusted);
	}

	/// <summary>
	/// Gives <paramref name="next"/> to the page: for documents that load from now on, and as a change now (changed
	/// values only: TitlebarLayout gives no others).
	/// </summary>
	public void Update(SafeAreas next)
	{
		areas = next;
		first.Update(next);
		if (TakeNumber() is { } number) Send(HostBridge.Change, number);
	}

	/// <summary>
	/// Numbers the current values anew: the number, none before any values or while signed out. The next send carries
	/// it (a change, or a <c>show</c>: <see cref="Show"/>).
	/// </summary>
	public long? TakeNumber() => areas is null || origin is null ? null : ++sequence;

	/// <summary>
	/// Asks the document there for <c>ready</c> (the bridge's <c>show</c>): the current values with
	/// <paramref name="number"/>, taken from <see cref="TakeNumber"/> in this turn. The document's ready with that
	/// number or a later one is the first that can count for it.
	/// </summary>
	public void Show(long number) => Send(HostBridge.Show, number);

	/// <summary>Whether the first values' script in place serves documents on <paramref name="trusted"/>.</summary>
	public bool ScriptServes(Uri trusted) => first.Serves(trusted);

	/// <summary>Done once the first values' script gives the current values to the trusted origin.</summary>
	public Task InstalledAsync() => first.InstalledAsync();

	/// <summary>
	/// Sends the current values with <paramref name="number"/> to the document there as the message
	/// <paramref name="message"/> makes.
	/// </summary>
	void Send(Func<SafeAreas, long, Uri, string> message, long number)
	{
		Task sent;
		try
		{
			// A number is given only with values and an origin, and sent in the same turn (nothing changes them
			// meanwhile).
			sent = core.ExecuteScriptAsync(message(areas!, number, origin!)).AsTask();
		}
		catch (Exception error)
		{
			// WebView2 may refuse at once (a closed web view): the same failure as a task's.
			sent = Task.FromException(error);
		}
		script(sent);
	}
}
