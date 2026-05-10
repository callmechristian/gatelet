$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Drawing

function New-Color {
  param(
    [string]$Hex,
    [int]$Alpha = 255
  )

  $base = [System.Drawing.ColorTranslator]::FromHtml($Hex)
  return [System.Drawing.Color]::FromArgb($Alpha, $base.R, $base.G, $base.B)
}

function New-RoundedPath {
  param(
    [float]$X,
    [float]$Y,
    [float]$Width,
    [float]$Height,
    [float]$Radius
  )

  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $diameter = $Radius * 2
  $path.AddArc($X, $Y, $diameter, $diameter, 180, 90)
  $path.AddArc($X + $Width - $diameter, $Y, $diameter, $diameter, 270, 90)
  $path.AddArc($X + $Width - $diameter, $Y + $Height - $diameter, $diameter, $diameter, 0, 90)
  $path.AddArc($X, $Y + $Height - $diameter, $diameter, $diameter, 90, 90)
  $path.CloseFigure()
  return $path
}

function Draw-RoundedBox {
  param(
    [System.Drawing.Graphics]$Graphics,
    [float]$X,
    [float]$Y,
    [float]$Width,
    [float]$Height,
    [float]$Radius,
    [System.Drawing.Color]$FillColor,
    [System.Drawing.Color]$BorderColor,
    [float]$BorderWidth = 1.5
  )

  $path = New-RoundedPath -X $X -Y $Y -Width $Width -Height $Height -Radius $Radius
  $fillBrush = New-Object System.Drawing.SolidBrush $FillColor
  $borderPen = New-Object System.Drawing.Pen $BorderColor, $BorderWidth

  try {
    $Graphics.FillPath($fillBrush, $path)
    $Graphics.DrawPath($borderPen, $path)
  } finally {
    $borderPen.Dispose()
    $fillBrush.Dispose()
    $path.Dispose()
  }
}

$root = Split-Path -Parent $PSScriptRoot
$outputPath = Join-Path $root 'public/og-image.png'

$width = 1200
$height = 630
$bitmap = New-Object System.Drawing.Bitmap $width, $height
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)

try {
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit

  $canvasRect = New-Object System.Drawing.Rectangle 0, 0, $width, $height
  $backgroundBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush $canvasRect, (New-Color '#f8f2e8'), (New-Color '#e8ddcd'), 90
  $orangeGlow = New-Object System.Drawing.SolidBrush (New-Color '#ba5c2a' 30)
  $greenGlow = New-Object System.Drawing.SolidBrush (New-Color '#174d3c' 28)
  $creamGlow = New-Object System.Drawing.SolidBrush (New-Color '#fff9ef' 160)
  $gridPen = New-Object System.Drawing.Pen (New-Color '#17110d' 10), 1

  try {
    $graphics.FillRectangle($backgroundBrush, $canvasRect)
    $graphics.FillEllipse($orangeGlow, -120, -110, 420, 330)
    $graphics.FillEllipse($greenGlow, 860, -70, 320, 240)
    $graphics.FillEllipse($creamGlow, 710, 390, 420, 180)

    for ($x = 22; $x -lt $width; $x += 88) {
      $graphics.DrawLine($gridPen, $x, 0, $x, $height)
    }
  } finally {
    $gridPen.Dispose()
    $creamGlow.Dispose()
    $greenGlow.Dispose()
    $orangeGlow.Dispose()
    $backgroundBrush.Dispose()
  }

  Draw-RoundedBox -Graphics $graphics -X 72 -Y 62 -Width 186 -Height 44 -Radius 22 -FillColor (New-Color '#fff9ef' 214) -BorderColor (New-Color '#8d7457' 210)

  $monoBrandFont = New-Object System.Drawing.Font 'Consolas', 18, ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
  $headlineFont = New-Object System.Drawing.Font 'Segoe UI', 62, ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
  $bodyFont = New-Object System.Drawing.Font 'Segoe UI', 24, ([System.Drawing.FontStyle]::Regular), ([System.Drawing.GraphicsUnit]::Pixel)
  $chipFont = New-Object System.Drawing.Font 'Consolas', 18, ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
  $cardLabelFont = New-Object System.Drawing.Font 'Consolas', 18, ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
  $routeFont = New-Object System.Drawing.Font 'Consolas', 30, ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
  $sectionFont = New-Object System.Drawing.Font 'Segoe UI', 18, ([System.Drawing.FontStyle]::Regular), ([System.Drawing.GraphicsUnit]::Pixel)
  $miniChipFont = New-Object System.Drawing.Font 'Consolas', 15, ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
  $radioFont = New-Object System.Drawing.Font 'Consolas', 14, ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
  $buttonFont = New-Object System.Drawing.Font 'Segoe UI', 22, ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
  $footerFont = New-Object System.Drawing.Font 'Consolas', 14, ([System.Drawing.FontStyle]::Regular), ([System.Drawing.GraphicsUnit]::Pixel)
  $headlineFormat = New-Object System.Drawing.StringFormat
  $headlineFormat.Alignment = [System.Drawing.StringAlignment]::Near
  $headlineFormat.LineAlignment = [System.Drawing.StringAlignment]::Near

  $monoSlashBrush = New-Object System.Drawing.SolidBrush (New-Color '#ba5c2a')
  $inkBrush = New-Object System.Drawing.SolidBrush (New-Color '#17110d')
  $mutedBrush = New-Object System.Drawing.SolidBrush (New-Color '#6c6053')
  $panelStrongBrush = New-Object System.Drawing.SolidBrush (New-Color '#fff9ef')
  $chipLightBrush = New-Object System.Drawing.SolidBrush (New-Color '#fff3e2')
  $cardMutedBrush = New-Object System.Drawing.SolidBrush (New-Color '#d1c1ab' 180)
  $cardTextBrush = New-Object System.Drawing.SolidBrush (New-Color '#fff3e2')

  try {
    $graphics.DrawString('//', $monoBrandFont, $monoSlashBrush, 92, 76)
    $graphics.DrawString('GATELET', $monoBrandFont, $inkBrush, 129, 76)

    $headlineLayout = New-Object System.Drawing.RectangleF 72, 130, 620, 250
    $graphics.DrawString("Gate links`nbehind CAPTCHA`nor password", $headlineFont, $inkBrush, $headlineLayout, $headlineFormat)

    $bodyLayout = New-Object System.Drawing.RectangleF 76, 392, 560, 112
    $graphics.DrawString('Public challenge pages that slow bots, scrapers, and lazy AI ingestion without turning the whole link flow into a mess.', $bodyFont, $mutedBrush, $bodyLayout)

    Draw-RoundedBox -Graphics $graphics -X 74 -Y 525 -Width 148 -Height 46 -Radius 23 -FillColor (New-Color '#17110d') -BorderColor (New-Color '#17110d')
    Draw-RoundedBox -Graphics $graphics -X 236 -Y 525 -Width 152 -Height 46 -Radius 23 -FillColor (New-Color '#174d3c') -BorderColor (New-Color '#174d3c')
    Draw-RoundedBox -Graphics $graphics -X 402 -Y 525 -Width 150 -Height 46 -Radius 23 -FillColor (New-Color '#fff9ef' 224) -BorderColor (New-Color '#8d7457' 165)
    $graphics.DrawString('CAPTCHA', $chipFont, $chipLightBrush, 101, 539)
    $graphics.DrawString('PASSWORD', $chipFont, $chipLightBrush, 251, 539)
    $graphics.DrawString('REDIRECT', $chipFont, $inkBrush, 424, 539)

    $shadowPath = New-RoundedPath -X 748 -Y 60 -Width 380 -Height 510 -Radius 32
    $shadowBrush = New-Object System.Drawing.SolidBrush (New-Color '#17110d' 22)
    try {
      $graphics.FillPath($shadowBrush, $shadowPath)
    } finally {
      $shadowBrush.Dispose()
      $shadowPath.Dispose()
    }

    $cardPath = New-RoundedPath -X 736 -Y 48 -Width 380 -Height 510 -Radius 32
    $cardBrushRect = New-Object System.Drawing.Rectangle 736, 48, 380, 510
    $cardBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush $cardBrushRect, (New-Color '#17110d'), (New-Color '#2c2119'), 90
    $cardBorder = New-Object System.Drawing.Pen (New-Color '#d1c1ab' 46), 1.6
    try {
      $graphics.FillPath($cardBrush, $cardPath)
      $graphics.DrawPath($cardBorder, $cardPath)
    } finally {
      $cardBorder.Dispose()
      $cardBrush.Dispose()
      $cardPath.Dispose()
    }

    $accentRect = New-Object System.Drawing.Rectangle 736, 48, 380, 6
    $accentBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush $accentRect, (New-Color '#ba5c2a'), (New-Color '#174d3c'), 0
    try {
      $graphics.FillRectangle($accentBrush, $accentRect)
    } finally {
      $accentBrush.Dispose()
    }

    $graphics.DrawString('PUBLIC GATE', $cardLabelFont, $cardMutedBrush, 776, 96)

    Draw-RoundedBox -Graphics $graphics -X 776 -Y 134 -Width 300 -Height 58 -Radius 24 -FillColor (New-Color '#fff9ef' 22) -BorderColor (New-Color '#fff9ef' 40)
    $graphics.DrawString('/your-slug', $routeFont, $panelStrongBrush, 806, 149)

    $graphics.DrawString('Choose your obstacle:', $sectionFont, $cardMutedBrush, 778, 220)
    Draw-RoundedBox -Graphics $graphics -X 778 -Y 252 -Width 102 -Height 42 -Radius 18 -FillColor (New-Color '#17110d') -BorderColor (New-Color '#ba5c2a' 190)
    Draw-RoundedBox -Graphics $graphics -X 892 -Y 252 -Width 110 -Height 42 -Radius 18 -FillColor (New-Color '#174d3c') -BorderColor (New-Color '#2b7f67')
    Draw-RoundedBox -Graphics $graphics -X 1014 -Y 252 -Width 68 -Height 42 -Radius 18 -FillColor (New-Color '#fff9ef' 22) -BorderColor (New-Color '#fff9ef' 40)
    $graphics.DrawString('CAPTCHA', $miniChipFont, $chipLightBrush, 792, 264)
    $graphics.DrawString('PASSWORD', $miniChipFont, $chipLightBrush, 904, 264)
    $graphics.DrawString('BOTH', $miniChipFont, $panelStrongBrush, 1029, 264)

    Draw-RoundedBox -Graphics $graphics -X 776 -Y 320 -Width 300 -Height 112 -Radius 26 -FillColor (New-Color '#fff9ef' 14) -BorderColor (New-Color '#fff9ef' 36)
    $graphics.DrawString('Are you an AI?', $sectionFont, $cardTextBrush, 800, 348)
    Draw-RoundedBox -Graphics $graphics -X 796 -Y 382 -Width 82 -Height 32 -Radius 16 -FillColor (New-Color '#fff9ef' 18) -BorderColor (New-Color '#fff9ef' 34)
    Draw-RoundedBox -Graphics $graphics -X 892 -Y 382 -Width 82 -Height 32 -Radius 16 -FillColor (New-Color '#174d3c') -BorderColor (New-Color '#2b7f67')
    $graphics.DrawString('YES', $radioFont, $cardTextBrush, 823, 390)
    $graphics.DrawString('NO', $radioFont, $chipLightBrush, 926, 390)

    $buttonRect = New-Object System.Drawing.Rectangle 776, 456, 300, 56
    $buttonBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush $buttonRect, (New-Color '#1f614b'), (New-Color '#174d3c'), 90
    $buttonPath = New-RoundedPath -X 776 -Y 456 -Width 300 -Height 56 -Radius 22
    $buttonBorder = New-Object System.Drawing.Pen (New-Color '#2b7f67'), 1.5
    try {
      $graphics.FillPath($buttonBrush, $buttonPath)
      $graphics.DrawPath($buttonBorder, $buttonPath)
    } finally {
      $buttonBorder.Dispose()
      $buttonPath.Dispose()
      $buttonBrush.Dispose()
    }
    $graphics.DrawString('Unlock', $buttonFont, $chipLightBrush, 892, 470)
    $graphics.DrawString('gatelet.app', $footerFont, $cardMutedBrush, 777, 525)
  } finally {
    $cardTextBrush.Dispose()
    $cardMutedBrush.Dispose()
    $chipLightBrush.Dispose()
    $panelStrongBrush.Dispose()
    $mutedBrush.Dispose()
    $inkBrush.Dispose()
    $monoSlashBrush.Dispose()
    $headlineFormat.Dispose()
    $footerFont.Dispose()
    $buttonFont.Dispose()
    $radioFont.Dispose()
    $miniChipFont.Dispose()
    $sectionFont.Dispose()
    $routeFont.Dispose()
    $cardLabelFont.Dispose()
    $chipFont.Dispose()
    $bodyFont.Dispose()
    $headlineFont.Dispose()
    $monoBrandFont.Dispose()
  }

  $bitmap.Save($outputPath, [System.Drawing.Imaging.ImageFormat]::Png)
} finally {
  $graphics.Dispose()
  $bitmap.Dispose()
}

Write-Output "Created $outputPath"