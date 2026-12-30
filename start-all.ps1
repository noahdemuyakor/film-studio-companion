# Starts the bridge and the studio in the background. Safe to run twice: anything already running is left alone.
$env:Path += ";$env:USERPROFILE\.local\bin"
$env:FSC_BRIDGE_TOKEN = [Environment]::GetEnvironmentVariable('FSC_BRIDGE_TOKEN', 'User')
$env:PORT = '4317'
function Listening($port) { [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) }
if (-not (Listening 4317)) { Start-Process node -ArgumentList "`"$PSScriptRoot\bridge\fsc-bridge.mjs`"" -WorkingDirectory $PSScriptRoot -WindowStyle Hidden }
if (-not (Listening 5181)) { Start-Process node -ArgumentList "`"$PSScriptRoot\serve.mjs`"" -WorkingDirectory $PSScriptRoot -WindowStyle Hidden }
Start-Sleep -Seconds 3
Start-Process "http://127.0.0.1:5181/"
