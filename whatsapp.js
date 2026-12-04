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

  let config = { enabled: false, allowSelf: true, allowed: [], watchDialogs: true, lastJid: null };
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
      const reply = (t, image) => send(current, jid, t, image);
      if (isCmd) await handleCommand(text, reply);
      else await handleNatural(text, reply, jid);
    }
  }

  async function send(current, jid, text, image) {
    try {
      const r = await current.sendMessage(jid, image ? { image, caption: text } : { text });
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
    const m = text.toLowerCase().match(/^\/([a-zçã-]+)\s*[: ]?\s*(\d+)?\s*$/);
    if (!m) return reply(`Não entendi "${text}".\n\n${helpText()}`);
    const [, cmd, arg] = m;
    const nameOf = (id) => (flows.find((f) => f.id === id) || {}).name || "?";
    const numOf = (id) => flows.findIndex((f) => f.id === id) + 1;

    if (["comandos", "ajuda", "help", "menu"].includes(cmd)) {
      if (!flows.length) return reply("Você ainda não tem fluxos no AutoFlow.");
      const list = flows.map((f, i) => `*${i + 1}.* ${f.name} (${f.steps.length} ação${f.steps.length === 1 ? "" : "ões"})`).join("\n");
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

    if (cmd === "ignorar") {
      if (!pending) return reply("Não há nenhuma mensagem esperando resposta.");
      const resumed = resumePending();
      return reply(resumed.length ? `▶ Ok, ignorei a mensagem e retomei *${resumed.join(", ")}*.` : "Ok, ignorei a mensagem.");
    }

    return reply(`Comando desconhecido: /${cmd}\n\n${helpText()}`);
  }

  // ---- Mensagens sem "/" (IA local) ----
  const YES = /^(sim|s|ok|okay|pode|pode sim|confirmo|confirma|confirmado|bora|manda|isso|claro|yes|👍)[\s!.]*$/i;
  const NO = /^(n[aã]o|n|cancela|cancelar|cancele|deixa|esquece|para|nope|👎)[\s!.]*$/i;
  const fmtVals = (v) => Object.entries(v).map(([k, x]) => `*${k}* = ${x}`).join(", ");

  async function runAndReport(f, reply, vars) {
    if (deps.getRunning().some((r) => r.id === f.id)) return reply(`⚠ *${f.name}* já está em execução.`);
    const hasVars = vars && Object.keys(vars).length;
    await reply(`▶ Executando *${f.name}*${hasVars ? ` com ${fmtVals(vars)}` : ""}...`);
    const t0 = Date.now();
    const r = await deps.runFlow(f, vars || {});
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    const out = r.last ? `\n\nSaída: ${String(r.last).replace(/\s+/g, " ").slice(0, 300)}` : "";
    if (r.status === "done") return reply(`✅ *${f.name}* concluído em ${secs}s.${out}`);
    if (r.status === "stopped") return reply(`⏹ *${f.name}* foi finalizado no passo ${r.step}.`);
    if (r.status === "condition") return reply(`ℹ *${f.name}* encerrado no passo ${r.step}: condição não atendida.`);
    if (r.status === "busy") return reply(`⚠ *${f.name}* já está em execução.`);
    return reply(`❌ *${f.name}* deu erro no passo ${r.step}: ${r.message}`);
  }

  // Pergunta o próximo valor que falta, pede confirmação ou já executa.
  async function advanceTalk(reply) {
    const f = deps.getFlows().find((x) => x.id === talk.flowId);
    if (!f) { talk = null; return reply("Esse fluxo não existe mais."); }
    if (talk.faltando.length) {
      talk.step = "valor";
      talk.at = Date.now();
      return reply(`Para rodar *${f.name}* preciso de *${talk.faltando[0]}*. Qual é?\n_(ou responda *cancelar*)_`);
    }
    if (talk.confirm) {
      talk.step = "confirmar";
      talk.at = Date.now();
      const vals = Object.keys(talk.valores).length ? ` com ${fmtVals(talk.valores)}` : "";
      if (talk.unsure) return reply(`🤔 Não tenho certeza se entendi. Você quer rodar *${f.name}*${vals}? Responda *sim* ou *não*.`);
      return reply(`Vou rodar *${f.name}*${vals}. Confirma? Responda *sim* ou *não*.`);
    }
    const vars = talk.valores;
    talk = null;
    return runAndReport(f, reply, vars);
  }

  async function handleNatural(text, reply, chat) {
    // Continuação de uma conversa (valor pedido ou confirmação), por até 5 minutos.
    if (talk && (talk.chat !== chat || Date.now() - talk.at > 5 * 60000)) talk = null;
    if (talk) {
      if (NO.test(text)) { talk = null; return reply("Ok, cancelei. Não vou rodar nada."); }
      if (talk.step === "valor") {
        talk.valores[talk.faltando.shift()] = text;
        return advanceTalk(reply);
      }
      if (talk.step === "confirmar" && YES.test(text)) {
        talk.confirm = false;
        return advanceTalk(reply);
      }
      talk = null; // mandou outra coisa: trata como um pedido novo
    }

    const flows = deps.getFlows();
    let r;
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
        talk = { chat, flowId: f.id, valores: r.valores, faltando: r.faltando, confirm: iaCfg.confirm || r.certeza !== "alta", unsure: r.certeza !== "alta", step: null, at: Date.now() };
        return advanceTalk(reply);
      }
      case "listar": return handleCommand("/comandos", reply);
      case "status": return handleCommand("/status", reply);
      case "pausar": case "retomar": case "parar": return handleCommand(`/${r.acao}${arg}`, reply);
      case "print": return handleCommand("/print", reply);
      case "tela": return handleCommand("/tela", reply);
      case "ignorar": return handleCommand("/ignorar", reply);
      case "clicar":
        if (!r.botao) return reply(`Em qual botão? ${describeDialog(pending.dialog)}`);
        return clickCommand(r.botao, reply);
      case "conversa": return reply(r.resposta);
      default:
        return reply('🤔 Não entendi o que você quer. Mande */comandos* para ver seus fluxos, ou diga por exemplo "roda o fluxo 1".');
    }
  }

  // Reconecta sozinho ao abrir o app, se já estava conectado antes.
  function autoStart() {
    if (config.enabled && fs.existsSync(path.join(AUTH, "creds.json"))) connect();
  }

  return { getState, connect, disconnect, saveConfig, autoStart, handleCommand, handleNatural, runningChanged, _onDialog: onDialog };
}

module.exports = { createWhatsApp };
