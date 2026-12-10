// The host bridge's calls into one web view (the scripts and the message rules: HostBridge.cs; the spec: ERNDL-1474),
// without WebView2: it runs each script through the web view's runner (`Pi/PageHost.cs` gives it WebView2's
// `ExecuteScriptAsync`). It numbers the values it sends: the number grows with each `hello` and `values` and never
// starts again for this web view, also not at a sign-in, so a number of the document before never counts for the next.
// Each new document is asked for `ready` with the app's `hello` (`Hello`): the current values with a new number, which
// it returns (PageLink tells the pointer, the model the state machine). A change goes to the document there now as
// `values`. Shown anyway (ERNDL-1474, section 5), the bridge falls silent (`Speak`): it drops what still waits to go
// out and sends nothing, no `hello`, change or pointer, until it speaks again.
//
// The pointer in the titlebar area goes as `pointer`, in its place among the messages:
//
// - One pointer's place waits in the queue at a time, however fast the pointer moves.
// - A newer pointer takes that place over while nothing was sent behind it.
// - Else the newer pointer takes a place at the end, and the one before goes nowhere when its turn comes.
//
// So the latest pointer goes once the one before was run, in order with the other messages.
//
// The scripts go out one after the other, in the order sent: each is run once the one before was (WebView2 promises no
// order between scripts in flight), so a pointer given again after a `hello` reaches the page after it, and the page
// takes no pointer before its first `hello` (ERNDL-1474, section 4, the host's rule 4). A script that failed holds up
// none after it. Every script sent to the document is observed, also one that fails before it returns a task, with the
// number of its values and whether it is a `hello`: how it ended goes to the window's model (PageModel) on a later turn
// (PageLink), which decides by state what it means; a script that goes nowhere (the Pi trusted changed, or the bridge
// fell silent, while it waited) ends as one that ran, since it can no longer fail. A pointer's script is observed with
// the number of the values sent before it: its failure goes to the model as any script's, and to the pointer
// (PagePointer), which gives it again at the next look if it is still the latest. A script that throws in the page
// completes all the same (WebView2 gives `null`, as for one that found another origin), so the app cannot tell: the
// scripts throw only in a page that replaced what they use (README, Known limits).
namespace Pi.Core;

/// <summary>The bridge to the page in one web view: gives the page the app's messages, numbered and in order.</summary>
/// <param name="run">Runs a script in the document there (WebView2's <c>ExecuteScriptAsync</c>).</param>
/// <param name="scriptSent">
/// Observes each script with values sent to the document there, with the number of its values and whether it is a
/// <c>hello</c>.
/// </param>
/// <param name="pointerSent">
/// Observes each pointer's script, with the number of the values sent before it and whether it is still the latest
/// pointer.
/// </param>
public sealed class WebViewBridge(
	Func<string, Task> run,
	Action<Task, long, bool> scriptSent,
	Action<Task, long, Func<bool>> pointerSent)
{
	SafeAreas? areas;
	Uri? origin;
	/// <summary>Whether the bridge speaks to the page: silent, it sends nothing.</summary>
	bool speaks = true;
	/// <summary>
	/// How many times the Pi trusted was set or the bridge fell silent: a script waiting to run goes nowhere once that
	/// changed.
	/// </summary>
	int connection;
	/// <summary>The number of the values sent last: it grows with each, never starting again.</summary>
	long sequence;
	/// <summary>The script sent last: the next one runs once it was run.</summary>
	Task last = Task.CompletedTask;
	/// <summary>The pointer given last, which the pointer's place in the queue sends when its turn comes.</summary>
	(long Ask, CssPoint? At) pointer;
	/// <summary>
	/// The pointer's place still waiting in the queue, by its number; none once it ran or went nowhere.
	/// </summary>
	long? waiting;
	/// <summary>How many places the pointer took in the queue.</summary>
	long places;
	/// <summary>
	/// The pointer's place in the queue as sent: while it is the queue's last, nothing was sent behind it.
	/// </summary>
	Task waitingPlace = Task.CompletedTask;

	/// <summary>
	/// The Pi whose page gets the messages: documents on other origins get none. None while no Pi is trusted. A script
	/// still waiting for the one before it (a pointer among them) is the sign-in's before: it goes nowhere (the origin's
	/// guard cannot tell two sign-ins to the same Pi apart).
	/// </summary>
	public void Trust(Uri? trusted)
	{
		origin = trusted;
		connection++;
		waiting = null;
	}

	/// <summary>
	/// Whether the bridge speaks to the page (<paramref name="speaking"/>): falling silent, what still waits to go out
	/// goes nowhere (a pointer among it), and nothing is sent until it speaks again.
	/// </summary>
	public void Speak(bool speaking)
	{
		if (speaks && !speaking)
		{
			connection++;
			waiting = null;
		}
		speaks = speaking;
	}

	/// <summary>
	/// Takes <paramref name="next"/> as the values: in the next <c>hello</c>, and as a change now (changed values only:
	/// TitlebarLayout gives no others).
	/// </summary>
	public void Update(SafeAreas next)
	{
		areas = next;
		if (TakeNumber() is { } number) Send(HostBridge.Values(next, number, origin!), number, hello: false);
	}

	/// <summary>
	/// Numbers the current values anew: the number, none before any values, while no Pi is trusted or while silent. The
	/// send it is taken for carries it (a change, or a <c>hello</c>).
	/// </summary>
	long? TakeNumber() => areas is null || origin is null || !speaks ? null : ++sequence;

	/// <summary>
	/// Sends the document there the app's <c>hello</c>: the current values with a new number, which it returns; none
	/// before any values, while no Pi is trusted or while silent (nothing sent). The document's ready with that number
	/// or a later one answers it.
	/// </summary>
	public long? Hello()
	{
		if (TakeNumber() is not { } number) return null;
		Send(HostBridge.Hello(areas!, number, origin!), number, hello: true);
		return number;
	}

	/// <summary>
	/// Gives the page the pointer numbered <paramref name="ask"/> at <paramref name="at"/> (none: it left the area), in
	/// its place among the messages. One place waits at a time: a newer pointer takes it over while nothing was sent
	/// behind it, else it takes a place of its own at the end and the one before goes nowhere. Nothing while signed
	/// out or silent.
	/// </summary>
	public void Pointer(long ask, CssPoint? at)
	{
		if (origin is not { } trusted || !speaks) return;
		pointer = (ask, at);
		if (waiting is not null && last == waitingPlace) return;
		long place = ++places;
		// Set before the place is sent, and its task kept after: with nothing in flight, the place runs inside `Send`.
		waiting = place;
		long sent = 0;
		var placed = Send(() =>
		{
			if (waiting != place) return null;
			waiting = null;
			sent = pointer.Ask;
			return HostBridge.Pointer(pointer.Ask, pointer.At, trusted);
		});
		pointerSent(placed, sequence, () => pointer.Ask == sent);
		waitingPlace = placed;
	}

	/// <summary>
	/// Sends <paramref name="source"/>, with the values numbered <paramref name="number"/> (a <c>hello</c>'s if
	/// <paramref name="hello"/>), to the document there once the script before it was run; observed.
	/// </summary>
	void Send(string source, long number, bool hello) => scriptSent(Send(() => source), number, hello);

	/// <summary>
	/// Sends the script <paramref name="source"/> makes, when its turn comes (none: nothing), to the document there once
	/// the script before it was run; its task, to observe.
	/// </summary>
	Task Send(Func<string?> source)
	{
		var sent = RunAfterAsync(last, source, connection);
		last = sent;
		return sent;
	}

	/// <summary>
	/// Runs the script <paramref name="source"/> makes once <paramref name="before"/> was run, whether it failed or not,
	/// if the Pi trusted is still the one of <paramref name="sentIn"/> and the bridge did not fall silent since.
	/// </summary>
	async Task RunAfterAsync(Task before, Func<string?> source, int sentIn)
	{
		try
		{
			await before;
		}
		catch (Exception)
		{
			// Observed with its own script.
		}
		if (sentIn != connection || source() is not { } made) return;
		// WebView2 may refuse at once (a closed web view): the same failure as a task's.
		await run(made);
	}
}
