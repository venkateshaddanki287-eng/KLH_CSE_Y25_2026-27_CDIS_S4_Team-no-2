$ErrorActionPreference = 'Stop'
$mysqladmin = "C:\Program Files\MySQL\MySQL Server 8.4\bin\mysqladmin.exe"
$rootPass = if ($env:MYSQL_ROOT_PASSWORD) { $env:MYSQL_ROOT_PASSWORD } else { "CloudSpaceRoot!2026" }
& $mysqladmin -h 127.0.0.1 -P 3306 -u root "-p$rootPass" shutdown
