// The host bridge's calls into one web view (the scripts and the message rules: HostBridge in Pi.Core). It numbers the
// values it sends: the number grows with each send and never starts again for this web view, also not at a sign-in, so
// a number of the document before never counts for the next. The first values are the document-created script, numbered
// 0, kept current by FirstValuesInstaller (Pi.Core), so a document that loads later starts with the current values; the
// owner link is loaded only once it is in place (`InstalledAsync`). A change goes to the document there now; each new
// document, when it commits, is asked for `ready` with `show` (`Show`): the current values with a new number, which the
// window waits for. A document a page reloads itself starts with whatever script is in place then; the `show` at its
// commit corrects it. Every script sent to the document is observed, also one that fails before it returns a task: its
// failure goes to the window's model (PageModel), which decides by state what it means. An install's failure reaches
// the model only through the owner link's load that waits for it (`InstalledAsync`); one no load waits for is tried
// again at the next change (FirstValuesInstaller). A script that throws in the page completes with `null`, as one that
// found another origin does, so the app cannot tell: the scripts throw only in a page that replaced what they use
// (README, Known limits).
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
		Send(HostBridge.Change);
	}

	/// <summary>
	/// Asks the document committed just now for <c>ready</c> (the bridge's <c>show</c>): the current values with a new
	/// number, which it returns (none before any values or while signed out). The document's ready with that number or a
	/// later one is the first that can count for it.
	/// </summary>
	public long? Show() => Send(HostBridge.Show);

	/// <summary>Whether the first values' script in place serves documents on <paramref name="trusted"/>.</summary>
	public bool ScriptServes(Uri trusted) => first.Serves(trusted);

	/// <summary>Done once the first values' script gives the current values to the trusted origin.</summary>
	public Task InstalledAsync() => first.InstalledAsync();

	/// <summary>
	/// Numbers the current values anew and sends them to the document there as the message <paramref name="message"/>
	/// makes; the number, none before any values or while signed out.
	/// </summary>
	long? Send(Func<SafeAreas, long, Uri, string> message)
	{
		if (areas is null || origin is null) return null;
		// Kept: a failure the observer hears at once may send the next numbers before this one returns.
		long number = ++sequence;
		Task sent;
		try
		{
			sent = core.ExecuteScriptAsync(message(areas, number, origin)).AsTask();
		}
		catch (Exception error)
		{
			// WebView2 may refuse at once (a closed web view): the same failure as a task's.
			sent = Task.FromException(error);
		}
		script(sent);
		return number;
	}
}
