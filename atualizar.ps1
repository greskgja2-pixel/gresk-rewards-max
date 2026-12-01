# ============================================================
#  Gresk Rewards MAX - atualizador
#  Baixa a versao mais nova do GitHub e substitui os arquivos
#  desta pasta. Depois e so clicar em "Recarregar extensao".
# ============================================================
$ErrorActionPreference = "Stop"
$repo = "greskgja2-pixel/gresk-rewards-max"
$dest = $PSScriptRoot

Write-Host ""
Write-Host "  GRESK REWARDS MAX - Atualizador" -ForegroundColor Magenta
Write-Host "  ------------------------------------"

# Seguranca 1: so roda dentro da pasta da extensao
$manifestPath = Join-Path $dest "manifest.json"
if (-not (Test-Path $manifestPath)) { throw "Nao achei o manifest.json aqui. Coloque este arquivo na pasta da extensao." }
$manifest = Get-Content $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
if ($manifest.name -notlike "*Rewards MAX*") { throw "Esta pasta nao parece ser a do Gresk Rewards MAX." }

# Seguranca 2: nunca sobrescrever a pasta de desenvolvimento (tem .git)
if (Test-Path (Join-Path $dest ".git")) { throw "Esta e a pasta de desenvolvimento (tem .git). Use 'git pull' aqui." }

Write-Host "  Versao instalada: $($manifest.version)"

$tmp = Join-Path $env:TEMP ("gresk-update-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $tmp | Out-Null
try {
    $zip = Join-Path $tmp "main.zip"
    Write-Host "  Baixando a versao nova..."
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest -Uri "https://github.com/$repo/archive/refs/heads/main.zip" -OutFile $zip -UseBasicParsing

    Write-Host "  Extraindo..."
    Expand-Archive -Path $zip -DestinationPath $tmp -Force
    $src = Get-ChildItem -Path $tmp -Directory | Select-Object -First 1
    $newManifestPath = Join-Path $src.FullName "manifest.json"
    if (-not (Test-Path $newManifestPath)) { throw "O pacote baixado nao tem manifest.json." }
    $newManifest = Get-Content $newManifestPath -Raw -Encoding UTF8 | ConvertFrom-Json

    Write-Host "  Copiando arquivos (versao $($newManifest.version))..."
    Copy-Item -Path (Join-Path $src.FullName "*") -Destination $dest -Recurse -Force

    Write-Host ""
    Write-Host "  PRONTO! Atualizado para a versao $($newManifest.version)." -ForegroundColor Green
    Write-Host "  Agora volte ao navegador e clique em 'Ja atualizei - recarregar extensao'" -ForegroundColor Green
    Write-Host "  (ou em edge://extensions clique no botao de recarregar da extensao)."
}
finally {
    Remove-Item -Path $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
