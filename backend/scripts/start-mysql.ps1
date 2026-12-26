$ErrorActionPreference = 'Stop'
$base = "$env:LOCALAPPDATA\CloudSpaceMySQL"
$ini = "$base\my.ini"
$mysqld = "C:\Program Files\MySQL\MySQL Server 8.4\bin\mysqld.exe"

if (-not (Test-Path $ini)) {
  throw "MySQL config not found at $ini"
}

$running = Get-NetTCPConnection -LocalPort 3306 -State Listen -ErrorAction SilentlyContinue
if ($running) {
  Write-Output "MySQL is already listening on 127.0.0.1:3306"
  exit 0
}

Start-Process -FilePath $mysqld -ArgumentList "--defaults-file=`"$ini`"" -WindowStyle Hidden
Start-Sleep -Seconds 2
$check = Get-NetTCPConnection -LocalPort 3306 -State Listen -ErrorAction SilentlyContinue
if ($check) {
  Write-Output "MySQL 8.4 started on 127.0.0.1:3306"
} else {
  Write-Output "MySQL process launched; check port 3306 in a moment."
}
