const {
  app,
  BrowserWindow,
  ipcMain,
  shell,
  dialog,
  Menu,
  globalShortcut,
  screen,
} = require("electron");
const { autoUpdater } = require("electron-updater");
const path = require("path");
const fs = require("fs");
const { exec, spawn } = require("child_process");
const nodemailer = require("nodemailer");
const { pathToFileURL } = require("url");
const { createWhatsApp } = require("./whatsapp");
const { createIA } = require("./ia");
const { createUia, stepFromInfo, describe: describeEl } = require("./uia");
const { createCatalog } = require("./catalog");

const DATA = () => path.join(app.getPath("userData"), "flows.json");
const FOLDERS = () => path.join(app.getPath("userData"), "folders.json");
let win;
let flows = [];
let folders = [];
const nextRun = new Map();
const running = new Set();
const controls = new Map(); // id do fluxo -> { paused, stopped, child, wake }
let statusOverlay = null;
let wa = null;
let ia = null;
let catalog = null; // catálogo de produtos (catalog.js)
let uia = null; // leitor de tela (UI Automation), criado na primeira vez que precisar
const getUia = () => uia || (uia = createUia({ log: (m) => log(m) }));

const load = () => {
  try {
    flows = JSON.parse(fs.readFileSync(DATA(), "utf8"));
  } catch {
    flows = [];
  }
  try {
    folders = JSON.parse(fs.readFileSync(FOLDERS(), "utf8"));
    if (!Array.isArray(folders)) folders = [];
  } catch {
    folders = [];
  }
};
const save = () => {
  fs.mkdirSync(path.dirname(DATA()), { recursive: true });
  fs.writeFileSync(DATA(), JSON.stringify(flows, null, 2));
};
const log = (msg) => {
  const t = new Date().toLocaleTimeString("pt-BR");
  if (win && !win.isDestroyed()) win.webContents.send("log", `[${t}] ${msg}`);
};

const LABELS = {
  http: "Requisição HTTP",
  command: "Comando",
  delay: "Esperar",
  write_file: "Escrever arquivo",
  open: "Abrir",
  message: "Mensagem",
  email: "E-mail",
  set_var: "Variável",
  if_contains: "Condição",
  web_upload: "Página web: enviar arquivo",
  http_upload: "Upload HTTP",
  mouse_click: "Clicar",
  type_text: "Digitar texto",
  press_keys: "Teclas",
  mouse_pos: "Posição do mouse",
  mouse_scroll: "Rolar",
  whatsapp_file: "Enviar arquivo no WhatsApp",
  click_element: "Clicar no elemento",
  window: "Janela do programa",
};

const render = (s, ctx) => {
  ctx.now = new Date().toLocaleString("pt-BR");
  return String(s ?? "").replace(/\{\{(\w+)\}\}/g, (_, k) => ctx[k] ?? "");
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function ps(script, timeout = 30000) {
  return new Promise((resolve, reject) => {
    const enc = Buffer.from(script, "utf16le").toString("base64");
    exec(
      `powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand ${enc}`,
      { windowsHide: true, timeout, encoding: "utf8" },
      (err, so, se) =>
        err
          ? reject(new Error((se || err.message).trim()))
          : resolve((so || "").trim()),
    );
  });
}

const MOUSE_TYPE = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System; using System.Runtime.InteropServices;
public class M {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint d, int e);
}
"@
[M]::SetProcessDPIAware() | Out-Null
`;

const sendKeys = (keys) =>
  ps(
    `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('${keys.replace(/'/g, "''")}')`,
  );

const VK = {
  ctrl: 0x11, control: 0x11, alt: 0x12, shift: 0x10, win: 0x5b, windows: 0x5b,
  enter: 0x0d, return: 0x0d, tab: 0x09, esc: 0x1b, escape: 0x1b, space: 0x20,
  espaco: 0x20, backspace: 0x08, delete: 0x2e, del: 0x2e, insert: 0x2d,
  home: 0x24, end: 0x23, pageup: 0x21, pagedown: 0x22, left: 0x25,
  up: 0x26, right: 0x27, down: 0x28, esquerda: 0x25, cima: 0x26,
  direita: 0x27, baixo: 0x28, printscreen: 0x2c, prtsc: 0x2c, capslock: 0x14,
  numlock: 0x90, menu: 0x5d,
};
const EXT = new Set([0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x2d, 0x2e]);

const KEY_TYPE = `
Add-Type @"
using System; using System.Runtime.InteropServices;
public class K { [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra); }
"@
`;

function parseCombo(combo) {
  const parts = combo.split("+").map((s) => s.trim()).filter(Boolean);
  if (!parts.length) throw new Error("combinação de teclas vazia");
  return parts.map((name) => {
    const k = name.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(VK, k)) return VK[k];
    if (/^f([1-9]|1[0-2])$/.test(k)) return 0x70 + parseInt(k.slice(1), 10) - 1;
    if (/^[a-z]$/.test(k)) return k.toUpperCase().charCodeAt(0);
    if (/^[0-9]$/.test(k)) return k.charCodeAt(0);
    throw new Error(`tecla desconhecida: "${name}"`);
  });
}

async function pressKeys(keys) {
  if (/[{}^%~]/.test(keys)) return sendKeys(keys);
  let body = "";
  for (const combo of keys.split(",")) {
    if (!combo.trim()) continue;
    const vks = parseCombo(combo);
    const fl = (vk) => (EXT.has(vk) ? 1 : 0);
    for (const vk of vks)
      body += `[K]::keybd_event(${vk},0,${fl(vk)},[UIntPtr]::Zero)\nStart-Sleep -Milliseconds 30\n`;
    for (const vk of [...vks].reverse())
      body += `[K]::keybd_event(${vk},0,${fl(vk) | 2},[UIntPtr]::Zero)\nStart-Sleep -Milliseconds 30\n`;
    body += "Start-Sleep -Milliseconds 150\n";
  }
  if (!body) throw new Error("nenhuma tecla informada");
  await ps(KEY_TYPE + body);
}

async function webUpload(p) {
  const target = /^[a-zA-Z]:[\\/]|^\\\\/.test(p.url) ? pathToFileURL(p.url).href : p.url;
  const w = new BrowserWindow({
    show: /^s/i.test(p.show || ""),
    width: 1100,
    height: 760,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  const wc = w.webContents;
  try {
    await w.loadURL(target);
    const waitFor = async (sel) => {
      for (let i = 0; i < 40; i++) {
        if (await wc.executeJavaScript(`!!document.querySelector(${JSON.stringify(sel)})`)) return;
        await sleep(250);
      }
      throw new Error("elemento não encontrado: " + sel);
    };
    await waitFor(p.input);
    wc.debugger.attach("1.3");
    const { root } = await wc.debugger.sendCommand("DOM.getDocument");
    const { nodeId } = await wc.debugger.sendCommand("DOM.querySelector", { nodeId: root.nodeId, selector: p.input });
    if (!nodeId) throw new Error("campo de arquivo não encontrado: " + p.input);
    await wc.debugger.sendCommand("DOM.setFileInputFiles", { files: [p.file], nodeId });
    if (p.button) {
      await waitFor(p.button);
      await wc.executeJavaScript(`document.querySelector(${JSON.stringify(p.button)}).click()`);
    }
    await sleep((parseFloat(p.wait) || 3) * 1000);
    const text = await wc.executeJavaScript("document.body.innerText");
    return String(text).trim().slice(0, 500) || "enviado";
  } finally {
    try { wc.debugger.detach(); } catch {}
    if (!w.isDestroyed()) w.destroy();
  }
}

class StopFlow extends Error {}
class CancelFlow extends Error {}

// Segura o fluxo enquanto estiver pausado; lança CancelFlow se foi finalizado.
async function checkpoint(ctl) {
  if (!ctl) return;
  while (ctl.paused && !ctl.stopped) {
    await new Promise((r) => { ctl.wake = r; setTimeout(r, 250); });
  }
  if (ctl.stopped) throw new CancelFlow();
}

// Espera em pedaços: a contagem congela na pausa e corta na hora ao finalizar.
async function waitFor(ms, ctl) {
  if (!ctl) return sleep(ms);
  let left = ms;
  while (left > 0) {
    await checkpoint(ctl);
    const chunk = Math.min(left, 100);
    await new Promise((r) => { ctl.wake = r; setTimeout(r, chunk); });
    if (!ctl.paused) left -= chunk;
  }
  await checkpoint(ctl);
}

// ---- Clicar no elemento / Janela do programa (ver uia.js) ----
const secs = (v, def) => { const n = parseFloat(String(v ?? "").replace(",", ".")); return isNaN(n) ? def : Math.max(0, n); };
const procName = (p) => String(p.programa || (p.caminho ? path.basename(p.caminho) : "")).trim().replace(/\.exe$/i, "");

async function clickElement(p, ctx) {
  let pos = {};
  try { pos = JSON.parse(p.pos || "{}"); } catch {}
  const spec = { ...pos, proc: procName(p), title: p.janela || "", name: p.nome || "", type: p.tipo || "", aid: p.id || "", kind: p.kind || "simples" };
  if (!spec.proc) throw new Error("falta o programa: capture o elemento de novo (botão 🎯)");
  const hasId = !!(spec.name || spec.aid);
  const parar = /^parar/i.test(p.se_nao_achar || "");
  const limit = Date.now() + secs(p.espera, 10) * 1000;
  const u = getUia();
  let r;
  // Tenta até achar (a tela pode ainda estar carregando); a posição fica para a última tentativa.
  for (;;) {
    await checkpoint(ctx.ctl);
    const final = Date.now() >= limit;
    r = await u.tryClick(spec, !hasId || (final && !parar));
    if (r.state === "clicked") break;
    if (final) break;
    await waitFor(300, ctx.ctl);
  }
  if (r.state === "nowindow") throw new Error(`a janela do programa ${spec.proc} não está aberta`);
  if (r.state !== "clicked") throw new Error(`não achei o ${describeEl(p)} na tela`);
  if (r.how === "posicao" && hasId) log(`   ↳ não achei o ${describeEl(p)}: cliquei pela posição dentro da janela`);
  return ctx.last;
}

async function focusWindow(p, ctx) {
  const spec = { proc: procName(p), title: p.janela || "", state: /^max/i.test(p.estado || "") ? "max" : "" };
  if (!spec.proc) throw new Error("informe o programa (ex.: BitBarAdmin2) ou o caminho do .exe");
  const u = getUia();
  let r = await u.focus(spec);
  if (r.state === "ok") return ctx.last;
  const mode = String(p.fechado || "abrir e esperar").toLowerCase();
  if (!p.caminho || mode.startsWith("parar")) throw new Error(`o programa ${spec.proc} não está aberto`);
  const e = await shell.openPath(p.caminho);
  if (e) throw new Error(e);
  if (mode.includes("parar")) throw new Error(`o programa ${spec.proc} estava fechado. Abri agora: espere carregar (e faça o login, se pedir) e rode de novo.`);
  log(`   ↳ ${spec.proc} estava fechado: abrindo e esperando a janela...`);
  const limit = Date.now() + secs(p.espera, 60) * 1000;
  while (Date.now() < limit) {
    await waitFor(1000, ctx.ctl);
    r = await u.focus(spec);
    if (r.state === "ok") { await waitFor(1500, ctx.ctl); await u.focus(spec); return ctx.last; }
  }
  throw new Error(`abri o ${spec.proc}, mas a janela não apareceu em ${secs(p.espera, 60)}s`);
}

async function executeSingleStep(type, p, ctx) {
  switch (type) {
    case "click_element":
      return clickElement(p, ctx);
    case "window":
      return focusWindow(p, ctx);
    case "whatsapp_file":
      if (!wa) throw new Error("WhatsApp indisponível");
      return wa.sendFileTo({ file: p.file, to: p.to, caption: p.caption, chat: ctx._waChat });
    case "http": {
      const method = (p.method || "GET").toUpperCase();
      const opts = { method, headers: JSON.parse(p.headers || "{}") };
      if (p.body && !["GET", "HEAD"].includes(method)) opts.body = p.body;
      const r = await fetch(p.url, opts);
      const text = await r.text();
      if (!r.ok) throw new Error(`HTTP ${r.status}: ${text.slice(0, 200)}`);
      return text;
    }
    case "command":
      return await new Promise((resolve, reject) => {
        const child = exec(p.cmd, { windowsHide: true, timeout: (parseInt(p.timeout) || 300) * 1000, encoding: "utf8" }, (err, stdout, stderr) => {
          const out = ((stdout || "") + (stderr || "")).trim();
          if (ctx.ctl) ctx.ctl.child = null;
          if (ctx.ctl && ctx.ctl.stopped) return reject(new CancelFlow());
          err ? reject(new Error(out || err.message)) : resolve(out);
        });
        if (ctx.ctl) ctx.ctl.child = child;
      });
    case "delay":
      await waitFor((parseFloat(p.seconds) || 0) * 1000, ctx.ctl);
      return ctx.last;
    case "write_file": {
      let targetPath = p.path;
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      if (fs.existsSync(targetPath)) {
        const mode = (p.on_duplicate || "sobrescrever").toLowerCase();
        if (mode.includes("parar") || mode.includes("erro") || mode === "stop") {
          throw new Error(`Conflito: O arquivo já existe (${targetPath})`);
        } else if (mode.includes("renomear") || mode === "rename") {
          const dir = path.dirname(targetPath);
          const ext = path.extname(targetPath);
          const base = path.basename(targetPath, ext);
          let counter = 1;
          while (fs.existsSync(targetPath)) {
            targetPath = path.join(dir, `${base}_${counter}${ext}`);
            counter++;
          }
        }
      }
      if (/^s/i.test(p.append) && fs.existsSync(targetPath)) {
        fs.appendFileSync(targetPath, p.content + "\n");
      } else {
        fs.writeFileSync(targetPath, p.content);
      }
      return p.content;
    }
    case "open":
      if (/^https?:/i.test(p.target)) await shell.openExternal(p.target);
      else {
        const e = await shell.openPath(p.target);
        if (e) throw new Error(e);
      }
      return ctx.last;
    case "message":
      await dialog.showMessageBox({ type: "info", title: p.title, message: p.text, buttons: ["OK"] });
      return ctx.last;
    case "email": {
      const port = parseInt(p.port) || 465;
      const t = nodemailer.createTransport({ host: p.host, port, secure: port === 465, auth: { user: p.user, pass: p.password } });
      await t.sendMail({ from: p.user, to: p.to, subject: p.subject, text: p.body });
      return "enviado";
    }
    case "set_var":
      ctx[p.name] = p.value;
      return p.value;
    case "if_contains":
      if (!String(ctx.last).includes(p.text)) throw new StopFlow();
      return ctx.last;
    case "web_upload":
      return await webUpload(p);
    case "http_upload": {
      const fd = new FormData();
      fd.append(p.field || "file", new Blob([fs.readFileSync(p.file)]), path.basename(p.file));
      const r = await fetch(p.url, { method: "POST", headers: JSON.parse(p.headers || "{}"), body: fd });
      const text = await r.text();
      if (!r.ok) throw new Error(`HTTP ${r.status}: ${text.slice(0, 200)}`);
      return text;
    }
    case "mouse_click": {
      const x = parseInt(p.x), y = parseInt(p.y);
      if (isNaN(x) || isNaN(y)) throw new Error("coordenadas inválidas");
      const clicks = /^d/i.test(p.kind || "") ? 2 : 1;
      const right = /^dir/i.test(p.kind || "");
      const [dn, up] = right ? [8, 16] : [2, 4];
      let body = `[M]::SetCursorPos(${x},${y}); Start-Sleep -Milliseconds 150\n`;
      for (let i = 0; i < clicks; i++)
        body += `[M]::mouse_event(${dn},0,0,0,0); [M]::mouse_event(${up},0,0,0,0); Start-Sleep -Milliseconds 80\n`;
      await ps(MOUSE_TYPE + body);
      return ctx.last;
    }
    case "mouse_scroll": {
      const n = Math.round(parseFloat(p.amount));
      if (isNaN(n) || n === 0) throw new Error("quantidade de rolagem inválida");
      const x = parseInt(p.x), y = parseInt(p.y);
      const unit = (n > 0 ? -120 : 120) >>> 0;
      let body = !isNaN(x) && !isNaN(y) ? `[M]::SetCursorPos(${x},${y}); Start-Sleep -Milliseconds 150\n` : "";
      for (let i = 0; i < Math.abs(n); i++)
        body += `[M]::mouse_event(2048,0,0,${unit},0); Start-Sleep -Milliseconds 40\n`;
      await ps(MOUSE_TYPE + body);
      return ctx.last;
    }
    case "type_text": {
      const escText = p.text.replace(/[+^%~(){}\[\]]/g, (m) => `{${m}}`);
      await sendKeys(escText + (/^s/i.test(p.enter || "") ? "{ENTER}" : ""));
      return ctx.last;
    }
    case "press_keys":
      await pressKeys(p.keys);
      return ctx.last;
    case "mouse_pos": {
      await waitFor((parseFloat(p.seconds) || 5) * 1000, ctx.ctl);
      return await ps(MOUSE_TYPE + '$c=[System.Windows.Forms.Cursor]::Position; "$($c.X),$($c.Y)"');
    }
    default:
      throw new Error("ação desconhecida: " + type);
  }
}

async function runStep(step, ctx) {
  const p = {};
  for (const [k, v] of Object.entries(step.params)) p[k] = render(v, ctx);
  const repeatCount = Math.max(1, parseInt(p.repeat) || 1);
  const waitMs = Math.max(0, (parseFloat(String(p.after || "0").replace(",", ".")) || 0) * 1000);
  let lastResult = ctx.last;

  for (let i = 0; i < repeatCount; i++) {
    if (i > 0) await waitFor(100, ctx.ctl);
    await checkpoint(ctx.ctl);
    lastResult = await executeSingleStep(step.type, p, ctx);
    ctx.last = lastResult;
  }

  if (waitMs > 0) {
    log(`   ⏱ aguardando ${waitMs / 1000}s...`);
    await waitFor(waitMs, ctx.ctl);
  }
  return lastResult;
}

// ---- Indicador verde flutuante de execução ----
function showStatusOverlay(text = "Executando...", paused = false) {
  const bg = paused ? "#f9a825" : "#2e7d32";
  const fg = paused ? "#1a1a1a" : "#fff";
  const icon = paused ? "⏸" : "●";
  const keys = paused ? "F10 retoma · F12 finaliza" : "F10 pausa · F12 finaliza";
  const safe = String(text).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const html = `<body style="margin:0;font:600 13px Segoe UI;background:${bg};color:${fg};display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;border-radius:6px;box-shadow:0 4px 12px rgba(0,0,0,0.3);white-space:nowrap;overflow:hidden">${icon} ${safe}<small style="font-weight:400;opacity:.85">${keys}</small></body>`;
  if (statusOverlay && !statusOverlay.isDestroyed()) {
    statusOverlay.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html));
    return;
  }
  const wa = screen.getPrimaryDisplay().workArea;
  statusOverlay = new BrowserWindow({
    width: 300, height: 52,
    x: wa.x + wa.width - 320, y: wa.y + 12,
    frame: false, alwaysOnTop: true, focusable: false,
    skipTaskbar: true, resizable: false, show: false, transparent: true
  });
  statusOverlay.setIgnoreMouseEvents(true);
  statusOverlay.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html));
  statusOverlay.once("ready-to-show", () => statusOverlay.showInactive());
}

function hideStatusOverlay() {
  if (statusOverlay && !statusOverlay.isDestroyed()) {
    statusOverlay.destroy();
    statusOverlay = null;
  }
}

// vars: valores iniciais para {{nome}} (ex.: vindos de um pedido no WhatsApp).
async function runFlow(flow, vars = {}) {
  if (running.has(flow.id)) {
    log(`'${flow.name}' já está em execução, ignorado`);
    return { status: "busy" };
  }
  running.add(flow.id);
  const ctl = { paused: false, stopped: false, child: null, wake: null, name: flow.name, step: 0 };
  controls.set(flow.id, ctl);
  if (wa) wa.runningChanged(controls.size);
  registerRunKeys();
  sendRunState(flow.id);
  log(`▶ Iniciando '${flow.name}'`);
  refreshStatusOverlay();
  const ctx = { ...vars, last: "", ctl };
  try {
    for (let i = 0; i < flow.steps.length; i++) {
      const st = flow.steps[i];
      const label = LABELS[st.type] || st.type;
      try {
        await checkpoint(ctl);
        ctl.step = i;
        sendRunState(flow.id);
        ctx.last = await runStep(st, ctx);
        log(`   ${i + 1}. ${label} OK  ${String(ctx.last).replace(/\s+/g, " ").slice(0, 80)}`);
      } catch (e) {
        if (e instanceof CancelFlow) {
          log(`⏹ '${flow.name}' finalizado pelo usuário no passo ${i + 1}`);
          return { status: "stopped", step: i + 1 };
        }
        if (e instanceof StopFlow) {
          log(`   ${i + 1}. ${label}: condição não atendida, fluxo encerrado`);
          return { status: "condition", step: i + 1 };
        }
        log(`   ${i + 1}. ${label} ERRO: ${e.message}`);
        log(`■ '${flow.name}' interrompido`);
        return { status: "error", step: i + 1, message: e.message };
      }
    }
    log(`✔ '${flow.name}' concluído`);
    return { status: "done", last: ctx.last };
  } finally {
    running.delete(flow.id);
    controls.delete(flow.id);
    sendRunState(flow.id);
    if (!controls.size) unregisterRunKeys();
    if (wa) wa.runningChanged(controls.size);
    refreshStatusOverlay();
  }
}

// ---- Pausar / retomar / finalizar a execução ----
function sendRunState(id) {
  const ctl = controls.get(id);
  const state = !ctl ? "idle" : ctl.paused ? "paused" : "running";
  if (win && !win.isDestroyed()) win.webContents.send("run:state", { id, state, step: ctl ? ctl.step : -1 });
}

function refreshStatusOverlay() {
  const list = [...controls.values()];
  if (!list.length) return hideStatusOverlay();
  const allPaused = list.every((c) => c.paused);
  const what = list.length === 1 ? list[0].name : `${list.length} fluxos`;
  showStatusOverlay(`${allPaused ? "Pausado" : "Executando"}: ${what}`, allPaused);
}

function pauseRun(id, pause) {
  const ctl = controls.get(id);
  if (!ctl || ctl.stopped || ctl.paused === pause) return;
  ctl.paused = pause;
  log(pause ? `⏸ '${ctl.name}' pausado (passo ${ctl.step + 1})` : `▶ '${ctl.name}' retomado`);
  if (!pause && ctl.wake) ctl.wake();
  sendRunState(id);
  refreshStatusOverlay();
}

function stopRun(id) {
  const ctl = controls.get(id);
  if (!ctl || ctl.stopped) return;
  ctl.stopped = true;
  ctl.paused = false;
  log(`⏹ Finalizando '${ctl.name}'...`);
  if (ctl.child) {
    try { exec(`taskkill /pid ${ctl.child.pid} /T /F`, { windowsHide: true }); } catch {}
  }
  if (ctl.wake) ctl.wake();
}

// Atalhos globais (funcionam com a janela minimizada), só enquanto algo executa.
// F10: pausa tudo / retoma tudo. F12: finaliza tudo.
let runKeys = false;
function registerRunKeys() {
  if (runKeys) return;
  runKeys = true;
  globalShortcut.register("F10", () => {
    const ids = [...controls.keys()];
    const anyRunning = ids.some((id) => !controls.get(id).paused);
    ids.forEach((id) => pauseRun(id, anyRunning));
  });
  globalShortcut.register("F12", () => [...controls.keys()].forEach(stopRun));
}
function unregisterRunKeys() {
  if (!runKeys) return;
  runKeys = false;
  globalShortcut.unregister("F10");
  globalShortcut.unregister("F12");
}

function computeNext(flow, after) {
  const { type, value } = flow.trigger;
  const val = (value || "").trim();
  try {
    if (type === "interval") {
      const s = parseFloat(val);
      return isNaN(s) ? null : new Date(after.getTime() + Math.max(1, s) * 1000);
    }
    if (type === "daily") {
      const c = [];
      for (const part of val.split(",")) {
        const [h, m] = part.trim().split(":").map(Number);
        if (isNaN(h) || isNaN(m)) continue;
        for (const d of [0, 1]) {
          const x = new Date(after);
          x.setDate(x.getDate() + d);
          x.setHours(h, m, 0, 0);
          if (x > after) c.push(x);
        }
      }
      return c.length ? new Date(Math.min(...c)) : null;
    }
    if (type === "once") {
      const x = new Date(val.replace(" ", "T"));
      return !isNaN(x) && x > after ? x : null;
    }
  } catch {}
  return null;
}

function tick() {
  const now = new Date();
  for (const f of flows) {
    if (!f.enabled || f.trigger.type === "manual") {
      nextRun.delete(f.id);
      continue;
    }
    const sig = JSON.stringify(f.trigger);
    let e = nextRun.get(f.id);
    if (!e || e.sig !== sig) {
      e = { sig, at: computeNext(f, now) };
      nextRun.set(f.id, e);
    }
    if (e.at && now >= e.at) {
      runFlow(f);
      e.at = computeNext(f, now);
    }
  }
}

// ---- Gravador de mouse ----
const REC_SRC = `
using System; using System.Diagnostics; using System.Runtime.InteropServices; using System.Windows.Forms;
public class Rec {
  const int WH_MOUSE_LL = 14;
  const int WM_LBUTTONDOWN = 0x201, WM_RBUTTONDOWN = 0x204, WM_MOUSEWHEEL = 0x20A;
  delegate IntPtr Proc(int n, IntPtr w, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] struct PT { public int x, y; }
  [StructLayout(LayoutKind.Sequential)] struct MS { public PT pt; public uint data; public uint flags; public uint time; public IntPtr extra; }
  [DllImport("user32.dll")] static extern IntPtr SetWindowsHookEx(int id, Proc p, IntPtr h, uint t);
  [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr h, int n, IntPtr w, IntPtr l);
  [DllImport("kernel32.dll")] static extern IntPtr GetModuleHandle(string n);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  static Proc proc = Callback;
  static IntPtr hook = IntPtr.Zero;
  static IntPtr Callback(int n, IntPtr w, IntPtr l) {
    if (n >= 0) {
      MS s = (MS)Marshal.PtrToStructure(l, typeof(MS));
      if ((s.flags & 1) == 0) {
        int m = w.ToInt32();
        if (m == WM_LBUTTONDOWN) Console.WriteLine("C|" + s.pt.x + "|" + s.pt.y + "|L");
        else if (m == WM_RBUTTONDOWN) Console.WriteLine("C|" + s.pt.x + "|" + s.pt.y + "|R");
        else if (m == WM_MOUSEWHEEL) { short d = (short)((s.data >> 16) & 0xFFFF); Console.WriteLine("S|" + s.pt.x + "|" + s.pt.y + "|" + d); }
        Console.Out.Flush();
      }
    }
    return CallNextHookEx(hook, n, w, l);
  }
  public static void Run() {
    SetProcessDPIAware();
    using (Process pr = Process.GetCurrentProcess())
    using (ProcessModule mod = pr.MainModule)
      hook = SetWindowsHookEx(WH_MOUSE_LL, proc, GetModuleHandle(mod.ModuleName), 0);
    Application.Run();
  }
}
`;
const REC_PS = '$src = @"\n' + REC_SRC + '\n"@\nAdd-Type -ReferencedAssemblies System.Windows.Forms -TypeDefinition $src\n[Rec]::Run()';

let rec = null;
const SELF = new RegExp("^(" + path.basename(process.execPath, ".exe").replace(/\W/g, "") + "|electron|autoflow)$", "i");

function eventsToSteps(events, pauses) {
  const acts = [];
  for (const e of events) {
    const prev = acts[acts.length - 1];
    if (e.type === "C") {
      if (prev && prev.type === "click" && prev.kind === "simples" && e.v === "L" && prev.btn === "L" && Math.abs(prev.x - e.x) <= 4 && Math.abs(prev.y - e.y) <= 4 && e.t - prev.end < 500) {
        prev.kind = "duplo";
        prev.end = e.t;
        continue;
      }
      acts.push({ type: "click", kind: e.v === "R" ? "direito" : "simples", btn: e.v, x: e.x, y: e.y, info: e.info, start: e.t, end: e.t });
    } else {
      const d = parseInt(e.v) || 0;
      if (prev && prev.type === "scroll" && e.t - prev.end < 700) {
        prev.delta += d;
        prev.end = e.t;
        prev.x = e.x;
        prev.y = e.y;
        continue;
      }
      acts.push({ type: "scroll", delta: d, x: e.x, y: e.y, start: e.t, end: e.t });
    }
  }
  const steps = [];
  let lastEnd = null;
  for (const a of acts) {
    if (pauses && lastEnd !== null) {
      const gap = (a.start - lastEnd) / 1000;
      if (gap >= 0.4) steps.push({ type: "delay", params: { seconds: String(Math.round(gap * 10) / 10) } });
    }
    if (a.type === "click") {
      const info = a.info;
      // Clique numa janela de programa: vira "Clicar no elemento" (funciona em outra tela/resolução).
      const usable = info && info.proc && info.ww && !SELF.test(info.proc) && !(info.proc === "explorer" && !info.title);
      if (usable) steps.push({ type: "click_element", params: stepFromInfo(info, a.kind) });
      else steps.push({ type: "mouse_click", params: { x: String(a.x), y: String(a.y), kind: a.kind } });
    } else {
      const n = Math.round(-a.delta / 120);
      if (n === 0) continue;
      steps.push({ type: "mouse_scroll", params: { x: String(a.x), y: String(a.y), amount: String(n) } });
    }
    lastEnd = a.end;
  }
  return steps;
}

function startRec(opts) {
  if (rec) return;
  if (process.platform !== "win32") {
    log("Gravador disponível apenas no Windows");
    return;
  }
  const events = [];
  getUia().warm();
  const enc = Buffer.from(REC_PS, "utf16le").toString("base64");
  const child = spawn("powershell", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", enc], { windowsHide: true });
  rec = { child, events, pauses: opts.pauses !== false, overlay: null, err: "", timer: null };
  let buf = "";
  child.stdout.on("data", (d) => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      const [t, x, y, v] = line.split("|");
      if ((t === "C" || t === "S") && v !== undefined) {
        const ev = { t: Date.now(), type: t, x: +x, y: +y, v };
        // O que foi clicado (botão, campo...): lido na hora, antes de a tela mudar.
        if (t === "C") ev.info = getUia().inspectAt(+x, +y).catch(() => null);
        events.push(ev);
      }
    }
  });
  child.stderr.on("data", (d) => { rec && (rec.err += d.toString()); });
  child.on("exit", () => {
    if (rec) {
      if (rec.err) log("Gravador encerrou com erro: " + rec.err.slice(0, 300));
      stopRec();
    }
  });

  const html = '<body style="margin:0;font:600 14px Segoe UI;background:#c62828;color:#fff;display:flex;align-items:center;justify-content:center;height:100vh">● Gravando — pressione F9 para parar</body>';
  const wa = screen.getPrimaryDisplay().workArea;
  const ov = new BrowserWindow({ width: 340, height: 44, x: wa.x + wa.width - 360, y: wa.y + 12, frame: false, alwaysOnTop: true, focusable: false, skipTaskbar: true, resizable: false, show: false });
  ov.setIgnoreMouseEvents(true);
  ov.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html));
  ov.once("ready-to-show", () => ov.showInactive());
  rec.overlay = ov;

  globalShortcut.register("F9", stopRec);
  rec.timer = setTimeout(stopRec, 10 * 60 * 1000);
  win.minimize();
  log("⏺ Gravando mouse... faça as ações e pressione F9 para parar.");
}

async function stopRec() {
  if (!rec) return;
  const r = rec;
  rec = null;
  clearTimeout(r.timer);
  globalShortcut.unregister("F9");
  try { exec(`taskkill /pid ${r.child.pid} /T /F`, { windowsHide: true }); } catch {}
  if (r.overlay && !r.overlay.isDestroyed()) r.overlay.destroy();
  if (win && !win.isDestroyed()) { win.restore(); win.focus(); }
  for (const e of r.events) if (e.info) e.info = await Promise.race([e.info, sleep(5000).then(() => null)]);
  const steps = eventsToSteps(r.events, r.pauses);
  log(`⏹ Gravação finalizada: ${steps.length} passo(s) criado(s).`);
  if (win && !win.isDestroyed()) win.webContents.send("rec:done", steps);
}

// ---- Atualização automática ----
let updateDownloaded = false;

function setupAutoUpdater() {
  log(`Versão instalada: ${app.getVersion()}`);
  if (!app.isPackaged) {
    log("[update] Desativado em modo desenvolvimento.");
    return;
  }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on("checking-for-update", () => log("[update] Procurando atualizações..."));
  autoUpdater.on("update-available", (i) => log(`[update] Nova versão ${i.version} encontrada. Baixando...`));
  autoUpdater.on("update-not-available", (i) => log(`[update] Nenhuma atualização.`));
  autoUpdater.on("error", (e) => log(`[update] ERRO: ${String(e && (e.message || e))}`));
  autoUpdater.on("update-downloaded", async (i) => {
    updateDownloaded = true;
    const { response } = await dialog.showMessageBox(win, {
      type: "info", buttons: ["Reiniciar agora", "Depois"], defaultId: 0, cancelId: 1,
      title: "Atualização disponível", message: `O AutoFlow ${i.version} foi baixado.`
    });
    if (response === 0) autoUpdater.quitAndInstall();
  });
  const check = () => { if (!updateDownloaded) autoUpdater.checkForUpdates().catch((e) => log(`[update] Falha: ${e.message}`)); };
  check();
  setInterval(check, 4 * 60 * 60 * 1000);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1120, height: 780, minWidth: 900, minHeight: 600,
    backgroundColor: "#0f1117", title: "AutoFlow",
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false },
  });
  win.loadFile("index.html");
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    load();
    createWindow();
    const sendUi = (ch, data) => { if (win && !win.isDestroyed()) win.webContents.send(ch, data); };
    ia = createIA({ userData: app.getPath("userData"), log, send: sendUi });
    catalog = createCatalog({ userData: app.getPath("userData"), log });
    wa = createWhatsApp({
      ia,
      catalog,
      userData: app.getPath("userData"),
      log,
      send: sendUi,
      getFlows: () => flows,
      runFlow,
      pauseRun,
      stopRun,
      getRunning: () => [...controls.entries()].map(([id, c]) => ({ id, paused: c.paused, step: c.step })),
    });
    setInterval(tick, 1000);
    win.webContents.once("did-finish-load", () => {
      log("AutoFlow iniciado. Mantenha o programa aberto para os agendamentos rodarem.");
      setupAutoUpdater();
      wa.autoStart();
      ia.autoStart();
    });
  });
  app.on("window-all-closed", () => app.quit());
}

ipcMain.handle("flows:get", () => flows);
ipcMain.handle("flows:save", (_, f) => { flows = f; save(); });
ipcMain.handle("folders:get", () => folders);
ipcMain.handle("folders:save", (_, f) => {
  folders = Array.isArray(f) ? f : [];
  fs.mkdirSync(path.dirname(FOLDERS()), { recursive: true });
  fs.writeFileSync(FOLDERS(), JSON.stringify(folders, null, 2));
});
ipcMain.handle("flow:run", (_, id) => { const f = flows.find((x) => x.id === id); return f ? runFlow(f) : null; });
ipcMain.handle("wa:get", () => wa.getState());
ipcMain.handle("wa:connect", () => wa.connect());
ipcMain.handle("wa:disconnect", (_, logout) => wa.disconnect(!!logout));
ipcMain.handle("wa:config", (_, c) => wa.saveConfig(c || {}));
ipcMain.handle("wa:pickFolder", async () => {
  const r = await dialog.showOpenDialog(win, { title: "Pasta com os arquivos que o robô pode enviar", properties: ["openDirectory", "multiSelections"] });
  return r.canceled ? [] : r.filePaths;
});
ipcMain.handle("ia:get", () => ia.getState());
ipcMain.handle("ia:config", (_, c) => ia.saveConfig(c || {}));
ipcMain.handle("ia:download", (_, id) => { ia.startDownload(id).catch(() => {}); return ia.getState(); });
ipcMain.handle("ia:cancel", () => ia.cancelDownload());
ipcMain.handle("ia:remove", (_, id) => ia.removeModel(id));
// ---- Chat local: conversa com o assistente dentro do AutoFlow, sem WhatsApp ----
// Usa exatamente o mesmo atendimento do WhatsApp (comandos com "/" e pedidos para a IA);
// as respostas, prints e PDFs vão para a aba Chat em vez de uma conversa do WhatsApp.
const CHAT_DIR = () => path.join(require("os").tmpdir(), "autoflow-chat");
function chatMsg(text, media) {
  const m = { from: "bot", text: String(text || "") };
  if (Buffer.isBuffer(media)) {
    const mime = media[0] === 0xff && media[1] === 0xd8 ? "image/jpeg" : "image/png";
    m.image = `data:${mime};base64,${media.toString("base64")}`;
  } else if (media && Buffer.isBuffer(media.document)) {
    fs.mkdirSync(CHAT_DIR(), { recursive: true });
    const file = path.join(CHAT_DIR(), path.basename(media.fileName || "arquivo"));
    fs.writeFileSync(file, media.document);
    m.file = { name: path.basename(file), path: file, size: media.document.length };
  }
  return m;
}
ipcMain.handle("chat:send", async (_, raw) => {
  const text = String(raw || "").trim().slice(0, 2000);
  if (!text || !wa) return false;
  const reply = async (t, media) => { if (win && !win.isDestroyed()) win.webContents.send("chat:msg", chatMsg(t, media)); };
  reply.chat = "local";
  log(`💬 Chat: ${text}`);
  try {
    if (text.startsWith("/")) await wa.handleCommand(text, reply);
    else {
      const st = ia.getState();
      const model = st.models.find((m) => m.id === st.config.model);
      if ((!model || !model.installed) && !wa.loteActive("local")) {
        await reply("🧠 A IA ainda não está baixada. Na aba *WhatsApp*, no quadro *Assistente com IA*, clique em *Baixar*.\n\nEnquanto isso, os comandos com / já funcionam aqui: */comandos*, */status*, */print*...");
      } else {
        reply.beforeIA = async () => { if (ia.getState().status !== "pronta") await reply("⏳ Carregando a IA (só na primeira mensagem, alguns segundos)..."); };
        await wa.handleNatural(text, reply, "local");
      }
    }
  } catch (e) {
    await reply(`❌ ${e.message}`);
  }
  return true;
});
// 📎 Anexar um .txt no chat (cadastro em lote). Abre na pasta do chat, onde fica o modelo que o assistente mandou.
ipcMain.handle("chat:pick", async () => {
  const r = await dialog.showOpenDialog(win, { title: "Arquivo .txt com os produtos", defaultPath: CHAT_DIR(), properties: ["openFile"], filters: [{ name: "Texto", extensions: ["txt", "csv"] }] });
  return r.canceled || !r.filePaths.length ? null : { path: r.filePaths[0], name: path.basename(r.filePaths[0]) };
});
ipcMain.handle("chat:file", async (_, file) => {
  const f = String(file || "");
  if (!wa || !/\.(txt|csv)$/i.test(f)) return false;
  const reply = async (t, media) => { if (win && !win.isDestroyed()) win.webContents.send("chat:msg", chatMsg(t, media)); };
  reply.chat = "local";
  log(`💬 Chat: 📎 ${path.basename(f)}`);
  try {
    if (fs.statSync(f).size > 2 * 1024 * 1024) return reply("📋 Arquivo grande demais para cadastro em lote (máximo 2 MB)."), true;
    const ok = await wa.handleFile({ name: path.basename(f), data: fs.readFileSync(f) }, reply, "local");
    if (!ok) await reply("Só sei ler arquivos .txt aqui (cadastro em lote).");
  } catch (e) {
    await reply(`❌ ${e.message}`);
  }
  return true;
});
// ---- Catálogo de produtos ----
ipcMain.handle("catalog:get", () => (catalog ? catalog.summary() : null));
ipcMain.handle("catalog:import", async () => {
  const r = await dialog.showOpenDialog(win, { title: "Relatório de produtos (exportado do sistema)", properties: ["openFile"], filters: [{ name: "Relatório HTML", extensions: ["html", "htm"] }] });
  if (r.canceled || !r.filePaths.length) return { canceled: true };
  try { return { ok: true, summary: catalog.importFile(r.filePaths[0]) }; }
  catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle("catalog:reload", () => {
  const s = catalog.summary();
  if (!s) return { ok: false, error: "nenhum catálogo importado" };
  try { return { ok: true, summary: catalog.importFile(s.source) }; }
  catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle("catalog:remove", () => { catalog.remove(); return null; });
// Abre um PDF que o assistente "mandou" no chat (só os arquivos da pasta do chat).
ipcMain.handle("chat:open", (_, file) => {
  const f = path.resolve(String(file || ""));
  if (path.dirname(f) !== path.resolve(CHAT_DIR())) return "arquivo inválido";
  return shell.openPath(f);
});
ipcMain.handle("ia:test", async (_, text) => {
  try { return { ok: true, r: await ia.interpret(String(text || ""), flows, null) }; }
  catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle("flow:pause", (_, id, pause) => pauseRun(id, !!pause));
ipcMain.handle("flow:stop", (_, id) => stopRun(id));
ipcMain.handle("flow:states", () => [...controls.entries()].map(([id, c]) => ({ id, state: c.paused ? "paused" : "running", step: c.step })));
ipcMain.handle("flow:export", async (_, flow) => {
  const { filePath } = await dialog.showSaveDialog({
    title: "Exportar Fluxo", defaultPath: `${(flow.name || "fluxo").replace(/[^a-z0-9]/gi, "_").toLowerCase()}.json`,
    filters: [{ name: "JSON", extensions: ["json"] }]
  });
  if (filePath) { fs.writeFileSync(filePath, JSON.stringify(flow, null, 2), "utf8"); return true; }
  return false;
});
ipcMain.handle("flow:import", async () => {
  const { filePaths } = await dialog.showOpenDialog({ title: "Importar Fluxo", filters: [{ name: "JSON", extensions: ["json"] }], properties: ["openFile"] });
  if (filePaths && filePaths.length > 0) {
    try { return JSON.parse(fs.readFileSync(filePaths[0], "utf8")); } catch (e) { throw new Error("Erro ao ler JSON: " + e.message); }
  }
  return null;
});
ipcMain.handle("auto:get", () => app.getLoginItemSettings().openAtLogin);
ipcMain.handle("auto:set", (_, v) => app.setLoginItemSettings({ openAtLogin: !!v }));
// Captura de um elemento para a ação "Clicar no elemento": o usuário aponta o mouse e aperta F8.
let capturing = null;
ipcMain.handle("uia:capture", () => new Promise((resolve) => {
  if (capturing || rec) return resolve(null);
  const u = getUia();
  u.warm();
  const html = '<body style="margin:0;font:600 14px Segoe UI;background:#1565c0;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh">🎯 Aponte o mouse para o botão e aperte F8<small style="font-weight:400;opacity:.85">Esc cancela</small></body>';
  const wa = screen.getPrimaryDisplay().workArea;
  const ov = new BrowserWindow({ width: 380, height: 54, x: wa.x + wa.width - 400, y: wa.y + 12, frame: false, alwaysOnTop: true, focusable: false, skipTaskbar: true, resizable: false, show: false });
  ov.setIgnoreMouseEvents(true);
  ov.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html));
  ov.once("ready-to-show", () => ov.showInactive());
  const finish = async (ok) => {
    if (!capturing) return;
    clearTimeout(capturing.timer);
    capturing = null;
    globalShortcut.unregister("F8");
    globalShortcut.unregister("Escape");
    let out = null;
    if (ok) {
      try { const info = await u.inspect(); out = { info, step: stepFromInfo(info) }; }
      catch (e) { out = { error: e.message }; }
    }
    if (!ov.isDestroyed()) ov.destroy();
    if (win && !win.isDestroyed()) { win.restore(); win.focus(); }
    resolve(out);
  };
  capturing = { timer: setTimeout(() => finish(false), 120000) };
  globalShortcut.register("F8", () => finish(true));
  globalShortcut.register("Escape", () => finish(false));
  win.minimize();
}));
ipcMain.handle("rec:start", (_, o) => startRec(o || {}));
ipcMain.handle("rec:stop", () => stopRec());
app.on("will-quit", () => { globalShortcut.unregisterAll(); if (uia) uia.stop(); });
