// Where a web view's model starts (PageModel): a window just opened, or the window's table as the web view before it
// left it when its browser had ended and the table needed a new one (`WindowEffect.Recreate`), with the effects still
// to run, which the window hands to the next web view (PiWindow, PageHost).
namespace Pi.Core;

/// <summary>
/// Where a web view's model starts: the window's table as <paramref name="Machine"/> says, running
/// <paramref name="Effects"/> first.
/// </summary>
public sealed record WindowStart(WindowMachine Machine, IReadOnlyList<WindowEffect> Effects)
{
	/// <summary>A window just opened: connecting, asking the channel.</summary>
	public static WindowStart Opened() => new(WindowMachine.Opened(), [new WindowEffect.Ask()]);
}
