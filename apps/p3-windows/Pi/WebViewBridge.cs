// The host bridge's calls into one web view (the scripts and the message rules: HostBridge in Pi.Core). It numbers the
// values it sends: the number grows with each send and never starts again for this web view, also not at a sign-in,
// so a number of the document before never counts for the next. The first values are the document-created script,
// numbered 0, replaced with every change so a document that loads later starts with the current values. WebView2 adds a
// script asynchronously, so one installer runs while the script in place is not the current values' and puts the
// latest values in place each round, skipping values a later change replaced meanwhile; the owner link is loaded only
// once it is done (`InstalledAsync`). A change goes to the document there now; each new document, when it commits, is
// asked for `ready` with `show` (`Show`): the current values with a new number, which the window waits for. A document
// a page reloads itself starts with whatever script is in place then; the `show` at its commit corrects it. Every call
// is observed: its failure goes to the window's model (PageModel), which decides by state what it means.
using Microsoft.Web.WebView2.Core;
using Pi.Core;

namespace Pi;

/// <summary>The bridge to the page in one web view: the safe areas in.</summary>
/// <param name="core">The web view.</param>
/// <param name="script">Observes a script sent to the document there (a change, a <c>show</c>).</param>
/// <param name="install">Observes an install of the first values.</param>
sealed class WebViewBridge(CoreWebView2 core, Action<Task> script, Action<Task> install)
{
	SafeAreas? areas;
	Uri? origin;
	/// <summary>The number of the values sent last: it grows with each, never starting again.</summary>
	long sequence;
	/// <summary>The document-created script in place: the values it gives, and its id.</summary>
	(SafeAreas Areas, Uri Origin, string Id)? installed;
	/// <summary>The installer under way, or the last one.</summary>
	Task installing = Task.CompletedTask;

	/// <summary>
	/// The Pi whose page gets the values: documents on other origins get none. None while signed out (then nothing is
	/// sent or installed).
	/// </summary>
	public void Trust(Uri? trusted)
	{
		origin = trusted;
		Install();
	}

	/// <summary>
	/// Gives <paramref name="next"/> to the page: for documents that load from now on, and as a change now. The same
	/// values again change nothing.
	/// </summary>
	public void Update(SafeAreas next)
	{
		if (next.Equals(areas)) return;
		areas = next;
		Install();
		Send(HostBridge.Change);
	}

	/// <summary>
	/// Asks the document committed just now for <c>ready</c> (the bridge's <c>show</c>): the current values with a new
	/// number, which it returns (none before any values or while signed out). The document's ready with that number or a
	/// later one is the first that can count for it.
	/// </summary>
	public long? Show() => Send(HostBridge.Show);

	/// <summary>
	/// Numbers the current values anew and sends them to the document there as the message <paramref name="message"/>
	/// makes; the number, none before any values or while signed out.
	/// </summary>
	long? Send(Func<SafeAreas, long, Uri, string> message)
	{
		if (areas is null || origin is null) return null;
		sequence++;
		script(core.ExecuteScriptAsync(message(areas, sequence, origin)).AsTask());
		return sequence;
	}

	/// <summary>
	/// Done once the script in place gives the current values to the trusted origin (at once while either is unknown);
	/// fails as the installer did.
	/// </summary>
	public Task InstalledAsync()
	{
		if (areas is null || origin is null) return Task.CompletedTask;
		Install();
		return installing;
	}

	bool UpToDate => installed is { } now && now.Areas.Equals(areas) && now.Origin == origin;

	/// <summary>Starts the installer unless it runs, or nothing is to be installed.</summary>
	void Install()
	{
		if (!installing.IsCompleted || areas is null || origin is null || UpToDate) return;
		installing = InstallAsync();
		install(installing);
	}

	/// <summary>Puts the latest values in place until the script there has them.</summary>
	async Task InstallAsync()
	{
		while (areas is { } values && origin is { } trusted && !UpToDate)
		{
			var id = await core.AddScriptToExecuteOnDocumentCreatedAsync(HostBridge.FirstValues(values, trusted));
			if (installed is { } before) core.RemoveScriptToExecuteOnDocumentCreated(before.Id);
			installed = (values, trusted, id);
		}
	}
}
