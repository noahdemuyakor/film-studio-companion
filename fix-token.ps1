# Restarts the Film Studio bridge with your saved token, then copies that token so you can paste it.
$token = [Environment]::GetEnvironmentVariable('FSC_BRIDGE_TOKEN', 'User')
if (-not $token) { Write-Host "No saved token found. Run 'Install autostart' first."; return }
foreach ($c in Get-NetTCPConnection -LocalPort 4317 -State Listen -ErrorAction SilentlyContinue) {
  $p = Get-CimInstance Win32_Process -Filter "ProcessId=$($c.OwningProcess)"
  if ($p.CommandLine -like '*fsc-bridge.mjs*') { Stop-Process -Id $p.ProcessId -Force }
  else { Write-Host "Another program is using port 4317: $($p.Name). Close it, then run this again."; return }
}
$env:Path += ";$env:USERPROFILE\.local\bin"
$env:FSC_BRIDGE_TOKEN = $token
$env:PORT = '4317'
Start-Process node -ArgumentList "`"$PSScriptRoot\bridge\fsc-bridge.mjs`"" -WorkingDirectory $PSScriptRoot -WindowStyle Hidden
Start-Sleep -Seconds 2
Set-Clipboard $token
Write-Host "Ready. In the app: click the Bridge token box, press Ctrl+A, then Ctrl+V, then Save & check."
