// The host bridge's calls into one web view (the scripts and the message rules: HostBridge in Pi.Core). The first
// values are the document-created script, replaced with every change so a document that loads later starts with the
// current values. WebView2 adds a script asynchronously, so replacements run one after another, each putting in place
// the values current when it runs; the owner link is loaded only once no replacement is under way and the script in
// place has the current values (`InstalledAsync`). A replacement that failed is reported to whoever awaits it (the
// sign-in) and does not stop the next. A change goes to the document there now, and again to each new document when it
// commits. A document a page reloads itself starts with whatever script is in place then; the change at its commit
// corrects it.
using Microsoft.Web.WebView2.Core;
using Pi.Core;

namespace Pi;

/// <summary>The bridge to the page in one web view: the safe areas in.</summary>
sealed class WebViewBridge(CoreWebView2 core)
{
	SafeAreas? areas;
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
		Resend();
	}

	/// <summary>
	/// Gives the current values to the document there as a change: a new document, or one that changed.
	/// </summary>
	public void Resend()
	{
		// Fire and forget: a document that went away meanwhile gets the next document's values from the script instead.
		if (areas is not null && Origin is not null) _ = core.ExecuteScriptAsync(HostBridge.Change(areas, Origin));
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
