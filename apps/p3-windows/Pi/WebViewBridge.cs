// The host bridge's calls into one web view (the scripts and the message rules: HostBridge in Pi.Core). It numbers the
// values it sends: the number grows with each send and never starts again for this web view, also not at a sign-in,
// so a number of the document before never counts for the next. The first values are the document-created script,
// numbered 0, replaced with every change so a document that loads later starts with the current values. WebView2 adds a
// script asynchronously, so replacements run one after another, each putting in place the values current when it runs;
// the owner link is loaded only once no replacement is under way and the script in place has the current values
// (`InstalledAsync`). A replacement that failed is reported to whoever awaits it (the sign-in) and does not stop the
// next. A change goes to the document there now; each new document, when it commits, is asked for `ready` with `show`
// (`Show`): the current values with a new number, which the window waits for. A document a page reloads itself starts
// with whatever script is in place then; the `show` at its commit corrects it.
using Microsoft.Web.WebView2.Core;
using Pi.Core;

namespace Pi;

/// <summary>The bridge to the page in one web view: the safe areas in.</summary>
sealed class WebViewBridge(CoreWebView2 core)
{
	SafeAreas? areas;
	/// <summary>The number of the values sent last: it grows with each, never starting again.</summary>
	long sequence;
	/// <summary>The document-created script in place: the values it gives, and its id.</summary>
	(SafeAreas Areas, Uri Origin, string Id)? installed;
	/// <summary>The replacement under way, or the last one: the next waits for it.</summary>
	Task installing = Task.CompletedTask;

	/// <summary>The Pi whose page gets the values: documents on other origins get none. None while signed out.</summary>
	public Uri? Origin { get; set; }

	/// <summary>
	/// Gives <paramref name="areas"/> to the page: for documents that load from now on, and as a change now.
	/// </summary>
	public void Update(SafeAreas areas)
	{
		this.areas = areas;
		// Not awaited here: the sign-in awaits the installs before it loads the owner link; a failed one is tried again
		// by the next (WebView2 fails one only when its browser process ended, and then this web view is replaced).
		_ = Install();
		_ = Send(HostBridge.Change);
	}

	/// <summary>
	/// Asks the document committed just now for <c>ready</c> (the bridge's <c>show</c>): the current values with a new
	/// number, which it returns (none before any values or while signed out). The document's ready with that number or a
	/// later one is the first that can count for it.
	/// </summary>
	public long? Show() => Send(HostBridge.Show);

	/// <summary>
	/// Numbers the current values anew and sends them to the document there as the message <paramref name="script"/>
	/// makes; the number, none before any values or while signed out.
	/// </summary>
	long? Send(Func<SafeAreas, long, Uri, string> script)
	{
		if (areas is null || Origin is null) return null;
		sequence++;
		// Fire and forget: a document that went away meanwhile gets the next document's values from the script instead.
		_ = core.ExecuteScriptAsync(script(areas, sequence, Origin));
		return sequence;
	}

	/// <summary>
	/// Done once no replacement is under way and the script in place gives the current values to the Pi's origin (if
	/// both are known).
	/// </summary>
	public async Task InstalledAsync()
	{
		while (areas is not null && Origin is not null)
		{
			if (installing.IsCompleted && UpToDate) return;
			// Waits for the replacement under way rather than queueing one: two waiters queueing after each other's would
			// never see the queue end (Astra, review of the state machine).
			await (installing.IsCompleted ? Install() : installing);
		}
	}

	bool UpToDate => installed is { } now && now.Areas.Equals(areas) && now.Origin == Origin;

	Task Install() => installing = InstallAfterAsync(installing);

	async Task InstallAfterAsync(Task previous)
	{
		try
		{
			await previous;
		}
		catch (Exception)
		{
			// The replacement before failed: whoever awaited it saw that; this one tries again.
		}
		if (areas is not { } values || Origin is not { } origin || UpToDate) return;
		var id = await core.AddScriptToExecuteOnDocumentCreatedAsync(HostBridge.FirstValues(values, origin));
		if (installed is { } before) core.RemoveScriptToExecuteOnDocumentCreated(before.Id);
		installed = (values, origin, id);
	}
}
