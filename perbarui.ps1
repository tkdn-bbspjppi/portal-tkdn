# Memperbarui salinan LHV, QC, dan BA di folder apps dari GitHub, lalu memasang ulang
# penyesuaian portal (jembatan data per pekerjaan, penomoran BA tanpa kunci di kode).
# Pemakaian: Perbarui-Aplikasi.bat            (semua)
#            Perbarui-Aplikasi.bat lhv        (hanya satu: lhv, qc, atau ba)
param([string[]]$Hanya, [string]$DariFolder)   # -DariFolder: pakai salinan lokal (untuk uji), bukan unduhan
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$root = $PSScriptRoot
$utf8 = New-Object Text.UTF8Encoding($false)
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$tmp = Join-Path ([IO.Path]::GetTempPath()) ("tkdn-perbarui-" + $stamp)
New-Item -ItemType Directory -Path $tmp | Out-Null

$daftar = @(
  @{ app = 'lhv'; nama = 'LHV'; repo = 'tkdn-bbspjppi/LHV'; dir = 'apps\lhv' },
  @{ app = 'qc';  nama = 'QC';  repo = 'tkdn-bbspjppi/qc';  dir = 'apps\qc' },
  @{ app = 'ba';  nama = 'Berita Acara'; repo = 'tkdn-bbspjppi/ba-verlap'; dir = 'apps\ba' }
)
if ($Hanya) { $daftar = $daftar | Where-Object { $Hanya -contains $_.app } }
if (-not $daftar) { Write-Host 'Pilihan tidak dikenal. Gunakan: lhv, qc, atau ba.'; exit 1 }

function Baca($p) { [IO.File]::ReadAllText($p, $utf8) }
function Tulis($p, $t) { [IO.File]::WriteAllText($p, $t, $utf8) }
$laporan = @()

foreach ($a in $daftar) {
  $tujuan = Join-Path $root $a.dir
  Write-Host ("== " + $a.nama + " (" + $a.repo + ")")
  try {
    if ($DariFolder) { $isi = Get-Item (Join-Path $DariFolder $a.app) }
    else {
      $zip = Join-Path $tmp ($a.app + '.zip')
      Invoke-WebRequest -UseBasicParsing -Uri ("https://codeload.github.com/" + $a.repo + "/zip/refs/heads/main") -OutFile $zip
      $ex = Join-Path $tmp $a.app
      Expand-Archive -Path $zip -DestinationPath $ex -Force
      $isi = Get-ChildItem $ex -Directory | Select-Object -First 1
    }
    if (-not $isi -or -not (Test-Path (Join-Path $isi.FullName 'index.html'))) { throw 'Isi unduhan tidak berisi index.html.' }

    # cadangan versi sebelumnya
    $cad = Join-Path $root ("_cadangan\" + $stamp + "\" + $a.dir)
    if (Test-Path $tujuan) { New-Item -ItemType Directory -Path (Split-Path $cad) -Force | Out-Null; Copy-Item $tujuan $cad -Recurse }

    # ganti isi
    if (Test-Path $tujuan) { Remove-Item $tujuan -Recurse -Force }
    New-Item -ItemType Directory -Path $tujuan | Out-Null
    Get-ChildItem $isi.FullName -Force | Where-Object { $_.Name -notin @('.git', '.github', 'test', 'README.md', '.gitignore') } |
      ForEach-Object { Copy-Item $_.FullName $tujuan -Recurse -Force }

    # penyesuaian portal
    $cat = @()
    $f = Join-Path $tujuan 'index.html'
    $t = Baca $f
    if ($t -notmatch 'bridge\.js') {
      $t2 = ([regex]::new('(?i)(<meta\s+charset=["'']?utf-8["'']?\s*/?>)')).Replace($t, ('$1' + "`n" + '<script src="../bridge.js" data-app="' + $a.app + '"></script>'), 1)
      if ($t2 -eq $t) { $cat += 'PERINGATAN: tag bridge tidak bisa dipasang (meta charset tidak ditemukan)' } else { $t = $t2; $cat += 'bridge terpasang' }
    }
    if ($a.app -eq 'ba') {
      $t = [regex]::Replace($t, 'const SCRIPT_URL = "[^"]*";[^\r\n]*', 'const SCRIPT_URL = localStorage.getItem("tkdn_nomor_url") || ""; // diisi dari portal: Tim dan data > Penomoran BA otomatis')
      $t = [regex]::Replace($t, 'const API_KEY = "[^"]*";[^\r\n]*', 'const API_KEY = localStorage.getItem("tkdn_nomor_key") || ""; // diisi dari portal, tidak ditulis di kode')
      if ($t -match 'const SCRIPT_URL = localStorage' -and $t -match 'const API_KEY = localStorage') { $cat += 'kunci penomoran dikeluarkan dari kode' } else { $cat += 'PERINGATAN: baris SCRIPT_URL/API_KEY tidak ditemukan, periksa manual' }
      if ($t -notmatch 'Penomoran otomatis belum diatur') {
        $guard = '  if (!SCRIPT_URL || !API_KEY) { alert("Penomoran otomatis belum diatur. Manajer mengisinya di portal: menu Tim dan data, bagian Penomoran BA otomatis. Atau isi nomor secara manual."); return; }' + "`n`n"
        $t3 = ([regex]::new('(?m)^([ \t]*)// Ubah status tombol saat loading')).Replace($t, ($guard + '$0'), 1)
        if ($t3 -eq $t) { $cat += 'PERINGATAN: pemeriksaan kunci kosong tidak dipasang' } else { $t = $t3; $cat += 'pemeriksaan kunci kosong terpasang' }
      }
    }
    Tulis $f $t
    if ($a.app -eq 'lhv') {
      $j = Join-Path $tujuan 'app.jsx'
      $s = Baca $j
      $s2 = $s.Replace('window.location.replace(window.location.pathname);', 'window.location.replace(window.location.pathname + window.location.search);')
      if ($s2 -ne $s) { Tulis $j $s2; $cat += 'tombol reset menjaga ID pekerjaan' } elseif ($s -notmatch 'pathname \+ window\.location\.search') { $cat += 'PERINGATAN: kode reset LHV berubah, periksa manual' }
    }
    $laporan += ($a.nama + ': diperbarui. ' + ($cat -join '; '))
    Write-Host ('   ' + ($cat -join '; '))
  } catch {
    $laporan += ($a.nama + ': GAGAL, versi lama tetap dipakai. ' + $_.Exception.Message)
    Write-Host ('   GAGAL: ' + $_.Exception.Message)
    # pulihkan bila folder sempat dihapus
    $cad = Join-Path $root ("_cadangan\" + $stamp + "\" + $a.dir)
    if ((Test-Path $cad) -and -not (Test-Path (Join-Path $tujuan 'index.html'))) { if (Test-Path $tujuan) { Remove-Item $tujuan -Recurse -Force }; Copy-Item $cad $tujuan -Recurse }
  }
}
Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
Write-Host ''
Write-Host '=== Ringkasan ==='
$laporan | ForEach-Object { Write-Host $_ }
Write-Host ''
Write-Host 'Versi lama disimpan di folder _cadangan (bila ada yang diperbarui). Muat ulang portal dengan Ctrl+F5.'
if ($laporan -match 'PERINGATAN|GAGAL') { exit 2 }
