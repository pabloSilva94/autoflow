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
      if (!text || (!isCmd && !(deps.ia && deps.ia.isReady()))) continue;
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
      deps.log(`📱 WhatsApp (${who}): ${text}`);
      if (config.lastJid !== jid) saveConfig({ ...config, lastJid: jid });
      const reply = (t, media) => send(current, jid, t, media);
      reply.chat = jid;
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
    const onDone = auto && cat() ? () => {
      const ks = flowInputs(f);
      const codeK = Object.keys(auto)[0];
      const gK = ks.find((k) => askOf(f, k).fonte === "grupos");
      const nK = ks.find((k) => NAME_VAR.test(k));
      const pK = ks.find((k) => /^(preco|valor|price)$/i.test(k));
      const price = pK ? parseFloat(String(vars[pK]).replace(/[^\d,.-]/g, "").replace(/\./g, "").replace(",", ".")) : null;
      cat().addLocal({ group: vars[gK], code: vars[codeK], name: nK ? vars[nK] : "", price: isNaN(price) ? null : price });
    } : null;
    return runAndReport(f, reply, vars, onDone);
  }

  async function handleNatural(text, reply, chat) {
    // Continuação de uma conversa (valor pedido ou confirmação), por até 5 minutos.
    if (talk && (talk.chat !== chat || Date.now() - talk.at > 5 * 60000)) talk = null;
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

  return { getState, connect, disconnect, saveConfig, autoStart, handleCommand, handleNatural, runningChanged, sendFileTo, _onDialog: onDialog,
    // Só para testes: usa uma conexão simulada.
    _useSocket(fake, fakeLib) { sock = fake; lib = fakeLib; status = "connected"; } };
}

module.exports = { createWhatsApp };
