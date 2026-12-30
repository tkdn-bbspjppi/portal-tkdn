# Server lokal untuk Portal TKDN. Hanya bisa diakses dari komputer ini (localhost).
$port = 8000
$root = [IO.Path]::GetFullPath($PSScriptRoot).TrimEnd([IO.Path]::DirectorySeparatorChar) + [IO.Path]::DirectorySeparatorChar
$types = @{ '.html'='text/html; charset=utf-8'; '.css'='text/css; charset=utf-8'; '.js'='application/javascript; charset=utf-8'; '.jsx'='application/javascript; charset=utf-8';
  '.png'='image/png'; '.gs'='text/plain; charset=utf-8'; '.docx'='application/vnd.openxmlformats-officedocument.wordprocessingml.document'; '.txt'='text/plain; charset=utf-8' }
$listener = New-Object Net.HttpListener
$listener.Prefixes.Add("http://localhost:$port/")
try { $listener.Start() } catch {
  Write-Host "Gagal memulai di port $port. Mungkin portal sudah berjalan di jendela lain." -ForegroundColor Red
  Write-Host $_.Exception.Message
  exit 1
}
Write-Host "Portal TKDN berjalan di http://localhost:$port"
Write-Host "Biarkan jendela ini terbuka. Tutup jendela ini untuk menghentikan."
if (-not $env:PORTAL_NO_BROWSER) { Start-Process "http://localhost:$port/index.html" }
while ($listener.IsListening) {
  $ctx = $listener.GetContext()
  try {
    $rel = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath).TrimStart('/')
    if ($rel -eq '' -or $rel.EndsWith('/')) { $rel += 'index.html' }
    $path = [IO.Path]::GetFullPath((Join-Path $root $rel))
    $hostOk = $ctx.Request.Headers['Host'] -match '^(localhost|127\.0\.0\.1)(:\d+)?$'
    $metodeOk = $ctx.Request.HttpMethod -in @('GET', 'HEAD')
    $relBersih = $path.Substring($root.Length).Replace('\', '/')
    $terlarang = $relBersih -match '(^|/)(\.|_cadangan(/|$))' -or $relBersih -match '\.(ps1|bat|zip|md)$'
    if ($hostOk -and $metodeOk -and -not $terlarang -and $path.StartsWith($root) -and (Test-Path -LiteralPath $path -PathType Leaf)) {
      $bytes = [IO.File]::ReadAllBytes($path)
      $type = $types[[IO.Path]::GetExtension($path).ToLower()]
      if (-not $type) { $type = 'application/octet-stream' }
      $ctx.Response.ContentType = $type
      $ctx.Response.Headers.Add('Cache-Control', 'no-cache')
      $ctx.Response.Headers.Add('X-Content-Type-Options', 'nosniff')
      $ctx.Response.Headers.Add('Referrer-Policy', 'no-referrer')
      $ctx.Response.ContentLength64 = $bytes.Length
      if ($ctx.Request.HttpMethod -ne 'HEAD') { $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length) }
    } else {
      $ctx.Response.StatusCode = 404
    }
  } catch {
    Write-Host $_.Exception.Message
  } finally {
    try { $ctx.Response.Close() } catch {}
  }
}
