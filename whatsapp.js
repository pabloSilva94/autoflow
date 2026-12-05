// ---- Controle do AutoFlow pelo WhatsApp (Baileys) ----
// Conecta como um "aparelho conectado" (igual ao WhatsApp Web), lê as mensagens
// que chegam e executa os comandos que começam com "/". Se a IA local estiver
// ligada, as mensagens sem "/" são interpretadas por ela (ver ia.js).
// Só obedece aos números autorizados (e, se ligado, às mensagens que o próprio
// número conectado manda para si mesmo).

const path = require("path");
const fs = require("fs");
const QRCode = require("qrcode");
const screen = require("./screen");
const files = require("./files");
const { flowInputs } = require("./ia");
const Lote = require("./lote");

// Perguntas que o fluxo define para cada {{variável}} (texto e opções), usadas
// quando a IA conversa para pegar os valores antes de rodar.
const normTxt = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const optList = (s) => String(s || "").split(/[\n,;]/).map((x) => x.trim()).filter(Boolean);
// fonte: "" = perguntar; "grupos" = escolher um grupo do catálogo; "proximo_codigo" = automático
// (último + 1); "codigo_livre" = automático (primeiro código livre no meio do grupo).
const AUTO_FONTES = new Set(["proximo_codigo", "codigo_livre"]);
function askOf(f, name) {
  const q = (f.perguntas || {})[name] || {};
  return { texto: String(q.texto || "").trim(), opcoes: optList(q.opcoes), fonte: String(q.fonte || "") };
}
// Variável com o nome do produto (para avisar se já existe no catálogo).
const NAME_VAR = /^(nome|produto|descricao|titulo|nome_produto|produto_nome)$/i;
// Acha a opção pelo número ("2") ou pelo nome ("cozinha", "impressora da cozinha").
function matchOpt(text, opcoes) {
  const t = normTxt(text).replace(/^(a|o|na|no|da|do)\s+/, "");
  if (/^\d{1,2}$/.test(t)) return opcoes[parseInt(t, 10) - 1] || null;
  const exact = opcoes.find((o) => normTxt(o) === t);
  if (exact) return exact;
  const part = opcoes.filter((o) => { const n = normTxt(o); return t && (n.includes(t) || t.includes(n)); });
  return part.length === 1 ? part[0] : null;
}
const fmtOpts = (opcoes) => opcoes.map((o, i) => `*${i + 1}.* ${o}`).join("\n");

// Logger mudo exigido pelo Baileys (o que importa vai para o log do AutoFlow).
const silent = {
  level: "silent",
  child() { return silent; },
  trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {},
};

const digits = (s) => String(s || "").replace(/\D/g, "");

function createWhatsApp(deps) {
  // deps: { userData, log, send, getFlows, runFlow, pauseRun, stopRun, getRunning, ia? }
  const CONFIG = path.join(deps.userData, "whatsapp.json");
  const AUTH = path.join(deps.userData, "whatsapp-auth");

  let config = { enabled: false, allowSelf: true, allowed: [], watchDialogs: true, fileFolders: [], lastJid: null };
  try { config = { ...config, ...JSON.parse(fs.readFileSync(CONFIG, "utf8")) }; } catch {}

  let sock = null;
  let lib = null;
  let status = "off"; // off | connecting | qr | connected
  let qr = null;      // QR em data URL, para a tela
  let me = null;      // número conectado
  let connectedAt = 0;
  let retry = null;
  let wanted = false; // o usuário quer ficar conectado
  const seen = new Set();
  const sentByUs = new Set();
  let watcher = null;  // vigia de mensagens na tela (só enquanto um fluxo roda)
  let pending = null;  // { dialog, resume: [ids de fluxos pausados por causa dela] }
  let filePick = null; // PDFs oferecidos para escolher: { chat, list, at }
  let talk = null;     // conversa com a IA: { chat, flowId, valores, faltando, step: "valor"|"confirmar", at }

  const pushState = () => deps.send("wa:state", getState());
  function getState() {
    return { status, qr, me, config };
  }
  function setStatus(s) {
    status = s;
    if (s !== "qr") qr = null;
    pushState();
  }
  function saveConfig(next) {
    config = {
      enabled: !!next.enabled,
      allowSelf: next.allowSelf !== false,
      allowed: (next.allowed || []).map(digits).filter((n) => n.length >= 8),
      watchDialogs: next.watchDialogs !== false,
      fileFolders: [...new Set((next.fileFolders || config.fileFolders || []).map((f) => String(f).trim()).filter(Boolean))],
      lastJid: next.lastJid || config.lastJid || null,
    };
    if (!config.watchDialogs) stopWatcher();
    fs.mkdirSync(path.dirname(CONFIG), { recursive: true });
    fs.writeFileSync(CONFIG, JSON.stringify(config, null, 2));
    pushState();
    return getState();
  }

  async function connect() {
    wanted = true;
    if (sock) return getState();
    if (!config.enabled) saveConfig({ ...config, enabled: true });
    clearTimeout(retry);
    setStatus("connecting");
    try {
      lib = lib || (await import("baileys"));
      const makeWASocket = lib.default || lib.makeWASocket;
      const { state, saveCreds } = await lib.useMultiFileAuthState(AUTH);
      let version;
      try { ({ version } = await lib.fetchLatestBaileysVersion()); } catch {}
      sock = makeWASocket({
        auth: state,
        logger: silent,
        browser: lib.Browsers.windows("AutoFlow"),
        markOnlineOnConnect: false,
        syncFullHistory: false,
        ...(version ? { version } : {}),
      });
      const current = sock;
      current.ev.on("creds.update", saveCreds);
      current.ev.on("connection.update", (u) => onConnection(current, u));
      current.ev.on("messages.upsert", (m) => onMessages(current, m).catch((e) => deps.log(`WhatsApp: erro ao tratar mensagem: ${e.message}`)));
    } catch (e) {
      sock = null;
      deps.log(`WhatsApp: não foi possível conectar: ${e.message}`);
      setStatus("off");
      scheduleRetry();
    }
    return getState();
  }

  function scheduleRetry() {
    if (!wanted) return;
    clearTimeout(retry);
    retry = setTimeout(connect, 5000);
  }

  async function onConnection(current, { connection, lastDisconnect, qr: code }) {
    if (current !== sock) return;
    if (code) {
      qr = await QRCode.toDataURL(code, { margin: 1, width: 280 });
      status = "qr";
      pushState();
    }
    if (connection === "open") {
      me = digits((current.user && current.user.id || "").split(":")[0].split("@")[0]);
      connectedAt = Date.now();
      deps.log(`📱 WhatsApp conectado (${me})`);
      setStatus("connected");
    }
    if (connection === "close") {
      sock = null;
      stopWatcher();
      const code = lastDisconnect && lastDisconnect.error && lastDisconnect.error.output && lastDisconnect.error.output.statusCode;
      if (code === lib.DisconnectReason.loggedOut) {
        deps.log("📱 WhatsApp desconectado pelo celular. Escaneie o QR code de novo para conectar.");
        fs.rmSync(AUTH, { recursive: true, force: true });
        me = null;
        setStatus("off");
        if (wanted) setTimeout(connect, 1000); // mostra um QR novo
        return;
      }
      setStatus(wanted ? "connecting" : "off");
      scheduleRetry();
    }
  }

  async function disconnect(logout) {
    wanted = false;
    clearTimeout(retry);
    const s = sock;
    sock = null;
    stopWatcher();
    if (s) {
      try { logout ? await s.logout() : s.end(undefined); } catch {}
    }
    if (logout) {
      fs.rmSync(AUTH, { recursive: true, force: true });
      me = null;
      deps.log("📱 WhatsApp desconectado e sessão apagada.");
    }
    saveConfig({ ...config, enabled: false });
    setStatus("off");
    return getState();
  }

  // ---- Mensagens ----
  const textOf = (msg) => {
    const m = msg.message || {};
    return (m.conversation || (m.extendedTextMessage && m.extendedTextMessage.text) || "").trim();
  };

  // Documento anexado (com ou sem legenda).
  const docOf = (msg) => {
    const m = msg.message || {};
    return m.documentMessage || (m.documentWithCaptionMessage && m.documentWithCaptionMessage.message && m.documentWithCaptionMessage.message.documentMessage) || null;
  };

  function isSelfChat(current, jid) {
    const { jidNormalizedUser } = lib;
    const mine = [current.user && current.user.id, current.user && current.user.lid]
      .filter(Boolean)
      .map((j) => jidNormalizedUser(j));
    return mine.includes(jidNormalizedUser(jid));
  }

  // Quem mandou, em número de telefone (ou null se o WhatsApp não informou).
  function senderNumber(key) {
    const { isPnUser } = lib;
    if (isPnUser(key.remoteJid)) return digits(key.remoteJid.split("@")[0]);
    if (key.remoteJidAlt && isPnUser(key.remoteJidAlt)) return digits(key.remoteJidAlt.split("@")[0]);
    return null;
  }

  async function onMessages(current, { messages, type }) {
    if (current !== sock || (type !== "notify" && type !== "append")) return;
    for (const msg of messages) {
      const key = msg.key || {};
      if (!key.id || seen.has(key.id) || sentByUs.has(key.id)) continue;
      seen.add(key.id);
      if (seen.size > 2000) seen.clear();

      const text = textOf(msg);
      const isCmd = text.startsWith("/");
      const doc = docOf(msg); // arquivo .txt (cadastro em lote): não depende da IA
      // Sem a IA, só comandos e as respostas de um cadastro em lote (sim / parar).
      if (!doc && (!text || (!isCmd && !(deps.ia && deps.ia.isReady()) && !loteActive(key.remoteJid || "")))) continue;
      // Ignora o histórico antigo que chega ao conectar.
      const ts = Number(msg.messageTimestamp || 0) * 1000;
      if (ts && ts < connectedAt - 10000) continue;
      const jid = key.remoteJid || "";
      if (jid.endsWith("@g.us") || jid.endsWith("@broadcast") || jid.endsWith("@newsletter")) continue;

      let allowed = false;
      let who = "";
      if (key.fromMe) {
        // Mandada pelo próprio número conectado: só vale na conversa "você mesmo".
        allowed = config.allowSelf && isSelfChat(current, jid);
        who = "você mesmo";
      } else {
        const n = senderNumber(key);
        who = n || jid;
        allowed = !!n && config.allowed.some((a) => n === a || n.endsWith(a) || a.endsWith(n));
      }
      if (!allowed) {
        if (!key.fromMe && isCmd) deps.log(`📱 WhatsApp: comando de ${who} ignorado (número não autorizado)`);
        continue;
      }
      deps.log(`📱 WhatsApp (${who}): ${doc ? `📎 ${doc.fileName || "arquivo"}` : text}`);
      if (config.lastJid !== jid) saveConfig({ ...config, lastJid: jid });
      const reply = (t, media) => send(current, jid, t, media);
      reply.chat = jid;
      if (doc) {
        if (!/\.(txt|csv)$/i.test(doc.fileName || "") && !/^text\//.test(doc.mimetype || "")) continue;
        if ((Number(doc.fileLength) || 0) > 2 * 1024 * 1024) { await reply("📋 Arquivo grande demais para cadastro em lote (máximo 2 MB)."); continue; }
        try {
          const data = await lib.downloadMediaMessage(msg, "buffer", {});
          await handleFile({ name: doc.fileName || "arquivo.txt", mimetype: doc.mimetype, data }, reply, jid);
        } catch (e) {
          deps.log(`WhatsApp: não consegui baixar o arquivo: ${e.message}`);
          await reply(`❌ Não consegui baixar o arquivo: ${e.message}`);
        }
        continue;
      }
      if (isCmd) await handleCommand(text, reply);
      else await handleNatural(text, reply, jid);
    }
  }

  // media: Buffer = imagem; { document, fileName, mimetype } = arquivo.
  async function send(current, jid, text, media) {
    try {
      const content = !media ? { text }
        : Buffer.isBuffer(media) ? { image: media, caption: text }
        : { ...media, caption: text };
      const r = await current.sendMessage(jid, content);
      if (r && r.key && r.key.id) sentByUs.add(r.key.id);
      if (sentByUs.size > 2000) sentByUs.clear();
      return true;
    } catch (e) {
      deps.log(`WhatsApp: não consegui responder: ${e.message}`);
      return false;
    }
  }

  // ---- Mensagens na tela ----
  // Para onde vão os avisos: a conversa do último comando, ou a conversa "você mesmo".
  function notifyJid() {
    if (config.lastJid) return config.lastJid;
    return sock && sock.user ? lib.jidNormalizedUser(sock.user.id) : null;
  }

  function describeDialog(d) {
    const lines = [];
    if (d.title) lines.push(`*${d.title}*${d.app ? ` (${d.app})` : ""}`);
    if (d.text) lines.push(d.text.replace(/ \| /g, "\n"));
    lines.push("", "*Botões:*");
    for (const b of d.buttons) lines.push(`${b.n}. ${b.name || "(sem nome)"}`);
    return lines.join("\n");
  }

  // out: para onde mandar o aviso (padrão: a conversa de avisos no WhatsApp).
  async function onDialog(d, out) {
    if (!out) {
      const current = sock;
      const jid = notifyJid();
      if (!current || status !== "connected" || !jid) return;
      out = (t, img) => send(current, jid, t, img);
    }
    // Pausa os fluxos que estão rodando: a mensagem pode atrapalhar os próximos cliques.
    const resume = deps.getRunning().filter((r) => !r.paused).map((r) => r.id);
    resume.forEach((id) => deps.pauseRun(id, true));
    const flows = deps.getFlows();
    const names = resume.map((id) => (flows.find((f) => f.id === id) || {}).name).filter(Boolean);
    pending = { dialog: d, resume };
    deps.log(`📱 Mensagem na tela: "${d.title || d.text}" — ${names.length ? "fluxo pausado, " : ""}aguardando resposta no WhatsApp`);
    const caption = `⚠ *Apareceu uma mensagem na tela*${names.length ? ` durante *${names.join(", ")}*` : ""}\n\n` +
      describeDialog(d) +
      `\n\nResponda */clicar 1* (ou o nome do botão) para eu clicar` +
      (names.length ? `, ou */ignorar* para continuar sem clicar. O fluxo está *pausado*.` : ".");
    const ok = await out(caption, d.image || undefined);
    if (ok === false && resume.length) {
      // Sem como avisar: não deixa o fluxo parado para sempre.
      resume.forEach((id) => deps.pauseRun(id, false));
      pending.resume = [];
    }
  }

  function stopWatcher() {
    if (watcher) { watcher.stop(); watcher = null; }
  }

  // Chamado pelo main sempre que um fluxo começa ou termina.
  function runningChanged(count) {
    if (count > 0 && !watcher && config.watchDialogs && status === "connected" && process.platform === "win32") {
      watcher = screen.startWatcher(process.pid, (d) => onDialog(d).catch((e) => deps.log(`WhatsApp: erro ao avisar mensagem: ${e.message}`)),
        (e) => deps.log(`Vigia de mensagens: ${e.message}`));
    }
    if (count === 0) stopWatcher();
  }

  function resumePending() {
    if (!pending) return [];
    const running = deps.getRunning();
    const ids = pending.resume.filter((id) => running.some((r) => r.id === id && r.paused));
    ids.forEach((id) => deps.pauseRun(id, false));
    const flows = deps.getFlows();
    pending = null;
    return ids.map((id) => (flows.find((f) => f.id === id) || {}).name).filter(Boolean);
  }

  async function clickCommand(arg, reply) {
    if (!pending) return reply("Não há nenhuma mensagem esperando resposta. Mande */tela* para eu procurar mensagens abertas.");
    const d = pending.dialog;
    const a = arg.trim().toLowerCase();
    const btn = /^\d+$/.test(a)
      ? d.buttons.find((b) => b.n === parseInt(a, 10))
      : d.buttons.find((b) => (b.name || "").toLowerCase() === a) || d.buttons.find((b) => (b.name || "").toLowerCase().startsWith(a));
    if (!btn) return reply(`Essa mensagem não tem o botão "${arg}".\n\n${describeDialog(d)}`);
    try {
      const r = await screen.clickButton(d, btn.n);
      deps.log(`📱 Cliquei em "${r.name}" na mensagem "${d.title || d.text}"`);
      await new Promise((ok) => setTimeout(ok, 800));
      const resumed = resumePending();
      return reply(`✅ Cliquei em *${r.name}*.` + (resumed.length ? ` ▶ Retomei *${resumed.join(", ")}*.` : ""));
    } catch (e) {
      if (/não está mais na tela/.test(e.message)) {
        const resumed = resumePending();
        return reply(`A mensagem não está mais na tela.` + (resumed.length ? ` ▶ Retomei *${resumed.join(", ")}*.` : ""));
      }
      return reply(`❌ Não consegui clicar: ${e.message}`);
    }
  }

  // ---- Comandos ----
  const HELP = [
    "*Comandos do AutoFlow*",
    "/comandos — lista os fluxos",
    "/run-comando:1 — executa o fluxo 1",
    "/status — o que está rodando",
    "/pausar — pausa (ou /pausar 1)",
    "/retomar — retoma (ou /retomar 1)",
    "/parar — finaliza (ou /parar 1)",
    "/print — manda um print da tela",
    "/tela — procura mensagens abertas na tela",
    "/clicar 1 — clica no botão 1 da mensagem",
    "/ignorar — continua o fluxo sem clicar",
    "/pdf nota joão — procura e manda um PDF",
    "/enviar 2 — manda o PDF 2 da última lista",
    "/grupos — grupos do catálogo de produtos",
    "/produto coca — procura o produto (código e preço)",
    "/codigo xis — próximo código livre do grupo",
    "/lote — cadastrar vários produtos com um arquivo .txt",
  ].join("\n");
  const helpText = () => HELP + (deps.ia && deps.ia.isReady() ? "\n\n🧠 Você também pode pedir com suas palavras, ex.: \"roda a nota do cliente João\"." : "");

  function pickRunning(arg, flows) {
    const running = deps.getRunning(); // [{ id, paused, step }]
    if (!arg) return running;
    const f = flows[parseInt(arg, 10) - 1];
    return f ? running.filter((r) => r.id === f.id) : [];
  }

  async function handleCommand(text, reply) {
    const flows = deps.getFlows();
    const click = text.match(/^\/clicar\s*[: ]?\s*(.+)$/i);
    if (click) return clickCommand(click[1], reply);
    if (/^\/clicar\s*$/i.test(text)) return reply("Diga qual botão: /clicar 1");
    const pdf = text.match(/^\/(?:pdf|arquivo)\b\s*[: ]?\s*(.*)$/i);
    if (pdf) return pdfCommand(pdf[1], reply, chatOf(reply));
    const loteCmd = text.match(/^\/lote\b\s*[: ]?\s*(\d*)\s*$/i);
    if (loteCmd) return loteRequest(loteCmd[1], reply, chatOf(reply));
    const catCmd = text.match(/^\/(grupos|produto|codigo|código)\b\s*[: ]?\s*(.*)$/i);
    if (catCmd) {
      if (!cat()) return reply("📦 Nenhum catálogo de produtos importado. Importe o relatório na aba *WhatsApp*, quadro *Catálogo de produtos*.");
      const [, c, arg] = catCmd;
      if (/^grupos$/i.test(c)) return reply(cat().answer({ tipo: "grupos" }));
      if (/^produto$/i.test(c)) return reply(arg ? cat().answer({ tipo: "buscar", termo: arg }) : "Diga o produto: /produto coca lata");
      return reply(arg ? cat().answer({ tipo: "proximo_codigo", grupo: pickGroup(arg) || arg }) : `De qual grupo? Ex.: /codigo xis\n${groupsList()}`);
    }
    const m = text.toLowerCase().match(/^\/([a-zçã-]+)\s*[: ]?\s*(\d+)?\s*$/);
    if (!m) return reply(`Não entendi "${text}".\n\n${helpText()}`);
    const [, cmd, arg] = m;
    const nameOf = (id) => (flows.find((f) => f.id === id) || {}).name || "?";
    const numOf = (id) => flows.findIndex((f) => f.id === id) + 1;

    if (["comandos", "ajuda", "help", "menu"].includes(cmd)) {
      if (!flows.length) return reply("Você ainda não tem fluxos no AutoFlow.");
      const list = flows.map((f, i) => `*${i + 1}.* ${f.name} (${f.steps.length} ${f.steps.length === 1 ? "ação" : "ações"})`).join("\n");
      const iaHint = deps.ia && deps.ia.isReady() ? '\nOu peça com suas palavras, ex.: "roda o fluxo 1".' : "";
      return reply(`*Seus fluxos*\n${list}\n\nPara executar: /run-comando:1${iaHint}`);
    }

    if (["run-comando", "run", "executar", "rodar"].includes(cmd)) {
      if (!arg) return reply("Diga qual fluxo: /run-comando:1 (veja a lista com /comandos)");
      const f = flows[parseInt(arg, 10) - 1];
      if (!f) return reply(`Não existe o fluxo ${arg}. Veja a lista com /comandos`);
      if (!f.steps.length) return reply(`O fluxo *${f.name}* não tem nenhuma ação.`);
      return runAndReport(f, reply);
    }

    if (cmd === "status") {
      const running = deps.getRunning();
      if (!running.length) return reply("Nenhum fluxo em execução agora.");
      return reply(running.map((r) => `${r.paused ? "⏸" : "▶"} *${numOf(r.id)}. ${nameOf(r.id)}* — passo ${r.step + 1}${r.paused ? " (pausado)" : ""}`).join("\n"));
    }

    if (["pausar", "retomar", "parar", "finalizar"].includes(cmd)) {
      const targets = pickRunning(arg, flows);
      if (!targets.length) return reply(arg ? `O fluxo ${arg} não está em execução.` : "Nenhum fluxo em execução agora.");
      for (const r of targets) {
        if (cmd === "pausar") deps.pauseRun(r.id, true);
        else if (cmd === "retomar") deps.pauseRun(r.id, false);
        else deps.stopRun(r.id);
      }
      const names = targets.map((r) => `*${nameOf(r.id)}*`).join(", ");
      const verb = { pausar: "⏸ Pausado", retomar: "▶ Retomado", parar: "⏹ Finalizando", finalizar: "⏹ Finalizando" }[cmd];
      return reply(`${verb}: ${names}`);
    }

    if (cmd === "print") {
      try {
        return reply(`🖥 Tela agora (${new Date().toLocaleTimeString("pt-BR")})`, await screen.screenshot());
      } catch (e) { return reply(`❌ Não consegui tirar o print: ${e.message}`); }
    }

    if (cmd === "tela") {
      let list;
      try { list = await screen.listDialogs(process.pid); } catch (e) { return reply(`❌ Não consegui olhar a tela: ${e.message}`); }
      if (!list.length) return reply("Nenhuma mensagem aberta na tela agora. (Mande /print para ver a tela inteira.)");
      for (const d of list.slice(0, 5)) {
        pending = { dialog: d, resume: pending ? pending.resume : [] };
        await reply(describeDialog(d) + `\n\nResponda */clicar 1* (ou o nome do botão).` + (list.length > 1 ? " _O /clicar vale para a última mensagem enviada._" : ""), d.image || undefined);
      }
      return;
    }

    if (cmd === "enviar") {
      if (!arg) return reply("Diga qual arquivo: /enviar 1");
      return sendPicked(parseInt(arg, 10), reply, chatOf(reply));
    }

    if (cmd === "ignorar") {
      if (!pending) return reply("Não há nenhuma mensagem esperando resposta.");
      const resumed = resumePending();
      return reply(resumed.length ? `▶ Ok, ignorei a mensagem e retomei *${resumed.join(", ")}*.` : "Ok, ignorei a mensagem.");
    }

    return reply(`Comando desconhecido: /${cmd}\n\n${helpText()}`);
  }

  // ---- Envio de PDFs ----
  // A conversa de onde veio o pedido (para a escolha "/enviar 2" valer só nela).
  const chatOf = (reply) => reply.chat || "local";

  async function sendFile(f, reply) {
    if (f.size > files.MAX_SIZE) return reply(`⚠ *${f.name}* tem ${files.fmtSize(f.size)}, grande demais para mandar (limite 100 MB).`);
    let data;
    try { data = fs.readFileSync(f.path); } catch (e) { return reply(`❌ Não consegui abrir *${f.name}*: ${e.message}`); }
    deps.log(`📱 Enviando PDF: ${f.path}`);
    return reply(`📄 ${f.name}`, { document: data, fileName: f.name, mimetype: "application/pdf" });
  }

  // Ação de fluxo "Enviar arquivo no WhatsApp".
  // to: número (DDI+DDD) ou vazio; chat: conversa que iniciou o fluxo (se veio do WhatsApp).
  async function sendFileTo({ file, to, caption, chat }) {
    const current = sock;
    if (!current || status !== "connected") throw new Error("o WhatsApp não está conectado (aba WhatsApp → Conectar)");
    const f = files.resolveFile(file);
    if (f.size > files.MAX_SIZE) throw new Error(`${f.name} tem ${files.fmtSize(f.size)}, acima do limite de 100 MB`);
    let jid;
    const d = digits(to);
    if (String(to || "").trim()) {
      if (d.length < 10) throw new Error(`número inválido "${to}" (use DDI + DDD + número, ex.: 5511999998888)`);
      // Confere no WhatsApp (resolve também o 9º dígito dos números do Brasil).
      let r = null;
      try { [r] = (await current.onWhatsApp(d)) || []; } catch {}
      if (r && r.exists === false) throw new Error(`o número ${d} não tem WhatsApp`);
      jid = r && r.jid ? r.jid : `${d}@s.whatsapp.net`;
    } else {
      jid = chat || notifyJid();
    }
    if (!jid) throw new Error("não sei para quem mandar: preencha o campo Para");
    const res = await current.sendMessage(jid, { document: fs.readFileSync(f.path), fileName: f.name, mimetype: files.mimeOf(f.name), caption: caption || "" });
    if (res && res.key && res.key.id) sentByUs.add(res.key.id);
    deps.log(`📱 Arquivo enviado no WhatsApp: ${f.name}`);
    return f.path;
  }

  async function pdfCommand(query, reply, chat) {
    const folders = config.fileFolders || [];
    if (!folders.length) return reply("Nenhuma pasta liberada para envio de arquivos. No AutoFlow, abra a aba *WhatsApp* → *Arquivos que o robô pode enviar* e adicione a pasta dos PDFs.");
    const found = files.searchPdfs(folders, query);
    const p = files.pick(found, files.wantsLatest(query));
    if (p.kind === "none") {
      return reply(found.terms.length
        ? `Não achei nenhum PDF com "${found.terms.join(" ")}" nas pastas liberadas.`
        : "Não achei nenhum PDF nas pastas liberadas.");
    }
    if (p.kind === "one") { filePick = null; return sendFile(p.file, reply); }
    filePick = { chat, list: p.list, at: Date.now() };
    const lines = p.list.map((f, i) => `*${i + 1}.* ${f.name} _(${files.fmtDate(f.mtime)}, ${files.fmtSize(f.size)})_`);
    return reply(`${found.terms.length ? "Achei estes PDFs" : "PDFs mais recentes"}:\n${lines.join("\n")}\n\nQual eu mando? Responda */enviar 1*${deps.ia && deps.ia.isReady() ? " (ou só o número)" : ""}.`);
  }

  async function sendPicked(n, reply, chat) {
    if (!filePick || filePick.chat !== chat || Date.now() - filePick.at > 10 * 60000) {
      return reply("Não há uma lista de PDFs para escolher. Peça com */pdf* e o nome, ex.: */pdf nota joão*.");
    }
    const f = filePick.list[n - 1];
    if (!f) return reply(`Escolha um número de 1 a ${filePick.list.length}.`);
    filePick = null;
    return sendFile(f, reply);
  }

  // ---- Mensagens sem "/" (IA local) ----
  const YES = /^(sim|s|ok|okay|pode|pode sim|confirmo|confirma|confirmado|bora|manda|isso|claro|yes|👍)[\s!.]*$/i;
  const NO = /^(n[aã]o|n|cancela|cancelar|cancele|deixa|esquece|para|nope|👎)[\s!.]*$/i;
  const fmtVals = (v) => Object.entries(v).map(([k, x]) => `*${k}* = ${x}`).join(", ");

  // ---- Catálogo de produtos (catalog.js) ----
  const cat = () => (deps.catalog && deps.catalog.loaded() ? deps.catalog : null);
  const fmtPrice = (n) => (n == null ? "" : " — R$ " + Number(n).toFixed(2).replace(".", ","));
  const groupsList = () => fmtOpts(cat().groupNames());
  // Grupo pelo número da lista ou pelo nome ("xis", "refri").
  function pickGroup(text) {
    const c = cat();
    const t = String(text || "").trim();
    if (/^\d{1,2}$/.test(t)) return c.groupNames()[parseInt(t, 10) - 1] || null;
    const g = c.findGroup(t);
    return g ? g.name : null;
  }
  // Preenche as variáveis automáticas (próximo código) assim que o grupo for conhecido.
  function fillAuto(f) {
    const c = cat();
    if (!c) return;
    const gVar = flowInputs(f).find((k) => askOf(f, k).fonte === "grupos");
    for (const k of [...talk.faltando]) {
      const fo = askOf(f, k).fonte;
      if (!AUTO_FONTES.has(fo)) continue;
      const g = gVar && talk.valores[gVar];
      if (!g) continue;
      const nc = fo === "codigo_livre" ? c.freeCode(g) : c.nextCode(g);
      if (!nc) continue;
      talk.valores[k] = String(nc.code);
      talk.auto = { ...(talk.auto || {}), [k]: nc.gap ? `primeiro código livre do grupo ${nc.group}` : `próximo do grupo ${nc.group}${nc.last ? `, depois do ${nc.last}` : ""}` };
      talk.faltando = talk.faltando.filter((x) => x !== k);
    }
  }
  // Perguntas sobre o catálogo. Primeiro sem a IA (casos comuns, na hora); se não reconhecer e
  // parecer uma pergunta, a IA escolhe a consulta. A resposta sempre sai dos dados do relatório.
  let catCtx = null; // última consulta da conversa, para "e o mais barato?" / "e nos dogs?"
  const ACTION = /\b(cadastr(a|ar|e|em|ando)\b|criar?\b|crie\b|adicion(a|ar|e)\b|inclui|incluir|rod[ae]r?\b|execut|pausa|continua|manda|envia|print|clica)/;
  const QUESTION = /\?\s*$|^(qual|quais|quanto|quantos|quantas|tem|temos|existe|onde|em qual|que|o que|me (fala|diz|mostra|passa|conta|lista)|mostra|lista|e o|e a|e os|e as|e no|e na|e nos|e nas)\b|\b(produtos?|grupos?|preco|codigos?|cardapio|catalogo|caro|barato)\b/;
  const OPINION = /\b(acha|achas|opiniao|sugere|sugestao|sugestoes|recomenda|indica|deveria|devia|falta|melhorar|ideia|ideias)\b/;
  const GREET = /^(oi|ola|opa|e ai|bom dia|boa tarde|boa noite|tudo bem|tudo bom|obrigad[oa]|valeu|beleza)\b/;
  async function catalogReply(text, reply, chat, useIA) {
    const c = cat();
    if (!c) return false;
    const ctx = catCtx && catCtx.chat === chat && Date.now() - catCtx.at < 10 * 60000 ? catCtx.q : null;
    let q = c.parseQuestion(text, ctx);
    const t = normTxt(text);
    // Entendi mais ou menos (sobrou uma palavra que não conheço): a IA confere, se estiver ligada.
    const guess = q && q.incerto ? q : null;
    if (guess) q = null;
    if (!q && useIA && deps.ia.catalogQuery && deps.ia.isReady() && !ACTION.test(t) && !OPINION.test(t) && !GREET.test(t) && QUESTION.test(t)) {
      if (reply.beforeIA) await reply.beforeIA();
      try {
        q = await deps.ia.catalogQuery(text, c.groupNames(), c.TIPOS, c.contextText());
        deps.log(`🧠 IA (catálogo): ${q.tipo}${q.grupo ? " grupo " + q.grupo : ""}${q.termo ? ' "' + q.termo + '"' : ""} (${(q.ms / 1000).toFixed(1)}s)`);
        if (q.tipo === "nenhuma") q = guess;
        // "e nos dogs?": mesma consulta de antes, com outro grupo.
        if (q && ctx && /^e\s/.test(t) && q.tipo === "produtos_grupo" && ctx.tipo !== "buscar") q = { ...ctx, grupo: q.grupo || ctx.grupo };
      } catch (e) {
        deps.log(`🧠 IA (catálogo): erro: ${e.message}`);
        q = null;
      }
    }
    if (!q) q = guess;
    const ans = q && c.answer(q);
    if (!ans) return false;
    catCtx = { chat, q, at: Date.now() };
    await reply(ans);
    return true;
  }

  // Conversa livre: a IA responde com os dados de verdade (fluxos e catálogo).
  async function freeChat(text, reply) {
    if (!deps.ia.chat || !deps.ia.isReady()) return false;
    try {
      const flows = deps.getFlows();
      const facts = [
        `Fluxos: ${flows.length ? flows.map((f, i) => `${i + 1}. ${f.name}`).join(", ") : "nenhum"}.`,
        cat() ? cat().factsFor(text) : "Nenhum catálogo de produtos importado (importe na aba WhatsApp, quadro Catálogo de produtos).",
      ].join("\n");
      if (reply.beforeIA) await reply.beforeIA();
      const t0 = Date.now();
      const out = await deps.ia.chat(text, facts);
      deps.log(`🧠 IA (conversa): respondeu em ${((Date.now() - t0) / 1000).toFixed(1)}s`);
      if (!out) return false;
      await reply(out);
      return true;
    } catch (e) {
      deps.log(`🧠 IA (conversa): erro: ${e.message}`);
      return false;
    }
  }

  async function runAndReport(f, reply, vars, onDone) {
    if (deps.getRunning().some((r) => r.id === f.id)) return reply(`⚠ *${f.name}* já está em execução.`);
    const hasVars = vars && Object.keys(vars).length;
    await reply(`▶ Executando *${f.name}*${hasVars ? ` com ${fmtVals(vars)}` : ""}...`);
    const t0 = Date.now();
    // _waChat: para a ação "Enviar arquivo no WhatsApp" responder na mesma conversa.
    const r = await deps.runFlow(f, { ...(vars || {}), _waChat: reply.chat && reply.chat !== "local" ? reply.chat : "" });
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    const out = r.last ? `\n\nSaída: ${String(r.last).replace(/\s+/g, " ").slice(0, 300)}` : "";
    if (r.status === "done") { if (onDone) try { onDone(); } catch {} return reply(`✅ *${f.name}* concluído em ${secs}s.${out}`); }
    if (r.status === "stopped") return reply(`⏹ *${f.name}* foi finalizado no passo ${r.step}.`);
    if (r.status === "condition") return reply(`ℹ *${f.name}* encerrado no passo ${r.step}: condição não atendida.`);
    if (r.status === "busy") return reply(`⚠ *${f.name}* já está em execução.`);
    return reply(`❌ *${f.name}* deu erro no passo ${r.step}: ${r.message}`);
  }

  // ---- Cadastro em lote: um .txt com uma linha por produto ----
  // 1) a pessoa pede ("cadastrar vários produtos" ou /lote) e recebe o modelo .txt;
  // 2) manda o arquivo preenchido; 3) confere o resumo e responde "sim";
  // 4) o robô roda o fluxo uma vez por produto, um depois do outro.
  let lote = null; // { chat, flowId, step: "fluxo"|"arquivo"|"confirmar"|"rodando", items, opcoes, at, stop, done }
  const LOTE_VERB = /\b(cadastr\w*|criar?|crie|adicion\w*|inclu\w*|importar?|subir|lancar)\b/;
  const LOTE_QTD = /\b(varios|varias|muitos|muitas|lote|em massa|de uma vez|planilha|txt|arquivo|lista)\b/;
  const PRICE_VAR = /^(preco|valor|price)$/i;
  const STOP_LOTE = /^(parar?|pare|cancela|cancelar|chega|stop)[\s!.]*$/i;
  // Fluxos que servem para lote: têm uma pergunta "Escolher um grupo do catálogo" ou código automático.
  const loteFlows = () => deps.getFlows().filter((f) => f.steps.length && flowInputs(f).some((k) => askOf(f, k).fonte === "grupos" || AUTO_FONTES.has(askOf(f, k).fonte)));
  const isAutoVar = (f, k) => !!cat() && AUTO_FONTES.has(askOf(f, k).fonte);
  const loteCols = (f) => flowInputs(f).filter((k) => !isAutoVar(f, k));
  const slug = (s) => normTxt(s).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "fluxo";

  // Produto criado com código automático: entra no catálogo, para o próximo não repetir o código.
  function addToCatalog(f, vars) {
    if (!cat()) return;
    const ks = flowInputs(f);
    const codeK = ks.find((k) => isAutoVar(f, k));
    if (!codeK) return;
    const gK = ks.find((k) => askOf(f, k).fonte === "grupos");
    const nK = ks.find((k) => NAME_VAR.test(k));
    const pK = ks.find((k) => PRICE_VAR.test(k));
    const price = pK ? parseFloat(String(vars[pK]).replace(/[^\d,.-]/g, "").replace(/\./g, "").replace(",", ".")) : null;
    cat().addLocal({ group: vars[gK], code: vars[codeK], name: nK ? vars[nK] : "", price: isNaN(price) ? null : price });
  }

  // Gera os códigos automáticos de um produto do lote (reserved: códigos já separados para os anteriores).
  function loteCodes(f, values, reserved) {
    const ks = flowInputs(f);
    const gK = ks.find((k) => askOf(f, k).fonte === "grupos");
    for (const k of ks) {
      if (!isAutoVar(f, k)) continue;
      if (!gK || !values[gK]) return `falta o grupo para gerar o ${k}`;
      const nc = askOf(f, k).fonte === "codigo_livre" ? cat().freeCode(values[gK], reserved) : cat().nextCode(values[gK], reserved);
      if (!nc) return `não consegui gerar o ${k} do grupo ${values[gK]}`;
      values[k] = String(nc.code);
      reserved.push(nc.code);
    }
    return null;
  }

  function loteLabel(f, it) {
    const ks = flowInputs(f);
    const code = ks.filter((k) => isAutoVar(f, k)).map((k) => it.values[k]);
    const rest = ks.filter((k) => !isAutoVar(f, k)).map((k) => (PRICE_VAR.test(k) ? `R$ ${it.values[k]}` : it.values[k]));
    return [...code, ...rest].filter(Boolean).join(" — ");
  }

  async function loteRequest(arg, reply, chat) {
    const all = deps.getFlows();
    if (arg) {
      const f = all[parseInt(arg, 10) - 1];
      if (!f) return reply(`Não existe o fluxo ${arg}. Veja a lista com /comandos`);
      return loteStart(f, reply, chat);
    }
    const list = loteFlows();
    if (!list.length) return reply("📋 Para cadastrar em lote, o fluxo precisa ter uma pergunta com a fonte *Escolher um grupo do catálogo* (tela *Perguntas* do fluxo).");
    if (list.length === 1) return loteStart(list[0], reply, chat);
    lote = { chat, step: "fluxo", opcoes: list.map((f) => f.id), at: Date.now() };
    return reply(`📋 Qual fluxo vai cadastrar os produtos?\n${fmtOpts(list.map((f) => f.name))}\n_Responda o número._`);
  }

  async function loteStart(f, reply, chat) {
    if (lote && lote.step === "rodando") return reply(`⏳ Já estou cadastrando um lote (${lote.done}/${lote.items.length}). Responda *parar* para parar.`);
    const cols = loteCols(f);
    if (!cols.length) return reply(`O fluxo *${f.name}* não tem nenhuma {{variável}} para preencher.`);
    lote = { chat, flowId: f.id, step: "arquivo", at: Date.now() };
    const exemplo = cols.map((k) => {
      const q = askOf(f, k);
      if (q.fonte === "grupos" && cat()) return cat().groupNames()[0] || "Grupo";
      if (q.opcoes.length) return q.opcoes[0];
      if (PRICE_VAR.test(k)) return "12,50";
      if (NAME_VAR.test(k)) return "Nome do produto";
      return `(${k})`;
    }).join(";");
    const autos = flowInputs(f).filter((k) => isAutoVar(f, k));
    const msg = `📋 *Cadastro em lote — ${f.name}*\n` +
      `Preencha o arquivo modelo e me mande de volta aqui:\n` +
      `• a *1ª linha* são as colunas (não mude);\n` +
      `• da *2ª linha* em diante, *um produto por linha*, com as colunas separadas por *;* (ponto e vírgula).\n\n` +
      `Exemplo:\n${cols.join(";")}\n${exemplo}\n\n` +
      (autos.length ? `🔢 O *${autos.join(", ")}* eu gero sozinho, pelo grupo de cada produto.\n` : "") +
      `Antes de cadastrar eu mostro um resumo para você conferir.`;
    return reply(msg, { document: Buffer.from(Lote.template(cols), "utf8"), fileName: `modelo-${slug(f.name)}.txt`, mimetype: "text/plain" });
  }

  // Arquivo recebido (WhatsApp ou chat do app). Retorna false se não for um .txt de lote.
  async function handleFile(file, reply, chat) {
    const name = String(file.name || "");
    if (!/\.(txt|csv)$/i.test(name) && !/^text\//.test(file.mimetype || "")) return false;
    if (lote && lote.step === "rodando") { await reply(`⏳ Já estou cadastrando um lote (${lote.done}/${lote.items.length}). Mande o arquivo novo quando ele terminar.`); return true; }
    if (!cat()) { await reply("📦 Para cadastrar em lote eu preciso do catálogo de produtos. Importe o relatório na aba *WhatsApp*, quadro *Catálogo de produtos*."); return true; }
    // Para qual fluxo: o que pediu o modelo; senão, o único fluxo de lote; senão, o primeiro cujas colunas batem.
    let f = lote && lote.chat === chat && lote.flowId ? deps.getFlows().find((x) => x.id === lote.flowId) : null;
    const cands = loteFlows();
    if (!f && cands.length === 1) f = cands[0];
    if (!f) f = cands.find((x) => !Lote.parse(file.data, loteCols(x)).erro) || null;
    if (!f) {
      await reply(cands.length ? `📋 Recebi *${name}*, mas não sei para qual fluxo é. Mande *cadastrar vários produtos* primeiro, que eu te passo o modelo.`
        : "📋 Para cadastrar em lote, o fluxo precisa ter uma pergunta com a fonte *Escolher um grupo do catálogo* (tela *Perguntas* do fluxo).");
      return true;
    }
    const cols = loteCols(f);
    const parsed = Lote.parse(file.data, cols);
    if (parsed.erro) {
      lote = { chat, flowId: f.id, step: "arquivo", at: Date.now() };
      await reply(`❌ Não consegui ler *${name}*: ${parsed.erro}.\n\nExemplo:\n${cols.join(";")}\n_Corrija e mande de novo._`);
      return true;
    }
    const items = [];
    const erros = [];
    const avisos = [];
    const nomes = new Map();
    const reserved = [];
    const nK = cols.find((k) => NAME_VAR.test(k));
    for (const row of parsed.rows) {
      const values = {};
      const errs = [];
      for (const k of cols) {
        let v = row.values[k] || "";
        const q = askOf(f, k);
        if (!v) { errs.push(`falta *${k}*`); continue; }
        if (q.fonte === "grupos") {
          const g = pickGroup(v);
          if (!g) { errs.push(`o grupo "${v}" não existe no catálogo`); continue; }
          v = g;
        } else if (q.opcoes.length) {
          const m = matchOpt(v, q.opcoes);
          if (!m) { errs.push(`"${v}" não está nas opções de ${k} (${q.opcoes.join(", ")})`); continue; }
          v = m;
        } else if (PRICE_VAR.test(k)) {
          const m = Lote.money(v);
          if (!m) { errs.push(`o ${k} "${v}" não é um valor`); continue; }
          v = m;
        }
        values[k] = v;
      }
      if (!errs.length) { const e = loteCodes(f, values, reserved); if (e) errs.push(e); }
      if (errs.length) { erros.push(`Linha ${row.line}: ${errs.join("; ")}`); continue; }
      if (nK) {
        const key = normTxt(values[nK]);
        const dup = cat().exists(values[nK]);
        if (dup) avisos.push(`Linha ${row.line}: *${values[nK]}* já existe no catálogo (${dup.code}, ${dup.group})`);
        if (nomes.has(key)) avisos.push(`Linha ${row.line}: *${values[nK]}* repetido (igual à linha ${nomes.get(key)})`);
        else nomes.set(key, row.line);
      }
      items.push({ line: row.line, values });
    }
    const MAX = 40;
    const lista = items.slice(0, MAX).map((it, i) => `${i + 1}. ${loteLabel(f, it)}`).join("\n") + (items.length > MAX ? `\n... e mais ${items.length - MAX}` : "");
    let msg = `📋 *${name}* — ${parsed.rows.length} ${parsed.rows.length === 1 ? "linha" : "linhas"} para *${f.name}*\n`;
    if (items.length) msg += `\n✅ *${items.length}* ${items.length === 1 ? "produto pronto" : "produtos prontos"}:\n${lista}\n`;
    if (erros.length) msg += `\n❌ *${erros.length}* com problema (não vou cadastrar):\n${erros.slice(0, 20).join("\n")}${erros.length > 20 ? "\n..." : ""}\n`;
    if (avisos.length) msg += `\n⚠ Atenção:\n${avisos.slice(0, 10).join("\n")}${avisos.length > 10 ? "\n..." : ""}\n`;
    if (!items.length) {
      lote = { chat, flowId: f.id, step: "arquivo", at: Date.now() };
      await reply(msg + "\nNenhum produto para cadastrar. Corrija o arquivo e mande de novo.");
      return true;
    }
    lote = { chat, flowId: f.id, step: "confirmar", items, at: Date.now() };
    await reply(msg + `\nResponda *sim* para cadastrar ${items.length === 1 ? "o produto" : `os ${items.length}, um depois do outro,`} ou *não* para cancelar.`);
    return true;
  }

  async function loteRun(f, reply) {
    const items = lote.items;
    const n = items.length;
    lote.step = "rodando";
    lote.done = 0;
    lote.stop = false;
    await reply(`▶ Cadastrando ${n} ${n === 1 ? "produto" : "produtos"} com *${f.name}*. Responda *parar* para parar depois do produto atual.`);
    const t0 = Date.now();
    let fail = null;
    let i = 0;
    for (; i < n; i++) {
      if (lote.stop) break;
      const it = items[i];
      // O código é recalculado na hora (o catálogo já tem os anteriores do lote).
      const err = loteCodes(f, it.values, []);
      if (err) { fail = { it, msg: err }; break; }
      if (deps.getRunning().some((r) => r.id === f.id)) { fail = { it, msg: "o fluxo já está em execução" }; break; }
      const r = await deps.runFlow(f, { ...it.values, _waChat: reply.chat && reply.chat !== "local" ? reply.chat : "" });
      if (r.status !== "done") {
        fail = { it, msg: r.status === "stopped" ? `fluxo finalizado no passo ${r.step}` : r.status === "condition" ? `condição não atendida no passo ${r.step}` : r.status === "busy" ? "o fluxo já está em execução" : `erro no passo ${r.step}: ${r.message}` };
        break;
      }
      try { addToCatalog(f, it.values); } catch {}
      lote.done++;
      await reply(`✅ ${i + 1}/${n} ${loteLabel(f, it)}`);
    }
    const secs = Math.round((Date.now() - t0) / 1000);
    const resto = items.slice(i); // inclui o que deu erro (pode ter ficado pela metade)
    let msg = `🏁 *Lote*: ${lote.done} de ${n} ${n === 1 ? "cadastrado" : "cadastrados"} em ${secs >= 60 ? `${Math.floor(secs / 60)}min ${secs % 60}s` : `${secs}s`}.`;
    if (fail) msg += `\n❌ Parou na linha ${fail.it.line} (*${loteLabel(f, fail.it)}*): ${fail.msg}.\nConfira no sistema se esse produto ficou pela metade.`;
    else if (resto.length) msg += `\n⏹ Parei a seu pedido.`;
    lote = null;
    if (resto.length) {
      const cols = loteCols(f);
      const txt = Lote.template(cols) + resto.map((it) => cols.map((k) => it.values[k]).join(";")).join("\r\n") + "\r\n";
      return reply(msg + `\nOs ${resto.length} que faltaram estão neste arquivo: é só mandar de volta para continuar.`, { document: Buffer.from(txt, "utf8"), fileName: `faltaram-${slug(f.name)}.txt`, mimetype: "text/plain" });
    }
    return reply(msg);
  }

  const loteActive = (chat) => !!lote && lote.chat === chat;
  // Respostas durante o lote (escolher fluxo, confirmar, parar). Retorna true se tratou.
  async function loteNatural(text, reply, chat) {
    if (!lote || lote.chat !== chat) return false;
    if (lote.step === "rodando") {
      if (STOP_LOTE.test(text.trim())) { lote.stop = true; await reply("⏹ Ok, vou parar depois do produto atual."); return true; }
      await reply(`⏳ Estou cadastrando o lote (${lote.done}/${lote.items.length}). Responda *parar* para parar depois do produto atual.`);
      return true;
    }
    const limite = lote.step === "arquivo" ? 30 * 60000 : 15 * 60000;
    if (Date.now() - lote.at > limite) { lote = null; return false; }
    if (NO.test(text)) { lote = null; await reply("Ok, cancelei o cadastro em lote."); return true; }
    if (lote.step === "fluxo" && /^\d{1,2}$/.test(text.trim())) {
      const f = deps.getFlows().find((x) => x.id === lote.opcoes[parseInt(text, 10) - 1]);
      if (!f) { await reply("Responda o número de um fluxo da lista."); return true; }
      await loteStart(f, reply, chat);
      return true;
    }
    if (lote.step === "confirmar" && YES.test(text)) {
      const f = deps.getFlows().find((x) => x.id === lote.flowId);
      if (!f) { lote = null; await reply("O fluxo do lote não existe mais."); return true; }
      await loteRun(f, reply);
      return true;
    }
    // Colou as linhas na mensagem em vez de mandar o arquivo.
    if (lote.step === "arquivo" && /\n/.test(text) && /[;\t|]/.test(text.split("\n")[0])) return handleFile({ name: "lista colada", mimetype: "text/plain", data: text }, reply, chat);
    return false;
  }

  // Pergunta o próximo valor que falta, pede confirmação ou já executa.
  async function advanceTalk(reply) {
    const f = deps.getFlows().find((x) => x.id === talk.flowId);
    if (!f) { talk = null; return reply("Esse fluxo não existe mais."); }
    talk.at = Date.now();
    // Sem certeza do fluxo: confirma antes de começar a fazer perguntas.
    if (talk.unsure) {
      talk.step = "certeza";
      const vals = Object.keys(talk.valores).length ? ` com ${fmtVals(talk.valores)}` : "";
      return reply(`🤔 Não tenho certeza se entendi. Você quer rodar *${f.name}*${vals}? Responda *sim* ou *não*.`);
    }
    fillAuto(f);
    if (talk.faltando.length) {
      talk.step = "valor";
      const name = talk.faltando[0];
      const q = askOf(f, name);
      // Código que acabou de ser gerado (ex.: logo depois do grupo): avisa antes da próxima pergunta.
      const novos = Object.keys(talk.auto || {}).filter((k) => !(talk.autoAvisado || []).includes(k));
      talk.autoAvisado = [...(talk.autoAvisado || []), ...novos];
      const head = (talk.asked ? "" : `📝 *${f.name}*\n`) + novos.map((k) => `🔢 *${k}*: ${talk.valores[k]} _(${talk.auto[k]})_\n`).join("");
      talk.asked = (talk.asked || 0) + 1;
      let msg = head + (q.texto || `Preciso de *${name}*. Qual é?`);
      // Código automático que não deu para calcular: diz o motivo em vez de só pedir o número.
      if (AUTO_FONTES.has(q.fonte)) {
        msg = head + `Qual é o *${name}*?\n_(era para vir automático do catálogo, mas ${!cat()
          ? "nenhum catálogo de produtos foi importado neste computador: importe na aba WhatsApp, quadro Catálogo de produtos"
          : "o fluxo não tem uma pergunta com a fonte \"Escolher um grupo do catálogo\""})_`;
      }
      if (q.fonte === "grupos" && cat()) msg += `\n${groupsList()}\n_Responda o número ou o nome._`;
      else if (q.opcoes.length) msg += `\n${fmtOpts(q.opcoes)}\n_Responda o número ou o nome._`;
      return reply(msg + "\n_(ou responda *cancelar*)_");
    }
    if (talk.confirm) {
      talk.step = "confirmar";
      const order = flowInputs(f);
      const keys = Object.keys(talk.valores).sort((a, b) => order.indexOf(a) - order.indexOf(b));
      if (talk.resumo && keys.length) {
        const lines = keys.map((k) => `• *${k}*: ${talk.valores[k]}${talk.auto && talk.auto[k] ? ` _(${talk.auto[k]})_` : ""}`).join("\n");
        // Já existe um produto com esse nome no catálogo?
        let warn = "";
        const nk = keys.find((k) => NAME_VAR.test(k));
        const dup = nk && cat() ? cat().exists(talk.valores[nk]) : null;
        if (dup) warn = `\n\n⚠ Já existe *${dup.name}* no catálogo (código ${dup.code}, grupo ${dup.group}).`;
        return reply(`Confere os dados de *${f.name}*:\n${lines}${warn}\n\nEstá certo? Responda *sim* para rodar ou *não* para cancelar.`);
      }
      const vals = keys.length ? ` com ${fmtVals(talk.valores)}` : "";
      return reply(`Vou rodar *${f.name}*${vals}. Confirma? Responda *sim* ou *não*.`);
    }
    const vars = talk.valores;
    const auto = talk.auto;
    talk = null;
    // Produto criado com código automático: entra no catálogo, para o próximo não repetir o código.
    const onDone = auto && cat() ? () => addToCatalog(f, vars) : null;
    return runAndReport(f, reply, vars, onDone);
  }

  async function handleNatural(text, reply, chat) {
    // Continuação de uma conversa (valor pedido ou confirmação), por até 5 minutos.
    if (talk && (talk.chat !== chat || Date.now() - talk.at > 5 * 60000)) talk = null;
    // Cadastro em lote em andamento (confirmar, parar, escolher o fluxo).
    if (!talk && (await loteNatural(text, reply, chat))) return;
    // "cadastrar vários produtos", "cadastrar produtos por txt": manda o modelo do arquivo.
    if (!talk && LOTE_VERB.test(normTxt(text)) && LOTE_QTD.test(normTxt(text))) return loteRequest("", reply, chat);
    // Resposta com só o número, depois de uma lista de PDFs.
    if (!talk && filePick && filePick.chat === chat && /^\d{1,2}$/.test(text.trim())) return sendPicked(parseInt(text, 10), reply, chat);
    if (talk) {
      if (NO.test(text)) { talk = null; return reply("Ok, cancelei. Não vou rodar nada."); }
      if (talk.step === "valor") {
        const f = deps.getFlows().find((x) => x.id === talk.flowId);
        const name = talk.faltando[0];
        // Uma pergunta no meio ("qual o último código dos xis?"): responde e continua esperando o valor.
        const qAsk = f ? askOf(f, name) : { texto: "" };
        const isQ = /\?\s*$/.test(text) || (cat() && cat().parseQuestion(text) && !/^\d/.test(text.trim()));
        if (isQ && qAsk.fonte !== "grupos") {
          const held = talk;
          talk = null;
          const answered = (await catalogReply(text, reply, chat, true)) || (await freeChat(text, reply));
          if (answered) {
            talk = held;
            talk.at = Date.now();
            return reply(`↩ Continuando *${f.name}*: ${qAsk.texto || `qual é *${name}*?`}\n_(ou responda *cancelar*)_`);
          }
          talk = held;
        }
        let v = text.trim();
        const q = f ? askOf(f, name) : { opcoes: [] };
        if (q.fonte === "grupos" && cat()) {
          const g = pickGroup(v);
          if (!g) { talk.at = Date.now(); return reply(`Não achei o grupo "${v}" no catálogo. Escolha um:\n${groupsList()}\n_(ou responda *cancelar*)_`); }
          v = g;
        } else if (q.opcoes.length) {
          const m = matchOpt(v, q.opcoes);
          if (!m) { talk.at = Date.now(); return reply(`Não achei "${v}" nas opções. Escolha uma:\n${fmtOpts(q.opcoes)}\n_(ou responda *cancelar*)_`); }
          v = m;
        }
        talk.faltando.shift();
        talk.valores[name] = v;
        return advanceTalk(reply);
      }
      if (talk.step === "certeza" && YES.test(text)) {
        talk.unsure = false;
        return advanceTalk(reply);
      }
      if (talk.step === "confirmar" && YES.test(text)) {
        talk.confirm = false;
        return advanceTalk(reply);
      }
      talk = null; // mandou outra coisa: trata como um pedido novo
    }

    // Perguntas sobre o catálogo ("produto mais caro", "códigos livres nos dogs", "quanto custa a coca").
    if (await catalogReply(text, reply, chat, true)) return;

    // Pedido de opinião/sugestão ("o que você recomenda?"): direto para a conversa livre.
    if (OPINION.test(normTxt(text)) && !ACTION.test(normTxt(text)) && (await freeChat(text, reply))) return;

    const flows = deps.getFlows();
    let r;
    if (reply.beforeIA) await reply.beforeIA(); // ex.: chat local avisa que a IA está carregando
    try {
      r = await deps.ia.interpret(text, flows, pending ? pending.dialog : null);
    } catch (e) {
      deps.log(`🧠 IA: erro ao entender a mensagem: ${e.message}`);
      return reply(`❌ A IA não conseguiu responder agora (${e.message}). Use os comandos com /, por exemplo */comandos*.`);
    }
    deps.log(`🧠 IA entendeu: ${r.acao}${r.fluxo ? " fluxo " + r.fluxo : ""}${Object.keys(r.valores).length ? " " + JSON.stringify(r.valores) : ""}${r.botao ? ' botão "' + r.botao + '"' : ""} (${r.certeza}, ${(r.ms / 1000).toFixed(1)}s)`);

    const arg = r.fluxo ? ` ${r.fluxo}` : "";
    switch (r.acao) {
      case "rodar": {
        const f = flows[r.fluxo - 1];
        if (!f.steps.length) return reply(`O fluxo *${f.name}* não tem nenhuma ação.`);
        const iaCfg = deps.ia.getState().config;
        // Valor que a IA tirou da frase mas não bate com as opções: pergunta de novo.
        const valores = {};
        for (const [k, v] of Object.entries(r.valores || {})) {
          const q = askOf(f, k);
          if (AUTO_FONTES.has(q.fonte)) continue; // o código vem do catálogo, nunca da frase
          const m = q.fonte === "grupos" && cat() ? pickGroup(v) : q.opcoes.length ? matchOpt(v, q.opcoes) : v;
          if (m) valores[k] = m;
        }
        // O código automático depende do grupo: fica para depois das outras perguntas.
        const isAuto = (k) => !!cat() && AUTO_FONTES.has(askOf(f, k).fonte);
        const faltando = flowInputs(f).filter((k) => !(k in valores)).sort((a, b) => isAuto(a) - isAuto(b));
        // Código automático: sempre mostra o resumo antes de rodar, para conferir.
        const hasAuto = !!cat() && faltando.some(isAuto);
        talk = { chat, flowId: f.id, valores, faltando, confirm: iaCfg.confirm || !!f.iaResumo || hasAuto, resumo: !!f.iaResumo || hasAuto, unsure: r.certeza !== "alta", step: null, at: Date.now() };
        return advanceTalk(reply);
      }
      case "listar": return handleCommand("/comandos", reply);
      case "status": return handleCommand("/status", reply);
      case "pausar": case "retomar": case "parar": return handleCommand(`/${r.acao}${arg}`, reply);
      case "print": return handleCommand("/print", reply);
      case "tela": return handleCommand("/tela", reply);
      case "ignorar": return handleCommand("/ignorar", reply);
      case "enviar_pdf": return pdfCommand(r.arquivo || text, reply, chat);
      case "clicar":
        if (!r.botao) return reply(`Em qual botão? ${describeDialog(pending.dialog)}`);
        return clickCommand(r.botao, reply);
      case "conversa":
      default: {
        // Cumprimento: a resposta curta da IA já basta (mais rápido).
        if (r.acao === "conversa" && r.resposta && GREET.test(normTxt(text))) return reply(r.resposta);
        // Em vez de "não entendi", a IA conversa com os dados de verdade (fluxos e catálogo).
        if (await freeChat(text, reply)) return;
        if (r.acao === "conversa" && r.resposta) return reply(r.resposta);
        return reply('🤔 Não entendi o que você quer. Mande */comandos* para ver seus fluxos, ou diga por exemplo "roda o fluxo 1".');
      }
    }
  }

  // Reconecta sozinho ao abrir o app, se já estava conectado antes.
  function autoStart() {
    if (config.enabled && fs.existsSync(path.join(AUTH, "creds.json"))) connect();
  }

  return { getState, connect, disconnect, saveConfig, autoStart, handleCommand, handleNatural, handleFile, loteActive, runningChanged, sendFileTo, _onDialog: onDialog,
    // Só para testes: usa uma conexão simulada.
    _useSocket(fake, fakeLib) { sock = fake; lib = fakeLib; status = "connected"; } };
}

module.exports = { createWhatsApp };
