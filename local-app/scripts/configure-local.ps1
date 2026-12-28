$ErrorActionPreference = 'Stop'
$path = Join-Path (Split-Path $PSScriptRoot) '.env.local'
$header = '# Chidoku local model'
if ((Test-Path -LiteralPath $path) -and ((Get-Content -LiteralPath $path -TotalCount 1) -ne $header)) {
  throw '已有其他 .env.local 配置，为避免覆盖，请手动编辑该文件。'
}
$url = (Read-Host '完整 HTTPS 聊天接口地址（含 /chat/completions）').Trim()
$endpoint = [uri]$url
if (!$endpoint.IsAbsoluteUri -or $endpoint.Scheme -ne 'https' -or $endpoint.UserInfo -or $endpoint.Query -or $endpoint.Fragment -or $url -match '[^a-zA-Z0-9.:/_%-]') { throw '地址无效，请使用不含凭据和参数的完整 HTTPS 地址。' }
$model = (Read-Host '模型 ID').Trim()
if ($model -notmatch '^[a-zA-Z0-9._:/-]+$') { throw '模型 ID 无效。' }
$secret = Read-Host 'API Key（隐藏输入，仅写入本机 .env.local 明文文件）' -AsSecureString
try {
  $key = [System.Net.NetworkCredential]::new('', $secret).Password
  if ($key -notmatch '^[a-zA-Z0-9._:/+=-]+$') { throw '密钥为空或含不支持的字符。' }
  [IO.File]::WriteAllLines($path, [string[]]@($header,"MODEL_API_URL=$url","MODEL_NAME=$model","MODEL_API_KEY=$key"),[Text.UTF8Encoding]::new($false))
} finally { $key = $null; $secret.Dispose() }
Write-Host '本机配置已保存。请重启开发服务，勿分享 .env.local。'
