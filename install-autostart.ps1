# Run once: makes Film Studio start when you sign in to Windows.
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Write-Host "Node.js isn't installed. Install it from nodejs.org, then run this again."; return }
if (-not [Environment]::GetEnvironmentVariable('FSC_BRIDGE_TOKEN', 'User')) {
  $bytes = New-Object byte[] 24
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $token = [Convert]::ToBase64String($bytes).Replace('+','-').Replace('/','_')
  [Environment]::SetEnvironmentVariable('FSC_BRIDGE_TOKEN', $token, 'User')
  Set-Clipboard $token
  Write-Host "A new bridge token is on your clipboard. Paste it into Settings > Local bridge, then Save & check."
}
$link = Join-Path ([Environment]::GetFolderPath('Startup')) 'Film Studio.lnk'
$s = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
$s.TargetPath = 'powershell.exe'
$s.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$PSScriptRoot\start-all.ps1`""
$s.WorkingDirectory = $PSScriptRoot
$s.Save()
Write-Host "Done. Film Studio will start when you sign in. Starting it now..."
& "$PSScriptRoot\start-all.ps1"
