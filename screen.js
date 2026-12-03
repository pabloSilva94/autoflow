// ---- Mensagens na tela: encontrar, fotografar e clicar ----
// Usa o UI Automation do Windows (via PowerShell) para achar janelas de aviso
// (caixas de mensagem e janelas modais), ler o texto e a posição de cada botão,
// tirar um print com os botões numerados e clicar no botão escolhido.

const { spawn } = require("child_process");
const fs = require("fs");

const COMMON = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing
Add-Type @"
using System; using System.Runtime.InteropServices;
public class AFW {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint d, int e);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
}
"@
[AFW]::SetProcessDPIAware() | Out-Null
$AE = [System.Windows.Automation.AutomationElement]
$TS = [System.Windows.Automation.TreeScope]
$CT = [System.Windows.Automation.ControlType]
function Of-Type($t) { New-Object System.Windows.Automation.PropertyCondition($AE::ControlTypeProperty, $t) }
function Out-Line($s) { [Console]::Out.WriteLine($s); [Console]::Out.Flush() }

# Botões clássicos do Windows às vezes aparecem como "Pane": reconhece também pela classe "Button".
function Get-Buttons($el) {
  @($el.FindAll($TS::Descendants, [System.Windows.Automation.Condition]::TrueCondition) | Where-Object {
    $c = $_.Current
    $r = $c.BoundingRectangle
    ($c.ControlType -eq $CT::Button -or $c.ClassName -eq 'Button') -and $c.IsEnabled -and -not $c.IsOffscreen -and $r.Width -gt 0 -and $r.Height -gt 0
  })
}
function Get-Texts($el) {
  @($el.FindAll($TS::Descendants, [System.Windows.Automation.Condition]::TrueCondition) | Where-Object {
    $c = $_.Current
    ($c.ControlType -eq $CT::Text -or $c.ClassName -eq 'Static') -and $c.Name -and $c.Name.Trim()
  } | ForEach-Object { $_.Current.Name })
}

function Is-Dialog($w) {
  $c = $w.Current
  if ($c.IsOffscreen -or $c.NativeWindowHandle -eq 0) { return $false }
  if ($c.ClassName -eq '#32770') { return $true }
  try { return [bool]$w.GetCurrentPattern([System.Windows.Automation.WindowPattern]::Pattern).Current.IsModal } catch { return $false }
}

# Caixas de mensagem podem ser janelas de topo ou "filhas" da janela do programa.
function Find-Dialogs($skipPid) {
  $found = @{}
  foreach ($w in $AE::RootElement.FindAll($TS::Children, (Of-Type $CT::Window))) {
    try {
      if ($w.Current.ProcessId -eq $skipPid) { continue }
      foreach ($d in @($w) + @($w.FindAll($TS::Children, (Of-Type $CT::Window)))) {
        if (Is-Dialog $d) { $found[[string]$d.Current.NativeWindowHandle] = $d }
      }
    } catch {}
  }
  $found.Values
}

# Print da região da mensagem, com cada botão marcado e numerado.
function Save-Shot($rect, $btns, $hwnd) {
  $vs = [System.Windows.Forms.SystemInformation]::VirtualScreen
  $m = 30
  $x = [Math]::Max($vs.Left, [int]$rect.X - $m); $y = [Math]::Max($vs.Top, [int]$rect.Y - $m)
  $r = [Math]::Min($vs.Right, [int]($rect.X + $rect.Width) + $m); $b = [Math]::Min($vs.Bottom, [int]($rect.Y + $rect.Height) + $m)
  $w = $r - $x; $h = $b - $y
  if ($w -le 0 -or $h -le 0) { return $null }
  $bmp = New-Object System.Drawing.Bitmap($w, $h)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.CopyFromScreen($x, $y, 0, 0, $bmp.Size)
  $g.SmoothingMode = 'AntiAlias'
  $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(230, 220, 30, 30), 3)
  $fill = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(240, 220, 30, 30))
  $font = New-Object System.Drawing.Font('Segoe UI', 11, [System.Drawing.FontStyle]::Bold)
  $i = 0
  foreach ($btn in $btns) {
    $i++
    $br = $btn.Current.BoundingRectangle
    $bx = [int]$br.X - $x; $by = [int]$br.Y - $y
    $g.DrawRectangle($pen, $bx - 2, $by - 2, [int]$br.Width + 4, [int]$br.Height + 4)
    $cx = [Math]::Max(0, $bx - 12); $cy = [Math]::Max(0, $by - 12)
    $g.FillEllipse($fill, $cx, $cy, 24, 24)
    $sz = $g.MeasureString([string]$i, $font)
    $g.DrawString([string]$i, $font, [System.Drawing.Brushes]::White, $cx + 12 - $sz.Width / 2, $cy + 12 - $sz.Height / 2)
  }
  $file = Join-Path ([IO.Path]::GetTempPath()) ("autoflow-msg-" + $hwnd + "-" + [DateTime]::Now.Ticks + ".png")
  $bmp.Save($file, [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
  $file
}

function Describe($d, $shot) {
  $c = $d.Current
  $btns = Get-Buttons $d
  $texts = Get-Texts $d
  $list = @()
  $i = 0
  foreach ($b in $btns) {
    $i++
    $br = $b.Current.BoundingRectangle
    $list += [pscustomobject]@{ n = $i; name = $b.Current.Name; x = [int]($br.X + $br.Width / 2); y = [int]($br.Y + $br.Height / 2) }
  }
  $app = ''
  try { $app = (Get-Process -Id $c.ProcessId).ProcessName } catch {}
  $img = $null
  if ($shot -and $btns.Count) { $img = Save-Shot $c.BoundingRectangle $btns $c.NativeWindowHandle }
  [pscustomobject]@{ hwnd = [int64]$c.NativeWindowHandle; title = $c.Name; app = $app; text = ($texts -join ' | '); buttons = $list; image = $img }
}
`;

function encode(script) {
  return Buffer.from(script, "utf16le").toString("base64");
}

function runPS(script, timeout = 30000) {
  return new Promise((resolve, reject) => {
    const child = spawn("powershell", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encode(script)], { windowsHide: true });
    let out = "";
    let err = "";
    const timer = setTimeout(() => { child.kill(); reject(new Error("tempo esgotado")); }, timeout);
    child.stdout.on("data", (d) => (out += d.toString("utf8")));
    child.stderr.on("data", (d) => (err += d.toString("utf8")));
    child.on("exit", (code) => {
      clearTimeout(timer);
      code === 0 ? resolve(out.trim()) : reject(new Error((err || out).trim().split("\n")[0] || `código ${code}`));
    });
  });
}

// Lê o JSON do PowerShell; troca o caminho do PNG pelo conteúdo e apaga o arquivo.
function parseDialog(json) {
  const info = JSON.parse(json);
  info.buttons = [].concat(info.buttons || []);
  const file = info.image;
  info.image = null;
  if (file) {
    try { info.image = fs.readFileSync(file); } catch {}
    try { fs.unlinkSync(file); } catch {}
  }
  return info;
}

// Print da tela inteira (todas as telas), em JPEG.
async function screenshot() {
  const file = await runPS(COMMON + String.raw`
$vs = [System.Windows.Forms.SystemInformation]::VirtualScreen
$bmp = New-Object System.Drawing.Bitmap($vs.Width, $vs.Height)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($vs.Left, $vs.Top, 0, 0, $bmp.Size)
$file = Join-Path ([IO.Path]::GetTempPath()) ("autoflow-tela-" + [DateTime]::Now.Ticks + ".jpg")
$bmp.Save($file, [System.Drawing.Imaging.ImageFormat]::Jpeg)
$g.Dispose(); $bmp.Dispose()
Out-Line $file
`);
  const buf = fs.readFileSync(file);
  try { fs.unlinkSync(file); } catch {}
  return buf;
}

// Mensagens abertas agora (com print e botões).
async function listDialogs(skipPid) {
  const out = await runPS(COMMON + `
foreach ($d in Find-Dialogs ${Number(skipPid) || 0}) {
  try { $info = Describe $d $true; if ($info.buttons.Count) { Out-Line ('DIALOG ' + ($info | ConvertTo-Json -Compress -Depth 4)) } } catch {}
}
`);
  return out.split("\n").filter((l) => l.startsWith("DIALOG ")).map((l) => parseDialog(l.slice(7)));
}

// Clica no botão n (1, 2, ...) da mensagem. Procura pelo nome primeiro, depois pela posição na lista.
async function clickButton(dialog, n) {
  const btn = dialog.buttons.find((b) => b.n === n);
  if (!btn) throw new Error(`a mensagem não tem o botão ${n}`);
  const name = JSON.stringify(btn.name || "").replace(/'/g, "''");
  const out = await runPS(COMMON + `
try { $d = $AE::FromHandle([IntPtr]${Number(dialog.hwnd)}) } catch { Out-Line 'GONE'; exit 0 }
[AFW]::SetForegroundWindow([IntPtr]${Number(dialog.hwnd)}) | Out-Null
Start-Sleep -Milliseconds 150
$btns = Get-Buttons $d
$want = '${name}' | ConvertFrom-Json
$b = @($btns | Where-Object { $_.Current.Name -eq $want })[0]
if (-not $b -and $btns.Count -ge ${n}) { $b = $btns[${n - 1}] }
if (-not $b) { Out-Line 'NOBUTTON'; exit 0 }
$bh = $b.Current.NativeWindowHandle
$ok = $false
try { $b.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke(); Out-Line 'OK invoke'; $ok = $true } catch {}
if (-not $ok -and $bh -ne 0 -and $b.Current.ClassName -eq 'Button') {
  [AFW]::PostMessage([IntPtr]$bh, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null
  Out-Line 'OK bmclick'; $ok = $true
}
if (-not $ok) {
  $r = $b.Current.BoundingRectangle
  [AFW]::SetCursorPos([int]($r.X + $r.Width / 2), [int]($r.Y + $r.Height / 2)) | Out-Null
  Start-Sleep -Milliseconds 80
  [AFW]::mouse_event(2, 0, 0, 0, 0); Start-Sleep -Milliseconds 50; [AFW]::mouse_event(4, 0, 0, 0, 0)
  Out-Line 'OK mouse'
}
`);
  if (out.includes("GONE")) throw new Error("a mensagem não está mais na tela");
  if (out.includes("NOBUTTON")) throw new Error(`não achei o botão "${btn.name}"`);
  return { name: btn.name, how: out.includes("mouse") ? "mouse" : "invoke" };
}

// Vigia a tela: avisa cada mensagem NOVA (as que já estavam abertas ao começar são ignoradas).
function startWatcher(skipPid, onDialog, onError) {
  const child = spawn("powershell", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encode(COMMON + `
$ErrorActionPreference = 'Continue'
$skip = ${Number(skipPid) || 0}
$seen = @{}
foreach ($d in Find-Dialogs $skip) { $seen[[string]$d.Current.NativeWindowHandle] = 1 }
Out-Line 'READY'
while ($true) {
  Start-Sleep -Milliseconds 1500
  try {
    foreach ($d in Find-Dialogs $skip) {
      $h = [string]$d.Current.NativeWindowHandle
      if ($seen.ContainsKey($h)) { continue }
      $seen[$h] = 1
      Start-Sleep -Milliseconds 400
      $info = Describe $d $true
      if ($info.buttons.Count) { Out-Line ('DIALOG ' + ($info | ConvertTo-Json -Compress -Depth 4)) }
    }
  } catch {}
}
`)], { windowsHide: true });
  let buf = "";
  child.stdout.on("data", (d) => {
    buf += d.toString("utf8");
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line.startsWith("DIALOG ")) {
        try { onDialog(parseDialog(line.slice(7))); } catch (e) { onError && onError(e); }
      }
    }
  });
  let err = "";
  child.stderr.on("data", (d) => (err += d.toString("utf8")));
  child.on("exit", (code) => { if (code && err && onError) onError(new Error(err.trim().split("\n")[0])); });
  return {
    stop() { try { child.kill(); } catch {} },
  };
}

module.exports = { screenshot, listDialogs, clickButton, startWatcher };
