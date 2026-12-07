// The page under the cover out of assistive technology's reach (ERNDL-1185, D3): the host makes the document there
// `inert` while the window covers it and takes that away once the page is shown. The page knows nothing of it. Inert,
// Chromium leaves the document out of its accessibility tree, so UI Automation (a screen reader's scan mode among it)
// finds nothing of it, and it goes on painting, so it still says `ready` under the cover. No means outside the page
// does both (measured: README, Known limits). A modal dialog escapes its root's `inert` (the top layer; measured), so
// the dialogs open while covered, and those opened meanwhile, are made inert too, and only those taken back when the
// root is inert no more (a dialog in a shadow root is not seen).
//
// Each new document starts inert, as it starts covered (the window covers the page at each commit, a document restored
// from the back-forward cache among them): WebView2 runs `DocumentCreated` at each document's creation, in frames too,
// where it does nothing (a frame is inert with its document); an error page that commits under the cover is out of
// reach too (measured). The window's changes between covered and shown each call a function on the document there,
// which a first call finds through DevTools' `Runtime.evaluate` (WebView2's `ExecuteScriptAsync` sent during a
// navigation runs in the next document), one call after the other, each once the one before was answered. A document
// whose root the parser has not added yet takes each function when it does, in the order asked. An uncover that reaches
// a document committed while it was on its way is set right by the cover at that commit, which runs after it. A call
// waiting when the page's process ends may never be answered (RendererCalls): the next document starts inert, so
// nothing waits for it, and its late answer changes nothing. DevTools may hold it for the next process and run it
// there: a function is bound to the document before and reaches nothing there; a first call's answer from there is
// dropped once the end was heard (before, it can reach only WebView2's own error page, where a cover does no harm and
// an uncover finds another origin than the Pi's and does nothing); and a release lets go only its own process's
// objects.
//
// Hit testing finds no element of an inert document, so the page's answers to the pointer meant nothing: once the page
// is shown and inert no more, it is given the pointer again (`uncovered`), its answers before forgotten. An inert
// document has no focus (Chromium hides no focused element from assistive technology): the element that had it when the
// cover rose over the page (inside a shadow root too) is kept by DevTools, never in the page, and gets it back once the
// page is shown, if it is still there and nothing else has it. A focus the page gives while covered (a new document's
// as it loads) goes nowhere (README, Known limits).
using System.Text;
using System.Text.Json;

namespace Pi.Core;

/// <summary>The document there inert while the window covers it, its focus kept.</summary>
/// <param name="call">
/// Calls a DevTools method with its parameters, both as JSON, in the web view; its answer (WebView2's
/// <c>CallDevToolsProtocolMethodAsync</c>).
/// </param>
/// <param name="uncovered">
/// Called once the document there is inert no more, by the latest change asked for (the page still shown).
/// </param>
/// <param name="crashed">A failure in the work nobody awaits (Unawaited).</param>
public sealed class PageInert(Func<string, string, Task<string>> call, Action uncovered, Action<Exception> crashed)
{
	/// <summary>
	/// Applies <c>apply</c> to the document's root element, now or once the parser added it (each in the order asked:
	/// MutationObserver's callbacks run in the order the observers were made).
	/// </summary>
	const string AtRoot = """
		const atRoot = (apply) => {
			if (document.documentElement) return apply(document.documentElement);
			new MutationObserver((_, watch) => {
				if (!document.documentElement) return;
				watch.disconnect();
				apply(document.documentElement);
			}).observe(document, { childList: true });
		};
		""";

	/// <summary>
	/// Makes <c>root</c> inert, unless it is already, and its open modal dialogs and those opened since, until it is
	/// inert no more: then the dialogs it made inert are taken back.
	/// </summary>
	const string Cover = """
		const cover = (root) => {
			if (root.inert) return;
			root.inert = true;
			const made = [];
			const hold = (dialog) => {
				if (!dialog.matches(":modal") || dialog.inert) return;
				dialog.inert = true;
				made.push(dialog);
			};
			for (const dialog of root.querySelectorAll("dialog")) hold(dialog);
			const watch = new MutationObserver((changes) => {
				if (!root.inert) {
					watch.disconnect();
					for (const dialog of made) dialog.inert = false;
					return;
				}
				for (const change of changes) if (change.target instanceof HTMLDialogElement) hold(change.target);
			});
			watch.observe(root, { attributes: true, attributeFilter: ["inert", "open"], subtree: true });
		};
		""";

	/// <summary>
	/// The script WebView2 runs at each document's creation (<c>AddScriptToExecuteOnDocumentCreatedAsync</c>): the
	/// top-level document inert from its root element on, which the parser adds after this script ran, and again when
	/// it is restored from the back-forward cache.
	/// </summary>
	public const string DocumentCreated = "if (window === window.top) {\n" + AtRoot + Cover + """
		atRoot(cover);
		addEventListener("pageshow", (event) => {
			if (event.persisted) atRoot(cover);
		});
		}
		""";

	/// <summary>Whether the document there is inert, as the script sent last makes it (a new one starts so).</summary>
	bool inert = true;

	/// <summary>The call sent last: the next one runs once it was answered.</summary>
	Task last = Task.CompletedTask;

	/// <summary>
	/// How many times the page's process ended: a call from before that is answered late changes nothing.
	/// </summary>
	int lives;

	/// <summary>
	/// How many changes between covered and shown were asked for: only the latest one's uncover tells.
	/// </summary>
	int changes;

	/// <summary>
	/// The element that had the focus when the cover rose over the page, as DevTools holds it (its object's id, valid in
	/// that document only); none: the page's body had it, or nothing to give back.
	/// </summary>
	string? focused;

	/// <summary>
	/// The window shows <paramref name="state"/>: the document there inert in every state but shown; a call only when
	/// that changed.
	/// </summary>
	public void Show(WindowState state)
	{
		var shown = state as WindowState.Shown;
		if ((shown is null) == inert) return;
		inert = shown is null;
		last = SetAfterAsync(last, shown?.Origin, lives, ++changes);
		Unawaited.Run(last, crashed);
	}

	/// <summary>
	/// The page's process ended: the next document starts inert, so nothing waits for a call from before (it may never
	/// be answered), and the element kept goes with its document.
	/// </summary>
	public void ProcessEnded()
	{
		lives++;
		inert = true;
		focused = null;
		last = Task.CompletedTask;
	}

	/// <summary>The method that finds the document there.</summary>
	const string Evaluate = "Runtime.evaluate";

	/// <summary>
	/// The function that makes the document it is called on inert: the element that had the focus (the innermost one,
	/// through open shadow roots) is its answer, kept by DevTools, before the document is inert (an inert document has
	/// none).
	/// </summary>
	const string CoverFunction = "function () {\n" + AtRoot + Cover + """
		let focused = document.activeElement;
		while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
		atRoot(cover);
		return focused === null || focused === document.body ? null : focused;
		}
		""";

	/// <summary>
	/// The function that takes the cover's inertness back from the document it is called on (its watch then takes back
	/// the dialogs'), if it is on the origin given: whether it did. Public for the UI tests, which run it in WebView2.
	/// </summary>
	public const string Uncover = "function (origin) {\n" + AtRoot + """
		if (location.origin !== origin) return false;
		atRoot((root) => {
			root.inert = false;
		});
		return true;
		}
		""";

	/// <summary>
	/// Makes the document there inert, or inert no more if it is on the origin of the Pi <paramref name="shown"/>, once
	/// <paramref name="before"/> was answered, in the page's process of <paramref name="life"/>. Inert, the element that
	/// had the focus is kept; inert no more, it gets the focus back and the page is given the pointer again, if it is
	/// still shown.
	/// </summary>
	/// <param name="before">The change asked for before.</param>
	/// <param name="shown">The origin of the Pi whose page is shown (an uncover); none: a cover.</param>
	/// <param name="life">The page's process the change was asked for in.</param>
	/// <param name="change">The change's number (<see cref="changes"/>).</param>
	async Task SetAfterAsync(Task before, Uri? shown, int life, int change)
	{
		// Always on a later turn: `last` is set before WebView2 is called, so a call that raises an event inside it, and
		// with it another Show, queues behind this one.
		await before.ConfigureAwait(
			ConfigureAwaitOptions.ContinueOnCapturedContext | ConfigureAwaitOptions.ForceYielding);
		if (life != lives) return;
		if (shown is null)
		{
			// The element kept before is another document's or given back already.
			focused = null;
			// A function that threw (the page replaced what it uses: README, Known limits) answers no element.
			if (await CallOnDocumentAsync(CoverFunction, null, life) is { } element) focused = Node(element);
			return;
		}
		// Only a document of the Pi shown: not WebView2's error page, which a first call may answer from before the end
		// of the page's process was heard, and which may stay under the cover (the window reloads a page it shows or
		// loads, and only once).
		var answer = await CallOnDocumentAsync(Uncover, PiOrigin.Text(shown), life);
		if (answer is null || Refused(answer)) return;
		// One that threw is taken as done, as the bridge's scripts are (README, Known limits): it would throw again.
		await GiveFocusBackAsync();
		if (life != lives) return;
		await TryAsync("Runtime.releaseObjectGroup", Json(writer => writer.WriteString("objectGroup", Group(life))));
		// Only the latest change's: an uncover of a document before, ended while the next one is covered and shown again
		// (its own uncover still queued), would tell of a page still inert.
		if (life == lives && change == changes) uncovered();
	}

	/// <summary>
	/// Calls <paramref name="function"/> on the document there, with <paramref name="argument"/> if given, in the page's
	/// process of <paramref name="life"/>: its answer; none when the document went or the process ended meanwhile. Two
	/// calls, so the second is bound to the document the first found (DevTools' object ids name their process and
	/// context): one that DevTools held across the process end and ran in the next document reaches nothing there, and
	/// the first's answer from there is dropped.
	/// </summary>
	async Task<string?> CallOnDocumentAsync(string function, string? argument, int life)
	{
		try
		{
			string found = await call(Evaluate, Json(writer =>
			{
				writer.WriteString("expression", "document");
				writer.WriteString("objectGroup", Group(life));
			}));
			if (life != lives || Node(found) is not { } document) return null;
			// The answer, an element, is kept in the document's group.
			string answer = await call("Runtime.callFunctionOn", Json(writer =>
			{
				writer.WriteString("objectId", document);
				writer.WriteString("functionDeclaration", function);
				if (argument is null) return;
				writer.WriteStartArray("arguments");
				writer.WriteStartObject();
				writer.WriteString("value", argument);
				writer.WriteEndObject();
				writer.WriteEndArray();
			}));
			return life == lives ? answer : null;
		}
		catch (Exception)
		{
			// The document went (a failed call: its context was destroyed, the web view closed; the web view is set up
			// before the window can show a page): a new one starts inert, and the window covers it at its commit.
			return null;
		}
	}

	/// <summary>
	/// The DevTools object group that keeps the documents found, and the element that had the focus, in the page's
	/// process of <paramref name="life"/>: a release from before that DevTools held for the next process lets none of
	/// its objects go.
	/// </summary>
	static string Group(int life) => $"pi-cover-{life}";

	/// <summary>Whether the uncover's <paramref name="answer"/> says it found another origin there.</summary>
	static bool Refused(string answer)
	{
		using var document = JsonDocument.Parse(answer);
		return document.RootElement.TryGetProperty("result", out var result) &&
			result.TryGetProperty("value", out var value) && value.ValueKind == JsonValueKind.False;
	}

	/// <summary>
	/// The id of the node a script answered (an element, a document), from DevTools' <paramref name="answer"/> (a trust
	/// boundary of sorts: a page that replaced what the script uses answers something else); none for anything else.
	/// </summary>
	static string? Node(string answer)
	{
		using var document = JsonDocument.Parse(answer);
		return document.RootElement.TryGetProperty("result", out var result) &&
			result.TryGetProperty("subtype", out var subtype) && subtype.ValueEquals("node") &&
			result.TryGetProperty("objectId", out var id) && id.ValueKind == JsonValueKind.String
				? id.GetString()
				: null;
	}

	/// <summary>
	/// The element that had the focus when the cover rose gets it back, if it is still in the document and nothing else
	/// has it. It fails for an element of a document that went, which took what DevTools kept with it.
	/// </summary>
	async Task GiveFocusBackAsync()
	{
		if (focused is not { } element) return;
		focused = null;
		await TryAsync("Runtime.callFunctionOn", Json(writer =>
		{
			writer.WriteString("objectId", element);
			writer.WriteString("functionDeclaration", GiveFocus);
		}));
	}

	/// <summary>
	/// Focuses the element it is called on, if it is still in the document and nothing else has the focus.
	/// </summary>
	const string GiveFocus = """
		function () {
			const now = document.activeElement;
			if (this.isConnected && (now === null || now === document.body)) this.focus({ preventScroll: true });
		}
		""";

	/// <summary>
	/// Calls <paramref name="method"/> with <paramref name="parameters"/>; a failure is a document that went (the group
	/// went with it).
	/// </summary>
	async Task TryAsync(string method, string parameters)
	{
		try
		{
			await call(method, parameters);
		}
		catch (Exception)
		{
			// The element's document went.
		}
	}

	/// <summary>A JSON object of what <paramref name="write"/> writes.</summary>
	static string Json(Action<Utf8JsonWriter> write)
	{
		using var buffer = new MemoryStream();
		using (var writer = new Utf8JsonWriter(buffer))
		{
			writer.WriteStartObject();
			write(writer);
			writer.WriteEndObject();
		}
		return Encoding.UTF8.GetString(buffer.ToArray());
	}
}
