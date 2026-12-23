# Creates, starts, finds and closes the other windows. Each one is a Herdr process with its own
# folder, <main>/data/windows/<id>. Reads a JSON request file, deletes it, prints one JSON.
# Keep this file ASCII: Windows PowerShell reads it in the system's code page.
param([Parameter(Mandatory)][string]$Request)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
$utf8 = New-Object Text.UTF8Encoding $false

function Out-Json($value) { [Console]::Out.Write((ConvertTo-Json $value -Depth 6 -Compress)) }

function Add-Native {
  Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices; using System.Text;
public static class Win {
  [StructLayout(LayoutKind.Sequential)] public struct P { public int X, Y; }
  [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr h, ref P p);
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(P p);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint f);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint id);
  [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr h, uint f);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int c, uint f);
}
'@
  # Real pixels on every monitor, whatever its scale.
  [void][Win]::SetThreadDpiAwarenessContext([IntPtr](-4))
}

function Get-Folder([string]$id) {
  if ($id -notmatch '^w\d{1,4}$') { throw "Not a window: $id" }
  Join-Path $script:root $id
}

# The Herdr a file names, or null. A process id alone could belong to another program by now.
function Get-Herdr([string]$file) {
  if (-not (Test-Path -LiteralPath $file)) { return $null }
  if ([IO.File]::ReadAllText($file) -notmatch '^(\d{1,10}) (\d{1,19})\s*$') { return $null }
  $id, $start = $matches[1], $matches[2]
  $p = Get-Process -Id $id -ErrorAction SilentlyContinue
  if ($p -and $p.ProcessName -eq 'herdr-app' -and "$($p.StartTime.Ticks)" -eq $start) { return $p }
  $null
}
function Get-Running([string]$id) { Get-Herdr (Join-Path (Get-Folder $id) 'window.pid') }
function Get-Main { Get-Herdr (Join-Path $script:root 'main.pid') }

# By its full path: a bare name could be answered by the folder Herdr happens to run in.
function Get-Exe {
  $exe = (Get-Command herdr-app.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
  if (-not $exe) { $exe = Join-Path $env:LOCALAPPDATA 'Programs\herdr-app\herdr-app.exe' }
  $exe
}

function Copy-Mirror([string]$from, [string]$to) {
  if (-not (Test-Path -LiteralPath $from)) { return }
  # Herdr writes the .d.ts and jsconfig itself, in every home. /XJ: a link inside is not followed.
  & robocopy $from $to /MIR /XJ /NJH /NJS /NP /NFL /NDL /R:2 /W:1 /XF gpui-kit.d.ts herdr.d.ts jsconfig.json | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "Could not copy $from" }
  $global:LASTEXITCODE = 0
}

function Sync-Home([string]$folder, $mods) {
  foreach ($name in 'themes', 'fonts') { Copy-Mirror (Join-Path $script:main $name) (Join-Path $folder $name) }
  foreach ($mod in @($mods) + 'windows' | Select-Object -Unique) {
    if ($mod -notmatch '^[A-Za-z0-9_][\w.-]*$') { throw "Not a mod: $mod" }
    Copy-Mirror (Join-Path $script:main "mods\$mod") (Join-Path $folder "mods\$mod")
  }
  # 0.1.0 linked these to the main window's; a mod can't write through a link.
  foreach ($box in 'inbox', 'outbox') {
    $link = Get-Item -LiteralPath (Join-Path $folder "data\sqlserver\$box") -Force -ErrorAction SilentlyContinue
    if ($link -and ($link.Attributes -band [IO.FileAttributes]::ReparsePoint)) { $link.Delete() }
  }
}

function Show-Window($p, $at) {
  Add-Native
  for ($i = 0; $i -lt 40 -and $p.MainWindowHandle -eq 0; $i++) { Start-Sleep -Milliseconds 100; $p.Refresh() }
  if ($p.MainWindowHandle -eq 0) { return }
  if ([Win]::IsIconic($p.MainWindowHandle)) { [void][Win]::ShowWindow($p.MainWindowHandle, 9) }
  if ($at) { [void][Win]::SetWindowPos($p.MainWindowHandle, 0, $at.x, $at.y, 0, 0, 0x15) }
  # Its monitor is gone: back to a corner of the main one.
  if ([Win]::MonitorFromWindow($p.MainWindowHandle, 0) -eq 0) { [void][Win]::SetWindowPos($p.MainWindowHandle, 0, 60, 60, 0, 0, 0x15) }
  [void][Win]::SetForegroundWindow($p.MainWindowHandle)
}

function Start-Window([string]$id) {
  $folder = Get-Folder $id
  $env:HERDR_APP_HOME = $folder -replace '\\', '/'
  $p = Start-Process -FilePath (Get-Exe) -PassThru
  [IO.File]::WriteAllText((Join-Path $folder 'window.pid'), "$($p.Id) $($p.StartTime.Ticks)")
  $p
}

# Links are removed as links: following one would empty the main window's folder.
function Remove-Tree([string]$folder) {
  if ([IO.File]::GetAttributes($folder) -band [IO.FileAttributes]::ReparsePoint) { [IO.Directory]::Delete($folder); return }
  foreach ($item in Get-ChildItem -LiteralPath $folder -Force) {
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { $item.Delete() }
    elseif ($item.PSIsContainer) { Remove-Tree $item.FullName }
    else { $item.Attributes = 'Normal'; $item.Delete() }
  }
  [IO.Directory]::Delete($folder)
}

try {
  $r = [IO.File]::ReadAllText($Request, $utf8) | ConvertFrom-Json
  [IO.File]::Delete($Request)
  $main = [IO.Path]::GetFullPath($r.main); $root = Join-Path $main 'data\windows'
  switch ($r.do) {
    'list' {
      # The process that ran this script's parent is the main Herdr: its start tells one session from the next.
      $parent = (Get-CimInstance Win32_Process -Filter "ProcessId=$PID").ParentProcessId
      $p = Get-Process -Id $parent -ErrorAction SilentlyContinue
      $open = @(Get-ChildItem -LiteralPath $root -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^w\d+$' -and (Get-Running $_.Name) } | ForEach-Object Name)
      Out-Json @{ open = $open; session = $(if ($p) { "$($p.Id) $($p.StartTime.Ticks)" } else { '' }) }
    }
    # What became of the requests a window copied (relay.js).
    'relay' {
      $from = Join-Path (Get-Folder $r.id) 'data\sqlserver'; $to = Join-Path $main 'data\sqlserver'
      foreach ($id in @($r.seen) + @($r.taken) + @($r.answers)) { if ($id -and $id -cnotmatch '^[a-z0-9]{6,40}$') { throw "Not a request: $id" } }
      foreach ($id in @($r.seen)) { if ($id) { [IO.File]::WriteAllText("$to\inbox\$id.seen", '') } }
      foreach ($id in @($r.taken)) { if ($id) { [IO.File]::Delete("$to\inbox\$id.json"); [IO.File]::Delete("$to\inbox\$id.seen") } }
      foreach ($id in @($r.answers)) {
        if (-not $id) { continue }
        [void](New-Item -ItemType Directory -Force "$to\outbox")
        [IO.File]::Delete("$to\outbox\$id.json"); [IO.File]::Move("$from\outbox\$id.json", "$to\outbox\$id.json")
      }
      Out-Json @{ ok = $true }
    }
    'open' {
      $folder = Get-Folder $r.id; $p = Get-Running $r.id
      if (-not $p) {
        foreach ($name in 'mods', 'layouts', 'inbox') { [void](New-Item -ItemType Directory -Force (Join-Path $folder $name)) }
        Sync-Home $folder $r.mods
        foreach ($file in $r.files.PSObject.Properties) {
          if ($file.Name -notmatch '^(layouts/)?[\w.-]+\.json$') { throw "Not a file of a window: $($file.Name)" }
          [IO.File]::WriteAllText((Join-Path $folder $file.Name), $file.Value, $utf8)
        }
        $notes = Join-Path $main 'update-notes.json'
        if (Test-Path -LiteralPath $notes) { Copy-Item -LiteralPath $notes $folder -Force }
        $p = Start-Window $r.id
      }
      if ($r.show -or $r.at) { Show-Window $p $r.at }
      Out-Json @{ ok = $true; pid = $p.Id }
    }
    'sync' { Sync-Home (Get-Folder $r.id) $r.mods; Out-Json @{ ok = $true } }
    'close' { $p = Get-Running $r.id; if ($p) { [void]$p.CloseMainWindow(); [void]$p.WaitForExit(8000) }; Out-Json @{ ok = -not (Get-Running $r.id) } }
    'remove' {
      $p = Get-Running $r.id
      if ($p) { [void]$p.CloseMainWindow(); if (-not $p.WaitForExit(8000)) { throw 'The window did not close' } }
      $folder = Get-Folder $r.id
      if (Test-Path -LiteralPath $folder) { Remove-Tree $folder }
      Out-Json @{ ok = $true }
    }
    # What is under a point of window $r.id, given in that window's own pixels.
    'under' {
      Add-Native
      $h = (Get-Running $r.id).MainWindowHandle; $scale = [Win]::GetDpiForWindow($h) / 96
      $at = New-Object Win+P; $at.X = [int]($r.x * $scale); $at.Y = [int]($r.y * $scale)
      [void][Win]::ClientToScreen($h, [ref]$at)
      $over = [uint32]0; [void][Win]::GetWindowThreadProcessId([Win]::GetAncestor([Win]::WindowFromPoint($at), 2), [ref]$over)
      $hit = Get-ChildItem -LiteralPath $root -Directory | Where-Object { $_.Name -match '^w\d+$' } | Where-Object { $p = Get-Running $_.Name; $p -and $p.Id -eq $over } | Select-Object -First 1
      $isMain = $false
      if (-not $hit) { $p = Get-Main; $isMain = [bool]($p -and $p.Id -eq $over) }
      Out-Json @{ window = $(if ($hit) { $hit.Name } else { $null }); main = $isMain; x = $at.X; y = $at.Y }
    }
    # A command in the main window.
    'main' {
      $env:HERDR_APP_HOME = $main -replace '\\', '/'
      $arguments = @('do', [string]$r.command); foreach ($a in $r.args.PSObject.Properties) { $arguments += "--$($a.Name)"; $arguments += [string]$a.Value }
      # A windowed program: PowerShell only waits for it when told to.
      foreach ($a in $arguments) { if ($a -match '["\s]') { throw "Not a plain argument: $a" } }
      $done = Start-Process -FilePath (Get-Exe) -ArgumentList $arguments -Wait -PassThru -WindowStyle Hidden
      if ($r.show) { $p = Get-Main; if ($p) { Show-Window $p } }
      Out-Json @{ ok = $done.ExitCode -eq 0 }
    }
    'alive' {
      Out-Json @{ alive = [bool](Get-Main) }
    }
    default { throw "Unknown request: $($r.do)" }
  }
} catch {
  Out-Json @{ error = "$($_.Exception.Message)" }
}
