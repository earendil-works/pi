# Checks and drives the app's window (the Debug build's Pi.exe, PI_APP) with real Windows input, by hand from the Mac
# (`tools/vm input`; the UI tests do the same in C#). Runs in the desktop session (tools/vm runs it through
# desktop-run.ps1): SendMessage and SendInput cannot reach a window in another session.
# Points are client coordinates in DIPs (the page's CSS pixels at the default text size).
#   input.ps1 hittest 100,20 300,20 ...   what Windows answers to WM_NCHITTEST there (caption = drags the window)
#   input.ps1 click 100,20                a left click
#   input.ps1 key F11                     presses a key (a System.Windows.Forms.Keys name) with the window in front
#   input.ps1 drag 400,20 120,80          press at a point, move by dx,dy, release; prints the window rectangle before and after
param([Parameter(Mandatory)] [string]$Command, [Parameter(ValueFromRemainingArguments)] [string[]]$Points)
$ErrorActionPreference = 'Stop'
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class U {
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr h, ref POINT p);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, int dx, int dy, uint data, UIntPtr extra);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
}
"@
# Physical pixels everywhere: a DPI-unaware process gets scaled (virtualized) window and cursor coordinates.
[void][U]::SetProcessDpiAwarenessContext([IntPtr](-4))
# The Debug build's window only (PI_APP, which tools/vm sets): a published app a measure runs is another Pi.
$hwnd = (Get-Process Pi -ErrorAction SilentlyContinue |
  Where-Object { $_.Path -eq $env:PI_APP -and $_.MainWindowHandle -ne 0 } | Select-Object -First 1).MainWindowHandle
if (-not $hwnd) { throw "the Debug build's Pi has no window (tools/vm run)" }
$scale = [U]::GetDpiForWindow($hwnd) / 96.0

function Screen([string]$point) {
  $x, $y = $point -split ',' | ForEach-Object { [double]$_ }
  $p = New-Object U+POINT
  $p.X = [int][Math]::Round($x * $scale); $p.Y = [int][Math]::Round($y * $scale)
  [void][U]::ClientToScreen($hwnd, [ref]$p)
  $p
}
function WindowRect { $r = New-Object U+RECT; [void][U]::GetWindowRect($hwnd, [ref]$r); "$($r.Left),$($r.Top) $($r.Right - $r.Left)x$($r.Bottom - $r.Top)" }
$names = @{ 0 = 'nowhere'; 1 = 'client'; 2 = 'caption'; 3 = 'sysmenu'; 8 = 'minimize'; 9 = 'maximize'; 12 = 'top'; 13 = 'topleft'; 14 = 'topright'; 20 = 'close'; -1 = 'transparent' }
$LEFTDOWN = 0x2; $LEFTUP = 0x4

switch ($Command) {
  'hittest' {
    foreach ($point in $Points) {
      $p = Screen $point
      $code = [int][U]::SendMessage($hwnd, 0x84, [IntPtr]::Zero, [IntPtr](($p.Y -shl 16) -bor ($p.X -band 0xffff)))
      $name = $names[$code]; if (-not $name) { $name = "$code" }
      "$point $name"
    }
  }
  'click' {
    [void][U]::SetForegroundWindow($hwnd)
    $p = Screen $Points[0]
    [void][U]::SetCursorPos($p.X, $p.Y); Start-Sleep -Milliseconds 100
    [U]::mouse_event($LEFTDOWN, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 50
    [U]::mouse_event($LEFTUP, 0, 0, 0, [UIntPtr]::Zero)
    "clicked $($Points[0])"
  }
  'drag' {
    [void][U]::SetForegroundWindow($hwnd)
    "before $(WindowRect)"
    $p = Screen $Points[0]
    $dx, $dy = $Points[1] -split ',' | ForEach-Object { [double]$_ * $scale }
    [void][U]::SetCursorPos($p.X, $p.Y); Start-Sleep -Milliseconds 100
    [U]::mouse_event($LEFTDOWN, 0, 0, 0, [UIntPtr]::Zero)
    for ($i = 1; $i -le 10; $i++) {
      Start-Sleep -Milliseconds 30
      [void][U]::SetCursorPos($p.X + [int]($dx * $i / 10), $p.Y + [int]($dy * $i / 10))
    }
    Start-Sleep -Milliseconds 100
    [U]::mouse_event($LEFTUP, 0, 0, 0, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 300
    "after  $(WindowRect)"
  }
  'key' {
    Add-Type -AssemblyName System.Windows.Forms
    [void][U]::SetForegroundWindow($hwnd); Start-Sleep -Milliseconds 100
    $vk = [byte][System.Windows.Forms.Keys]$Points[0]
    [U]::keybd_event($vk, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 50
    [U]::keybd_event($vk, 0, 2, [UIntPtr]::Zero)
    "pressed $($Points[0])"
  }
  default { throw "unknown command $Command" }
}
