# Saves the TomTom key for Hybrid Pakistan Maps, run by "TomTom Key Lagayein.bat".
# 1. takes the key from the clipboard (copy it on developer.tomtom.com first), or asks for it
# 2. checks it with TomTom (asks for one Lahore traffic tile)
# 3. saves it in server\data\tomtom_key.txt (stays on this computer; server\data is never uploaded)
# 4. restarts the website so the server uses it, and checks that live traffic is on
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$file = Join-Path $root 'server\data\tomtom_key.txt'
$shape = '^[A-Za-z0-9]{20,64}$'

function Test-Key($k) {
  try {
    $u = "https://api.tomtom.com/traffic/map/4/tile/flow/relative0/12/2894/1670.png?key=$k"   # a Lahore traffic tile
    Invoke-WebRequest $u -UseBasicParsing -TimeoutSec 20 | Out-Null; return 'ok'
  } catch {
    $code = $_.Exception.Response.StatusCode.value__
    if ($code -in 401, 403) { return 'bad' }
    return 'net'
  }
}

Write-Host ''
$key = ''
try { $key = ((Get-Clipboard -Raw) -as [string]).Trim() } catch {}
if ($key -match $shape) {
  Write-Host "  Clipboard se key mil gayi: $($key.Substring(0,4))****"
} else {
  Write-Host '  Clipboard mein key nahi mili.'
  Write-Host '  developer.tomtom.com > Keys par key ke saath copy dabayein, ya yahan paste karein (right-click) aur Enter:'
  Write-Host '  (key hatani ho to kuch likhe baghair Enter dabayein)'
  $key = (Read-Host '  Key').Trim()
  if (-not $key) {
    if (Test-Path $file) { Remove-Item $file -Force }
    Write-Host '  Key hata di gayi. Bina key ke traffic sirf andaza dikhayega.'
    $restart = $true
  }
}

if ($key) {
  Write-Host '  TomTom se key check ho rahi hai...'
  $r = Test-Key $key
  if ($r -eq 'bad') { Write-Host '  Yeh key TomTom ne nahi maani. Sahi key dobara copy karke phir chalayein.' -ForegroundColor Red; return }
  if ($r -eq 'net') { Write-Host '  Internet/TomTom se jawab nahi aaya; key phir bhi save kar rahe hain.' -ForegroundColor Yellow }
  else { Write-Host '  Key sahi hai.' -ForegroundColor Green }
  New-Item -ItemType Directory -Force (Split-Path $file) | Out-Null
  [IO.File]::WriteAllText($file, $key)
  Write-Host '  Key save ho gayi (sirf is computer par).'
  try { Set-Clipboard -Value ' ' } catch {}     # do not leave the key on the clipboard
  $restart = $true
}

if ($restart) {
  Write-Host '  Website dobara chal rahi hai...'
  try {
    Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction Stop |
      ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
    Start-Sleep 2
  } catch {}
  Start-Process -FilePath (Join-Path $root 'Website Kholein.bat') -WorkingDirectory $root
  $h = $null
  for ($i = 0; $i -lt 30 -and -not $h; $i++) {
    Start-Sleep 1
    try { $h = Invoke-RestMethod 'http://127.0.0.1:8000/api/health' -TimeoutSec 2 } catch {}
  }
  if (-not $h) { Write-Host '  Website abhi start nahi hui; "Website Kholein.bat" khud chala kar dekhein.' -ForegroundColor Yellow }
  elseif ($h.traffic) { Write-Host '  Ho gaya! Live traffic ON hai. Map par traffic button dabayein.' -ForegroundColor Green }
  else { Write-Host '  Website chal rahi hai, live traffic band hai (key nahi).' }
}
