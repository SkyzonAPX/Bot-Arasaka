# Sauvegarde PostgreSQL (Windows). Usage : .\scripts\backup.ps1 [-Dir backups]
param([string]$Dir = 'backups')
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force $Dir | Out-Null
$stamp = (Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmssZ')
$file = Join-Path $Dir "arasaka-$stamp.dump"
# Le flux binaire passe par docker cp pour éviter toute altération par PowerShell.
docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc -f /tmp/backup.dump'
docker compose cp postgres:/tmp/backup.dump $file
docker compose exec -T postgres rm -f /tmp/backup.dump
Write-Host "Sauvegarde écrite : $file"
Get-ChildItem $Dir -Filter 'arasaka-*.dump' | Sort-Object LastWriteTime -Descending | Select-Object -Skip 14 | Remove-Item
