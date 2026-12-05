// ---- Clicar no elemento (botão, campo, item de lista) em vez de um ponto fixo da tela ----
// Usa o UI Automation do Windows: na gravação/captura guarda O QUE foi clicado (programa,
// janela, nome e tipo do controle) e onde ele estava dentro da janela. Na execução procura
// esse controle na janela do programa, onde quer que ela esteja e com qualquer resolução/zoom.
// Se o programa não informar o controle, usa a posição relativa à janela (plano B).
//
// Um único PowerShell fica aberto em segundo plano (o código C# é compilado uma vez só),
// recebendo comandos em JSON por linha. Assim cada clique leva milissegundos, não segundos.

const { spawn } = require("child_process");
const path = require("path");
const os = require("os");
const fs = require("fs");
const crypto = require("crypto");

const CS = String.raw`
using System; using System.Collections.Generic; using System.Diagnostics; using System.Linq;
using System.Runtime.InteropServices; using System.Text; using System.Threading;
using System.Windows.Automation; using System.Web.Script.Serialization;

public static class AFU {
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out PT p);
  [DllImport("user32.dll")] static extern void mouse_event(uint f, uint dx, uint dy, uint d, IntPtr e);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int n);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte sc, uint f, IntPtr e);
  [StructLayout(LayoutKind.Sequential)] public struct PT { public int X, Y; }
  static JavaScriptSerializer J = new JavaScriptSerializer();

  public static void Init() { SetProcessDPIAware(); }
  static int Dpi() { using (var g = System.Drawing.Graphics.FromHwnd(IntPtr.Zero)) return (int)g.DpiX; }

  // JSON só com ASCII (acentos viram \uXXXX), para não depender da página de código do console.
  public static string Json(object o) {
    var s = J.Serialize(o); var b = new StringBuilder();
    foreach (char c in s) { if (c > 126) b.AppendFormat("\\u{0:x4}", (int)c); else b.Append(c); }
    return b.ToString();
  }
  static string S(Dictionary<string, object> d, string k) { object v; return d.TryGetValue(k, out v) && v != null ? v.ToString().Trim() : ""; }
  static double N(Dictionary<string, object> d, string k, double def) { double r; return double.TryParse(S(d, k), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out r) ? r : def; }

  static AutomationElement TopWindow(AutomationElement e) {
    var w = TreeWalker.ControlViewWalker; var root = AutomationElement.RootElement;
    AutomationElement cur = e;
    for (int i = 0; i < 60 && cur != null; i++) {
      var p = w.GetParent(cur);
      if (p == null || Automation.Compare(p, root)) return cur;
      cur = p;
    }
    return e;
  }
  static string ProcName(int pid) { try { return Process.GetProcessById(pid).ProcessName; } catch { return ""; } }

  // O que está debaixo do ponto (x, y): janela, programa e o controle.
  public static Dictionary<string, object> Inspect(int x, int y) {
    var d = new Dictionary<string, object>();
    d["x"] = x; d["y"] = y; d["dpi"] = Dpi();
    AutomationElement el = null;
    try { el = AutomationElement.FromPoint(new System.Windows.Point(x, y)); } catch { }
    if (el == null) return d;
    try {
      var win = TopWindow(el);
      var wr = win.Current.BoundingRectangle;
      d["proc"] = ProcName(win.Current.ProcessId);
      d["title"] = (win.Current.Name ?? "").Trim();
      if (!wr.IsEmpty) { d["wl"] = (int)wr.Left; d["wt"] = (int)wr.Top; d["ww"] = (int)wr.Width; d["wh"] = (int)wr.Height; }
      if (!Automation.Compare(el, win)) {
        var c = el.Current; var r = c.BoundingRectangle;
        var name = (c.Name ?? "").Trim();
        d["name"] = name.Length > 120 ? "" : name;
        d["type"] = c.ControlType.ProgrammaticName.Replace("ControlType.", "");
        d["aid"] = c.AutomationId ?? "";
        if (!r.IsEmpty) { d["el"] = (int)r.Left; d["et"] = (int)r.Top; d["ew"] = (int)r.Width; d["eh"] = (int)r.Height; }
      }
    } catch { }
    return d;
  }
  public static Dictionary<string, object> InspectCursor() { PT p; GetCursorPos(out p); return Inspect(p.X, p.Y); }

  static List<AutomationElement> Windows(string proc) {
    var pids = new HashSet<int>(Process.GetProcessesByName(proc).Select(p => p.Id));
    var list = new List<AutomationElement>();
    if (pids.Count == 0) return list;
    foreach (AutomationElement w in AutomationElement.RootElement.FindAll(TreeScope.Children, Condition.TrueCondition)) {
      try { if (pids.Contains(w.Current.ProcessId) && w.Current.NativeWindowHandle != 0 && IsWindowVisible(new IntPtr(w.Current.NativeWindowHandle))) list.Add(w); } catch { }
    }
    return list;
  }
  static double Area(AutomationElement w) { try { var r = w.Current.BoundingRectangle; return r.IsEmpty ? 0 : r.Width * r.Height; } catch { return 0; } }
  // Janela do programa: a de mesmo título; senão a maior (a principal).
  static List<AutomationElement> Ordered(string proc, string title) {
    var ws = Windows(proc);
    return ws.OrderByDescending(w => {
      string t = ""; try { t = (w.Current.Name ?? "").Trim(); } catch { }
      int score = 0;
      if (title != "" && string.Equals(t, title, StringComparison.OrdinalIgnoreCase)) score = 2;
      else if (title != "" && t != "" && (t.StartsWith(title, StringComparison.OrdinalIgnoreCase) || title.StartsWith(t, StringComparison.OrdinalIgnoreCase))) score = 1;
      return score * 1e12 + Area(w);
    }).ToList();
  }

  static void Front(AutomationElement w, string state) {
    var h = new IntPtr(w.Current.NativeWindowHandle);
    if (state == "max" && !IsZoomed(h)) ShowWindow(h, 3);
    else if (IsIconic(h)) ShowWindow(h, 9);
    if (GetForegroundWindow() != h) {
      keybd_event(0x12, 0, 0, IntPtr.Zero); keybd_event(0x12, 0, 2, IntPtr.Zero); // Alt: o Windows libera trocar a janela da frente
      SetForegroundWindow(h);
      Thread.Sleep(150);
    }
  }

  // Ponto onde o clique estava, refeito com a janela de agora: mede a distância até a borda
  // mais próxima (esquerda/direita, cima/baixo) e corrige pelo zoom do Windows.
  static System.Windows.Point Expected(Dictionary<string, object> s, System.Windows.Rect wr) {
    double sc = Dpi() / N(s, "dpi", 96);
    double x = N(s, "x", 0), y = N(s, "y", 0), wl = N(s, "wl", 0), wt = N(s, "wt", 0), ww = N(s, "ww", 0), wh = N(s, "wh", 0);
    if (ww <= 0 || wh <= 0) return new System.Windows.Point(wr.Left + wr.Width / 2, wr.Top + wr.Height / 2);
    double dl = x - wl, dr = wl + ww - x, dt = y - wt, db = wt + wh - y;
    double px = dl <= dr ? wr.Left + dl * sc : wr.Right - dr * sc;
    double py = dt <= db ? wr.Top + dt * sc : wr.Bottom - db * sc;
    return new System.Windows.Point(px, py);
  }

  static ControlType TypeOf(string name) {
    if (name == "") return null;
    var f = typeof(ControlType).GetField(name);
    return f == null ? null : f.GetValue(null) as ControlType;
  }

  static AutomationElement FindEl(List<AutomationElement> wins, Dictionary<string, object> s, System.Windows.Point exp, out bool byName) {
    byName = false;
    string name = S(s, "name"), aid = S(s, "aid");
    if (name == "" && aid == "") return null;
    var conds = new List<Condition>();
    if (aid != "") conds.Add(new PropertyCondition(AutomationElement.AutomationIdProperty, aid));
    if (name != "") conds.Add(new PropertyCondition(AutomationElement.NameProperty, name, PropertyConditionFlags.IgnoreCase));
    Condition c = conds.Count == 1 ? conds[0] : new OrCondition(conds.ToArray());
    var ct = TypeOf(S(s, "type"));
    if (ct != null) c = new AndCondition(c, new PropertyCondition(AutomationElement.ControlTypeProperty, ct));
    AutomationElement best = null; double bestScore = double.MinValue;
    foreach (var w in wins) {
      AutomationElementCollection all;
      try { all = w.FindAll(TreeScope.Descendants, c); } catch { continue; }
      foreach (AutomationElement e in all) {
        try {
          var r = e.Current.BoundingRectangle;
          if (r.IsEmpty || r.Width < 1 || e.Current.IsOffscreen) continue;
          double score = 0;
          if (aid != "" && e.Current.AutomationId == aid) score += 2;
          if (name != "" && string.Equals((e.Current.Name ?? "").Trim(), name, StringComparison.OrdinalIgnoreCase)) score += 2;
          double cx = r.Left + r.Width / 2 - exp.X, cy = r.Top + r.Height / 2 - exp.Y;
          score = score * 100000 - Math.Sqrt(cx * cx + cy * cy);
          if (score > bestScore) { bestScore = score; best = e; byName = name != "" && string.Equals((e.Current.Name ?? "").Trim(), name, StringComparison.OrdinalIgnoreCase); }
        } catch { }
      }
    }
    return best;
  }

  static void Click(int x, int y, string kind) {
    SetCursorPos(x, y); Thread.Sleep(120);
    bool right = kind.StartsWith("dir"); int n = kind.StartsWith("d") && !right ? 2 : 1;
    uint dn = right ? 8u : 2u, up = right ? 16u : 4u;
    for (int i = 0; i < n; i++) { mouse_event(dn, 0, 0, 0, IntPtr.Zero); mouse_event(up, 0, 0, 0, IntPtr.Zero); Thread.Sleep(70); }
  }

  // Uma tentativa: acha a janela e o controle e clica. pos=true permite usar a posição (plano B).
  public static Dictionary<string, object> TryClick(Dictionary<string, object> s, bool pos) {
    var d = new Dictionary<string, object>();
    var wins = Ordered(S(s, "proc"), S(s, "title"));
    if (wins.Count == 0) { d["state"] = "nowindow"; return d; }
    var main = wins[0];
    var wr = main.Current.BoundingRectangle;
    var exp = Expected(s, wr);
    bool byName;
    var el = FindEl(wins, s, exp, out byName);
    double px, py;
    if (el != null) {
      var r = el.Current.BoundingRectangle;
      double fx = 0.5, fy = 0.5, ew = N(s, "ew", 0), eh = N(s, "eh", 0);
      if (ew > 0 && eh > 0) {
        fx = Math.Min(0.85, Math.Max(0.15, (N(s, "x", 0) - N(s, "el", 0)) / ew));
        fy = Math.Min(0.85, Math.Max(0.15, (N(s, "y", 0) - N(s, "et", 0)) / eh));
      }
      px = r.Left + r.Width * fx; py = r.Top + r.Height * fy;
      d["how"] = "elemento"; d["name"] = (el.Current.Name ?? "").Trim();
      var top = TopWindow(el);
      Front(top, "");
      r = el.Current.BoundingRectangle; px = r.Left + r.Width * fx; py = r.Top + r.Height * fy; // pode ter mudado ao trazer para a frente
    } else {
      if (!pos) { d["state"] = "noelement"; return d; }
      Front(main, "");
      wr = main.Current.BoundingRectangle; exp = Expected(s, wr);
      px = exp.X; py = exp.Y; d["how"] = "posicao";
    }
    Click((int)Math.Round(px), (int)Math.Round(py), S(s, "kind").ToLower());
    d["state"] = "clicked"; d["x"] = (int)px; d["y"] = (int)py; d["title"] = (main.Current.Name ?? "").Trim();
    return d;
  }

  // Janela do programa: traz para a frente (e maximiza, se pedido).
  public static Dictionary<string, object> Focus(Dictionary<string, object> s) {
    var d = new Dictionary<string, object>();
    var wins = Ordered(S(s, "proc"), S(s, "title"));
    if (wins.Count == 0) { d["state"] = "nowindow"; return d; }
    Front(wins[0], S(s, "state"));
    d["state"] = "ok"; d["title"] = (wins[0].Current.Name ?? "").Trim();
    return d;
  }

  public static string Handle(string line) {
    try {
      var s = J.Deserialize<Dictionary<string, object>>(line);
      string op = S(s, "op");
      object r;
      if (op == "inspect") r = InspectCursor();
      else if (op == "inspectAt") r = Inspect((int)N(s, "x", 0), (int)N(s, "y", 0));
      else if (op == "click") r = TryClick(s, S(s, "pos") == "1");
      else if (op == "focus") r = Focus(s);
      else if (op == "ping") r = new Dictionary<string, object> { { "state", "ok" } };
      else throw new Exception("operação desconhecida: " + op);
      return Json(new Dictionary<string, object> { { "ok", true }, { "r", r } });
    } catch (Exception e) {
      return Json(new Dictionary<string, object> { { "ok", false }, { "error", e.Message } });
    }
  }
}
`;

const REFS = "UIAutomationClient, UIAutomationTypes, WindowsBase, System.Web.Extensions, System.Drawing, System.Windows.Forms";
// Script que hospeda a classe: lê um comando por linha e responde uma linha.
const HOST = `$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, WindowsBase, System.Web.Extensions, System.Drawing, System.Windows.Forms
$src = @'
${CS}
'@
Add-Type -ReferencedAssemblies ${REFS.split(", ").map((r) => `'${r}'`).join(",")} -TypeDefinition $src
[AFU]::Init()
[Console]::Out.WriteLine('READY'); [Console]::Out.Flush()
while ($true) {
  $l = [Console]::In.ReadLine()
  if ($l -eq $null) { break }
  [Console]::Out.WriteLine([AFU]::Handle($l)); [Console]::Out.Flush()
}`;

// Escapa acentos como \uXXXX: o PowerShell lê a entrada sem se importar com a codificação.
const ascii = (o) => JSON.stringify(o).replace(/[\u007f-￿]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));

function createUia({ log } = {}) {
  let child = null, ready = null, buf = "", waiting = [], queue = Promise.resolve();

  function start() {
    if (ready) return ready;
    ready = new Promise((resolve, reject) => {
      // O script é grande demais para a linha de comando: vai para um arquivo temporário
      // (com BOM, para o PowerShell 5 ler os acentos).
      const file = path.join(os.tmpdir(), `autoflow-uia-${crypto.createHash("md5").update(HOST).digest("hex").slice(0, 10)}.ps1`);
      try { if (!fs.existsSync(file)) fs.writeFileSync(file, "﻿" + HOST, "utf8"); } catch (e) { return reject(e); }
      child = spawn("powershell", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", file], { windowsHide: true });
      let err = "", ok = false;
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (d) => {
        buf += d;
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          if (!line) continue;
          if (!ok) { if (line === "READY") { ok = true; resolve(); } continue; }
          const w = waiting.shift();
          if (w) w(line);
        }
      });
      child.stderr.on("data", (d) => { err += d.toString(); });
      child.on("exit", () => {
        const msg = (err.trim() || "o leitor de tela fechou").slice(0, 400);
        if (!ok) reject(new Error(msg));
        else if (log) log("Leitor de tela (UI Automation) encerrou: " + msg);
        for (const w of waiting.splice(0)) w(JSON.stringify({ ok: false, error: msg }));
        child = null; ready = null; buf = "";
      });
    });
    ready.catch(() => { ready = null; });
    return ready;
  }

  // Um comando por vez (o PowerShell responde em ordem).
  function call(cmd, timeout = 20000) {
    const run = async () => {
      await start();
      return new Promise((resolve, reject) => {
        const t = setTimeout(() => {
          const i = waiting.indexOf(done);
          if (i >= 0) waiting.splice(i, 1);
          if (child) child.kill(); // travou: recomeça na próxima
          reject(new Error("o leitor de tela não respondeu"));
        }, timeout);
        const done = (line) => {
          clearTimeout(t);
          let m;
          try { m = JSON.parse(line); } catch { return reject(new Error("resposta inválida do leitor de tela")); }
          m.ok ? resolve(m.r) : reject(new Error(m.error));
        };
        waiting.push(done);
        child.stdin.write(ascii(cmd) + "\n");
      });
    };
    const p = queue.then(run, run);
    queue = p.catch(() => {});
    return p;
  }

  return {
    warm: () => start().catch(() => {}),
    inspect: () => call({ op: "inspect" }),
    inspectAt: (x, y) => call({ op: "inspectAt", x, y }),
    tryClick: (spec, pos) => call({ op: "click", ...spec, pos: pos ? "1" : "0" }),
    focus: (spec) => call({ op: "focus", ...spec }),
    stop: () => { if (child) child.kill(); },
  };
}

// Parâmetros da ação "Clicar no elemento" a partir do que foi capturado (Inspect).
function stepFromInfo(info, kind = "simples") {
  const pos = {};
  for (const k of ["x", "y", "wl", "wt", "ww", "wh", "dpi", "el", "et", "ew", "eh"]) if (info[k] !== undefined) pos[k] = info[k];
  return {
    programa: info.proc || "",
    janela: info.title || "",
    nome: info.name || "",
    tipo: info.type || "",
    id: info.aid || "",
    kind,
    espera: "10",
    se_nao_achar: "usar a posição",
    pos: JSON.stringify(pos),
  };
}

// Descrição curta para o editor e para o log: "Botão "Salvar" em BitBarAdmin2".
const TYPE_PT = { Button: "botão", Edit: "campo", MenuItem: "menu", ListItem: "item", DataItem: "item", TabItem: "aba", CheckBox: "caixa", RadioButton: "opção", ComboBox: "lista", Hyperlink: "link", TreeItem: "item", Text: "texto", Document: "documento", Custom: "controle", Pane: "área" };
function describe(p) {
  const tipo = TYPE_PT[p.tipo] || (p.tipo ? p.tipo.toLowerCase() : "ponto");
  const alvo = p.nome ? `${tipo} "${p.nome}"` : p.id ? `${tipo} #${p.id}` : "posição na janela";
  return `${alvo}${p.programa ? " em " + p.programa : ""}`;
}

module.exports = { createUia, stepFromInfo, describe, CS, REFS };
