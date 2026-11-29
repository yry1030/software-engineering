$ErrorActionPreference = "Stop"
$studentId = "241220108"
$studentName = "杨蕊羽"
$root = $PSScriptRoot
$report = Join-Path $root "实验报告.pdf"

if (-not (Test-Path -LiteralPath $report -PathType Leaf)) {
    throw "缺少实验报告.pdf。请本人完成报告并放到实验三目录后再打包。"
}

$stageName = "实验3_${studentId}_${studentName}"
$stage = Join-Path ([System.IO.Path]::GetTempPath()) $stageName
$zip = Join-Path $root "${stageName}.zip"

if (Test-Path -LiteralPath $stage) {
    Remove-Item -LiteralPath $stage -Recurse -Force
}

New-Item -ItemType Directory -Path $stage | Out-Null
Copy-Item -LiteralPath $report -Destination $stage
Copy-Item -LiteralPath (Join-Path $root "UML") -Destination $stage -Recurse

$codeDestination = Join-Path $stage "code"
New-Item -ItemType Directory -Path $codeDestination | Out-Null
Get-ChildItem -LiteralPath (Join-Path $root "code") -Force |
    Where-Object { $_.Name -notin @("node_modules", "dist", "coverage") } |
    Copy-Item -Destination $codeDestination -Recurse -Force

if (Test-Path -LiteralPath $zip) {
    Remove-Item -LiteralPath $zip -Force
}
Compress-Archive -LiteralPath $stage -DestinationPath $zip -CompressionLevel Optimal
Remove-Item -LiteralPath $stage -Recurse -Force
Write-Host "已生成：$zip"

