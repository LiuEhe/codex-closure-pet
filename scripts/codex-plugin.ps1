param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('Install', 'Uninstall', 'NotifySnippet')]
  [string]$Action
)

$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$marketplace = Join-Path $env:APPDATA 'Codex Closure Pet\marketplace'
$pluginId = 'codex-closure-pet@closure-pet-local'

if ($Action -eq 'NotifySnippet') {
  $nodePath = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
  $sender = Join-Path $project 'codex-plugin\hooks\send.cjs'
  $command = ConvertTo-Json -Compress -InputObject @($nodePath, $sender, '--notify')
  Write-Output ('notify = ' + $command)
  exit
}

$codex = (Get-Command codex -CommandType Application | Select-Object -First 1).Source
$codexDirectory = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path $env:USERPROFILE '.codex' }
$config = Join-Path $codexDirectory 'config.toml'
if (Test-Path -LiteralPath $config -PathType Leaf) {
  $suffix = [DateTime]::UtcNow.ToString('yyyyMMdd-HHmmss-fffffff')
  $backup = $config + '.closure-pet-' + $suffix + '.bak'
  Copy-Item -LiteralPath $config -Destination $backup
  Write-Host "Codex config backup: $backup"
}

function Invoke-Codex {
  param([string[]]$Arguments)
  & $codex @Arguments
  if ($LASTEXITCODE -ne 0) { throw "Codex exited with code $LASTEXITCODE." }
}

if ($Action -eq 'Install') {
  $catalog = Join-Path $marketplace '.agents\plugins'
  New-Item -ItemType Directory -Force -Path $catalog | Out-Null
  $pluginDestination = Join-Path $marketplace 'codex-plugin'
  foreach ($file in @('.codex-plugin\plugin.json', 'hooks\hooks.json', 'hooks\send.cjs')) {
    $source = Join-Path (Join-Path $project 'codex-plugin') $file
    $destination = Join-Path $pluginDestination $file
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $destination) | Out-Null
    Copy-Item -LiteralPath $source -Destination $destination -Force
  }
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'marketplace.json') -Destination (Join-Path $catalog 'marketplace.json') -Force
  Invoke-Codex -Arguments @('plugin', 'marketplace', 'add', $marketplace)
  Invoke-Codex -Arguments @('plugin', 'add', $pluginId)
  Write-Host 'Restart Codex, then review and trust this plugin in CLI /hooks or Desktop Settings > Hooks.'
} else {
  Invoke-Codex -Arguments @('plugin', 'remove', $pluginId)
  Invoke-Codex -Arguments @('plugin', 'marketplace', 'remove', 'closure-pet-local')
}
