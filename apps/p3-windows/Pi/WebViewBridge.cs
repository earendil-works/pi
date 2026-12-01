// The host bridge's calls into one web view (the scripts and the message rules: HostBridge in Pi.Core). It numbers the
// values it sends: the number grows with each send and never starts again for this web view, also not at a sign-in,
// so a number of the document before never counts for the next. The first values are the document-created script,
// numbered 0, kept current by FirstValuesInstaller (Pi.Core), so a document that loads later starts with the current
// values; the owner link is loaded only once it is in place (`InstalledAsync`). A change goes to the document there
// now; each new document, when it commits, is asked for `ready` with `show` (`Show`): the current values with a new
// number, which the window waits for. A document a page reloads itself starts with whatever script is in place then;
// the `show` at its commit corrects it. Every call is observed, also one that fails before it returns a task: its
// failure goes to the window's model (PageModel), which decides by state what it means. A script that throws in the
// page completes with `null`, as one that found another origin does: the scripts are the app's own and throw nothing.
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
	/// there (a change, a <c>show</c>), <paramref name="install"/> each install of the first values.
	/// </summary>
	public WebViewBridge(CoreWebView2 core, Action<Task> script, Action<Task> install)
	{
		this.core = core;
		this.script = script;
		first = new FirstValuesInstaller(
			source => core.AddScriptToExecuteOnDocumentCreatedAsync(source).AsTask(),
			id => Remove(id, install),
			install);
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
	/// Gives <paramref name="next"/> to the page: for documents that load from now on, and as a change now. The same
	/// values again change nothing.
	/// </summary>
	public void Update(SafeAreas next)
	{
		if (next.Equals(areas)) return;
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

	/// <summary>Done once the first values' script gives the current values to the trusted origin.</summary>
	public Task InstalledAsync() => first.InstalledAsync();

	/// <summary>
	/// Removes the document-created script <paramref name="id"/>; WebView2 refuses at once once its browser ended: that
	/// goes to <paramref name="install"/> as an install's failure (Opus, the Polish review).
	/// </summary>
	void Remove(string id, Action<Task> install)
	{
		try
		{
			core.RemoveScriptToExecuteOnDocumentCreated(id);
		}
		catch (Exception error)
		{
			install(Task.FromException(error));
		}
	}

	/// <summary>
	/// Numbers the current values anew and sends them to the document there as the message <paramref name="message"/>
	/// makes; the number, none before any values or while signed out.
	/// </summary>
	long? Send(Func<SafeAreas, long, Uri, string> message)
	{
		if (areas is null || origin is null) return null;
		sequence++;
		Task sent;
		try
		{
			sent = core.ExecuteScriptAsync(message(areas, sequence, origin)).AsTask();
		}
		catch (Exception error)
		{
			// WebView2 may refuse at once (a closed web view): the same failure as a task's.
			sent = Task.FromException(error);
		}
		script(sent);
		return sequence;
	}
}
