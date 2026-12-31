// On Windows there is no sh, so what the scripts in source.js and agents/ do elsewhere is done by
// PowerShell there. It comes with Windows, as version 5.1, and nothing has to be installed. In a script,
// $a holds what it was given. Paths are handed over with "/", which Windows takes as well as "\".
import { exec } from "herdr";

/** A word for PowerShell. It also takes the curly quotes for quotes, and a " would have to get through
 * two programs' ways to read a command line. */
const word = (text) => {
  const quoted = `'${String(text).replace(/['\u2018-\u201b]/g, "$&$&")}'`;
  return quoted.includes('"') ? `${quoted.replace(/"/g, "\ue000")}.Replace([char]0xE000, [char]34)` : quoted;
};

/** Runs a program with its words, as a line for PowerShell's -Command. */
export const powerLine = (argv) => `& ${argv.map(word).map((one) => (one.endsWith("'") ? one : `(${one})`)).join(" ")}`;

export const power = (script, args, on, more = {}) => exec("powershell.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", `$a = @(${args.map(word).join(", ")})\n${BASE}${script}\nexit 0`], { on, ...more });

// What is said goes out as bytes: a Windows of another language would write it in its own letters.
const BASE = String.raw`$ErrorActionPreference = 'SilentlyContinue'; $ProgressPreference = 'SilentlyContinue'
$sink = [Console]::OpenStandardOutput()
function say($text) { $b = [Text.Encoding]::UTF8.GetBytes([string]$text + [char]10); $sink.Write($b, 0, $b.Length) }
function stop($text, $code) { [Console]::Error.WriteLine($text); exit $code }
$user = $env:USERPROFILE; if (!$user) { $user = $HOME }
function given($name) { $v = [Environment]::GetEnvironmentVariable($name); if (!$v) { $v = [Environment]::GetEnvironmentVariable($name, 'User') }; $v }
function fwd($path) { ([string]$path) -replace '^\\\\\?\\', '' -replace '\\', '/' }
# A path as it may be written: from the home folder, as a link has it, or as Git's own shell writes it.
function full($path) {
  if ($path -match '^~($|[\\/])') { return $user + $path.Substring(1) }
  if ($path -match '^/([A-Za-z]):?(/.*)$') { return $Matches[1] + ':' + $Matches[2] }; $path
}
function same($one, $other) { (fwd $one).TrimEnd('/') -eq (fwd $other).TrimEnd('/') }
# The agent goes on writing while its record is read.
function open($path) { try { [IO.File]::Open($path, 'Open', 'Read', 'ReadWrite, Delete') } catch { $null } }
function text($path, $most = 1048576) {
  $f = open $path; if (!$f) { return '' }
  $b = New-Object byte[] $most; $n = $f.Read($b, 0, $most); $f.Dispose(); [Text.Encoding]::UTF8.GetString($b, 0, $n)
}
function first($path) { (text $path 3000).Split([char]10)[0].TrimEnd() }
# One text in JSON. Dates have to stay as they are written, which not every PowerShell's own reader does.
function field($json, $name) {
  $found = [regex]::Match($json, '\x22' + $name + '\x22\s*:\s*\x22((?:[^\x22\\]|\\.)*)\x22'); if ($found.Success) { [regex]::Unescape($found.Groups[1].Value) }
}
function folders($path) { Get-ChildItem -LiteralPath $path -Directory }
# What stands at a place in each of some folders.
function within($folders, $place) { foreach ($one in $folders) { Get-Item -LiteralPath ($one.FullName + '/' + $place) -Force } }
# A folder's list is behind on files that are still being written, so the latest are asked themselves.
function newest($files, $most) {
  $files | Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 200 | ForEach-Object { $_.Refresh(); $_ } | Sort-Object LastWriteTimeUtc -Descending | Select-Object -First $most
}
`;

/** Begins a script that looks for a record. $a[0] is the program in the terminal. An agent may run in a
 * child of it, or be what started it. Windows doesn't say which files a program holds open, nor what
 * was set for it. */
export const FAMILY = String.raw`$all = @(Get-CimInstance Win32_Process)
$ours = @($all | Where-Object { $_.ProcessId -eq $a[0] })
for ($n = 0; $n -lt $ours.Count; $n++) {
  $up = $ours[$n]; $ours += @($all | Where-Object { $_.ParentProcessId -eq $up.ProcessId -and $_.CreationDate -ge $up.CreationDate -and $ours -notcontains $_ })
}
$pids = @($a[0]) + @($ours | Select-Object -Skip 1 | ForEach-Object { $_.ProcessId })
$low = $ours[0]; for ($n = 0; $low -and $n -lt 3; $n++) {
  $low = $all | Where-Object { $_.ProcessId -eq $low.ParentProcessId -and $_.CreationDate -le $low.CreationDate } | Select-Object -First 1
  if ($low) { $pids += $low.ProcessId }
}
$began = 0; if ($ours) { $began = [long][Math]::Floor(($ours[0].CreationDate.ToUniversalTime() - [datetime]'1970-01-01').TotalSeconds) }
`;

/** Lets a script ask a database: sql <file> <statement> gives the rows, or nothing with $wrong set.
 * What Windows has itself comes last, as it takes a second to get ready each time. */
export const SQL = String.raw`$wrong = ''
function quoted($text) { [char]34 + ([regex]::Replace($text, '(\\*)(\x22|$)', { param($m) $m.Groups[1].Value * 2 + $(if ($m.Groups[2].Value) { '\' + [char]34 }) })) + [char]34 }
function ran($program, $words) {
  $i = New-Object Diagnostics.ProcessStartInfo; $i.FileName = $program; $i.Arguments = (@($words | ForEach-Object { quoted $_ }) -join ' ')
  $i.UseShellExecute = $false; $i.CreateNoWindow = $true; $i.RedirectStandardOutput = $true; $i.RedirectStandardError = $true
  $i.StandardOutputEncoding = New-Object Text.UTF8Encoding $false
  try { $p = [Diagnostics.Process]::Start($i) } catch { return $null }
  $bad = $p.StandardError.ReadToEndAsync(); $out = $p.StandardOutput.ReadToEnd(); $p.WaitForExit()
  if ($p.ExitCode -eq 0) { return $out.Replace([string][char]13 + [char]10, [string][char]10) }
  $script:wrong = $bad.Result.Trim(); $null
}
function own_sql($db, $ask) {
  if (!('Quiet.Db' -as [type])) { Add-Type -Namespace Quiet -Name Db -MemberDefinition @'
[DllImport(~winsqlite3~)] public static extern int sqlite3_open_v2(byte[] file, out IntPtr db, int flags, IntPtr vfs);
[DllImport(~winsqlite3~)] public static extern int sqlite3_busy_timeout(IntPtr db, int ms);
[DllImport(~winsqlite3~)] public static extern int sqlite3_prepare_v2(IntPtr db, byte[] sql, int most, out IntPtr row, IntPtr rest);
[DllImport(~winsqlite3~)] public static extern int sqlite3_step(IntPtr row);
[DllImport(~winsqlite3~)] public static extern IntPtr sqlite3_column_text(IntPtr row, int at);
[DllImport(~winsqlite3~)] public static extern int sqlite3_column_bytes(IntPtr row, int at);
[DllImport(~winsqlite3~)] public static extern int sqlite3_finalize(IntPtr row);
[DllImport(~winsqlite3~)] public static extern int sqlite3_close(IntPtr db);
[DllImport(~winsqlite3~)] public static extern IntPtr sqlite3_errmsg(IntPtr db);
'@.Replace('~', [string][char]34) }
  $h = $s = [IntPtr]::Zero; $none = [IntPtr]::Zero; $rows = New-Object Text.StringBuilder; $done = 1
  if ([Quiet.Db]::sqlite3_open_v2([Text.Encoding]::UTF8.GetBytes($db + [char]0), [ref]$h, 1, $none) -eq 0) {
    [void][Quiet.Db]::sqlite3_busy_timeout($h, 3000)
    if ([Quiet.Db]::sqlite3_prepare_v2($h, [Text.Encoding]::UTF8.GetBytes($ask + [char]0), -1, [ref]$s, $none) -eq 0) {
      while (($done = [Quiet.Db]::sqlite3_step($s)) -eq 100) {
        $at = [Quiet.Db]::sqlite3_column_text($s, 0); $b = New-Object byte[] ([Quiet.Db]::sqlite3_column_bytes($s, 0))
        if ($b.Length) { [Runtime.InteropServices.Marshal]::Copy($at, $b, 0, $b.Length) }
        [void]$rows.Append([Text.Encoding]::UTF8.GetString($b)).Append([char]10)
      }
    }
    if ($done -ne 101) { $script:wrong = [Runtime.InteropServices.Marshal]::PtrToStringAnsi([Quiet.Db]::sqlite3_errmsg($h)) }
    [void][Quiet.Db]::sqlite3_finalize($s)
  }
  [void][Quiet.Db]::sqlite3_close($h)
  if ($done -eq 101) { return $rows.ToString() }
  if (!$script:wrong) { $script:wrong = 'sqlite3 or Python is needed to read this conversation' }; $null
}
$python = 'import sqlite3, sys, urllib.parse
base = sqlite3.connect(''file:'' + urllib.parse.quote(sys.argv[1]) + ''?mode=ro'', uri=True, timeout=3)
for row in base.execute(sys.argv[2]): print('''' if row[0] is None else row[0])'
$node = 'const base = new (require(''node:sqlite'').DatabaseSync)(process.argv[1], { readOnly: true }); base.exec(''pragma busy_timeout = 3000'')
process.stdout.write(base.prepare(process.argv[2]).all().map((row) => (Object.values(row)[0] ?? '''') + String.fromCharCode(10)).join(''''))'
function sql($db, $ask) {
  foreach ($one in 'sqlite3', 'python', 'py', 'node') {
    $program = Get-Command $one -CommandType Application | Select-Object -First 1; if (!$program) { continue }
    if ($one -eq 'sqlite3') { $words = '-batch', '-init', 'NUL', '-readonly', '-cmd', '.timeout 3000', $db, $ask }
    elseif ($one -eq 'node') { $words = '-e', $node, $db, $ask } else { $words = '-I', '-X', 'utf8', '-c', $python, (fwd $db), $ask }
    $out = ran $program.Source $words; if ($null -ne $out) { return $out }
  }
  own_sql $db $ask
}
`;
