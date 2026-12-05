// ---- Assistente com IA local (roda dentro do próprio AutoFlow) ----
// Usa o node-llama-cpp para rodar um modelo pequeno no próprio PC, sem internet
// (só o download do modelo, uma vez). A IA NÃO executa nada sozinha: ela só lê a
// mensagem e diz qual dos fluxos já criados o usuário quer, com quais valores.

const path = require("path");
const fs = require("fs");

const MODELS = [
  {
    id: "leve",
    name: "Leve (recomendado)",
    desc: "Rápido, roda em quase qualquer PC. Usa ~2 GB de memória.",
    file: "qwen2.5-1.5b-instruct-q4_k_m.gguf",
    url: "https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf",
    size: 1117320736,
  },
  {
    id: "esperto",
    name: "Mais esperto",
    desc: "Entende melhor pedidos complicados, mas é mais lento. Usa ~3,5 GB de memória.",
    file: "qwen2.5-3b-instruct-q4_k_m.gguf",
    url: "https://huggingface.co/Qwen/Qwen2.5-3B-Instruct-GGUF/resolve/main/qwen2.5-3b-instruct-q4_k_m.gguf",
    size: 2104932768,
  },
];

const ACOES = ["rodar", "listar", "status", "pausar", "retomar", "parar", "print", "tela", "clicar", "ignorar", "enviar_pdf", "conversa", "nao_entendi"];

const STEP_NAMES = {
  http: "requisição HTTP", command: "comando", delay: "esperar", write_file: "escrever arquivo",
  open: "abrir", message: "mostrar mensagem", email: "enviar e-mail", set_var: "variável",
  if_contains: "condição", web_upload: "enviar arquivo na página", http_upload: "upload HTTP",
  mouse_click: "clicar", type_text: "digitar", press_keys: "teclas", mouse_pos: "posição do mouse",
  mouse_scroll: "rolar", whatsapp_file: "enviar arquivo no WhatsApp", click_element: "clicar em", window: "janela do programa",
};
// Só estes campos entram na descrição para a IA (nunca senhas).
const KEY_PARAM = { open: "target", type_text: "text", message: "text", http: "url", command: "command", write_file: "path", email: "to", set_var: "name", press_keys: "keys", click_element: "nome", window: "programa" };

// Valores que o fluxo espera receber: {{nome}} usados nas ações sem um "Variável" antes.
function flowInputs(flow) {
  const defined = new Set(["last", "now"]);
  const inputs = [];
  for (const st of flow.steps || []) {
    for (const [k, v] of Object.entries(st.params || {})) {
      if (k === "password" || typeof v !== "string") continue;
      for (const m of v.matchAll(/\{\{(\w+)\}\}/g)) {
        if (!defined.has(m[1]) && !inputs.includes(m[1])) inputs.push(m[1]);
      }
    }
    if (st.type === "set_var" && st.params && st.params.name) defined.add(st.params.name);
  }
  return sortByOrder(inputs, flow.ordemPerguntas);
}

// Ordem das perguntas escolhida na tela "Perguntas" (f.ordemPerguntas); as que não estão lá vêm depois, na ordem do fluxo.
function sortByOrder(inputs, order) {
  if (!Array.isArray(order) || !order.length) return inputs;
  const pos = (k) => (order.includes(k) ? order.indexOf(k) : order.length + inputs.indexOf(k));
  return [...inputs].sort((a, b) => pos(a) - pos(b));
}

function describeFlow(flow, n) {
  const steps = (flow.steps || []).slice(0, 8).map((st) => {
    const name = st.title || STEP_NAMES[st.type] || st.type;
    const key = KEY_PARAM[st.type];
    const val = key && st.params && st.params[key] ? String(st.params[key]).replace(/\s+/g, " ").slice(0, 40) : "";
    return val ? `${name} "${val}"` : name;
  });
  const more = (flow.steps || []).length > 8 ? ", ..." : "";
  const inputs = flowInputs(flow);
  return `${n}. ${flow.name} — ações: ${steps.join(", ") || "nenhuma"}${more}` +
    (inputs.length ? ` — precisa dos valores: ${inputs.join(", ")}` : "");
}

const SYSTEM = (flowsText, extra) => `Você é o assistente do AutoFlow, um robô que executa fluxos de automação no computador.
O usuário manda mensagens pelo WhatsApp. Descubra o que ele quer e responda SOMENTE com o JSON pedido.

Fluxos que existem (número. nome — ações):
${flowsText || "(nenhum fluxo criado)"}

Ações possíveis no campo "acao":
- "rodar": executar um fluxo. Em "fluxo", escreva o NOME EXATO do fluxo da lista que combina com o pedido.
- "listar": o usuário quer saber quais fluxos/comandos existem ou o que o robô sabe fazer.
- "status": quer saber o que está rodando agora.
- "pausar", "retomar", "parar": controlar um fluxo em execução ("fluxo" = nome do fluxo, ou "nenhum" para todos). Ex.: "para tudo", "pare", "cancela" = "parar"; "pausa" = "pausar"; "continua" = "retomar".
- "print": quer ver a tela do computador.
- "tela": quer saber se tem alguma mensagem/janela aberta na tela.
- "clicar": clicar em um botão da mensagem que está na tela. Coloque o nome do botão em "botao".
- "ignorar": ignorar a mensagem que está na tela e continuar.
- "enviar_pdf": o usuário quer receber um arquivo PDF/documento já salvo no computador. Em "arquivo", escreva as palavras que identificam o arquivo (ex.: "nota João"), ou "" se ele não disse qual.
- "conversa": cumprimento ou pergunta geral. Escreva uma resposta curta em "resposta".
- "nao_entendi": o pedido não combina com nenhum fluxo da lista nem com as ações acima. Nunca escolha um fluxo que não tem a ver com o pedido.
${extra || ""}
Use "fluxo": "nenhum" quando não for sobre um fluxo específico.
Exemplos (com outros fluxos):
"roda o 2" → {"acao":"rodar","fluxo":"<nome do fluxo 2>","arquivo":"","botao":"","resposta":""}
"o que você sabe fazer?" → {"acao":"listar","fluxo":"nenhum","arquivo":"","botao":"","resposta":""}
"oi, tudo bem?" → {"acao":"conversa","fluxo":"nenhum","arquivo":"","botao":"","resposta":"Oi! Tudo certo por aqui. Quer que eu rode algum fluxo?"}
"me manda o pdf do contrato da Ana" → {"acao":"enviar_pdf","fluxo":"nenhum","arquivo":"contrato Ana","botao":"","resposta":""}
"compra um carro pra mim" → {"acao":"nao_entendi","fluxo":"nenhum","arquivo":"","botao":"","resposta":""}
"para tudo" → {"acao":"parar","fluxo":"nenhum","arquivo":"","botao":"","resposta":""}`;

const schemaFor = (flows) => ({
  type: "object",
  properties: {
    acao: { enum: ACOES },
    fluxo: { enum: [...new Set([...flows.map((f) => f.name), "nenhum"])] },
    arquivo: { type: "string", maxLength: 80 },
    botao: { type: "string", maxLength: 60 },
    resposta: { type: "string", maxLength: 200 },
  },
});

// 2ª etapa: tirar da mensagem os valores que o fluxo precisa.
const VALUES_SYSTEM = `Você extrai dados de mensagens. Para cada campo pedido, copie da mensagem do usuário o valor correspondente.
Se a mensagem não disser o valor de um campo, use "". Nunca invente valores. Responda SOMENTE com o JSON.
Exemplo: campos cidade, data. Mensagem: "agenda a visita em Campinas" → {"cidade":"Campinas","data":""}`;

// Perguntas sobre o catálogo de produtos: a IA só escolhe a consulta; a conta é feita pelo
// programa com os dados do relatório (assim os números são sempre os de verdade).
const CATALOG_SYSTEM = (groups, info) => `Você é o assistente de cardápio de um restaurante. Classifique a pergunta do usuário sobre o catálogo de produtos e responda SOMENTE com o JSON.
${info}
Grupos: ${groups.join(", ")}.

Campo "tipo":
- "grupos": quais grupos existem.
- "produtos_grupo": listar os produtos de um grupo.
- "mais_caro" / "mais_barato": produto(s) mais caro(s) ou mais barato(s) (de um grupo ou de tudo).
- "codigos_livres": códigos que não estão sendo usados / vagos / disponíveis num grupo.
- "proximo_codigo": próximo código ou último código de um grupo.
- "contar": quantos produtos existem (num grupo ou no total).
- "media": preço médio.
- "faixa_preco": produtos dentro de uma faixa de preço (use preco_min/preco_max).
- "buscar": preço, código ou grupo de um produto específico, ou se um produto existe. Em "termo", escreva o nome do produto como o usuário escreveu.
- "resumo": visão geral do catálogo.
- "nenhuma": a mensagem não é uma pergunta sobre os produtos (ex.: pedido para cadastrar, rodar um fluxo, cumprimento).
Campo "grupo": o grupo citado (o nome exato da lista), ou "nenhum".
Campo "quantidade": quantos produtos mostrar (1 se pediu "o mais caro", 5 se pediu "os mais caros" sem número).
Exemplos:
"qual a bebida mais cara?" → {"tipo":"mais_caro","grupo":"Refrigerantes","termo":"","quantidade":1,"preco_min":0,"preco_max":0}
"tem pastel de carne?" → {"tipo":"buscar","grupo":"nenhum","termo":"pastel de carne","quantidade":1,"preco_min":0,"preco_max":0}
"o que dá pra comprar com 10 reais" → {"tipo":"faixa_preco","grupo":"nenhum","termo":"","quantidade":5,"preco_min":0,"preco_max":10}
"quero cadastrar um produto" → {"tipo":"nenhuma","grupo":"nenhum","termo":"","quantidade":1,"preco_min":0,"preco_max":0}`;

const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
// Confere se o pedido tem a ver com o fluxo (nome, número ou ações): senão, sempre pede confirmação.
function looksRelated(text, flow, n) {
  const t = norm(text);
  if (new RegExp(`(^|\\D)${n}(\\D|$)`).test(t)) return true;
  const words = norm(flow.name + " " + describeFlow(flow, n)).match(/[a-z0-9]{4,}/g) || [];
  return words.some((w) => t.includes(w.slice(0, Math.max(4, w.length - 2))));
}
// Só pelo nome do fluxo, sem verbos genéricos ("enviar", "abrir"...).
const GENERIC = new Set(["enviar", "envia", "mandar", "abrir", "rodar", "executar", "fazer", "emitir", "fluxo", "pasta", "arquivo", "mail", "email"]);
// Compara palavra a palavra: "cadastra"/"cadastrando" ~ "cadastrar", mas "criança" não é "criar".
function wordLike(tw, w) {
  const stem = w.slice(0, Math.max(4, w.length - 2));
  return tw.startsWith(stem) && (tw.length <= w.length + 1 || /ndo$/.test(tw));
}
function nameRelated(text, flow) {
  const tws = norm(text).split(/[^a-z0-9]+/).filter(Boolean);
  const words = (norm(flow.name).match(/[a-z0-9]{4,}/g) || []).filter((w) => !GENERIC.has(w));
  return words.some((w) => tws.some((tw) => wordLike(tw, w)));
}

function createIA(deps) {
  // deps: { userData, log, send }
  const CONFIG = path.join(deps.userData, "ia.json");
  const DIR = path.join(deps.userData, "ia-modelos");

  let config = { enabled: false, confirm: true, model: "leve" };
  try { config = { ...config, ...JSON.parse(fs.readFileSync(CONFIG, "utf8")) }; } catch {}

  let lib = null;        // módulo node-llama-cpp
  let llama = null;
  let loaded = null;     // { id, model, context, sequence, grammar }
  let loading = null;    // Promise do carregamento
  let status = "off";    // off | baixando | carregando | pronta | erro
  let error = null;
  let download = null;   // { id, downloader, done, total }
  let queue = Promise.resolve();

  const modelPath = (m) => path.join(DIR, m.file);
  const installed = (m) => fs.existsSync(modelPath(m));
  const current = () => MODELS.find((m) => m.id === config.model) || MODELS[0];

  function getState() {
    return {
      status, error, config,
      gpu: llama ? llama.gpu || "cpu" : null,
      download: download ? { id: download.id, done: download.done, total: download.total } : null,
      models: MODELS.map((m) => ({ id: m.id, name: m.name, desc: m.desc, size: m.size, installed: installed(m) })),
    };
  }
  const push = () => deps.send("ia:state", getState());
  const setStatus = (s, err = null) => { status = s; error = err; push(); };

  function saveConfig(next) {
    const model = MODELS.some((m) => m.id === next.model) ? next.model : config.model;
    if (model !== config.model) unload();
    config = { enabled: !!next.enabled, confirm: next.confirm !== false, model };
    fs.mkdirSync(path.dirname(CONFIG), { recursive: true });
    fs.writeFileSync(CONFIG, JSON.stringify(config, null, 2));
    if (status !== "baixando") setStatus(loaded ? "pronta" : "off");
    return getState();
  }

  async function getLib() {
    if (!lib) lib = await import("node-llama-cpp");
    return lib;
  }

  // ---- Download do modelo (uma vez, dentro do app) ----
  async function startDownload(id) {
    const m = MODELS.find((x) => x.id === id);
    if (!m) throw new Error("modelo desconhecido");
    if (download) return getState();
    if (installed(m)) return getState();
    const { createModelDownloader } = await getLib();
    fs.mkdirSync(DIR, { recursive: true });
    download = { id, downloader: null, done: 0, total: m.size };
    setStatus("baixando");
    deps.log(`🧠 IA: baixando o modelo "${m.name}" (${(m.size / 1e9).toFixed(1)} GB)...`);
    let lastPush = 0;
    try {
      download.downloader = await createModelDownloader({
        modelUri: m.url, dirPath: DIR, fileName: m.file, skipExisting: true, deleteTempFileOnCancel: false,
        onProgress: ({ totalSize, downloadedSize }) => {
          if (!download) return;
          download.done = downloadedSize;
          download.total = totalSize || m.size;
          if (Date.now() - lastPush > 500) { lastPush = Date.now(); push(); }
        },
      });
      await download.downloader.download();
      deps.log(`🧠 IA: modelo "${m.name}" baixado`);
      download = null;
      if (config.model !== id) saveConfig({ ...config, model: id });
      setStatus("off");
      if (config.enabled) ensureLoaded().catch(() => {});
    } catch (e) {
      const canceled = download && download.canceled;
      download = null;
      if (canceled) { deps.log("🧠 IA: download cancelado"); setStatus("off"); }
      else { deps.log(`🧠 IA: erro no download: ${e.message}`); setStatus("erro", `Erro no download: ${e.message}`); }
    }
    return getState();
  }

  async function cancelDownload() {
    if (download && download.downloader) {
      download.canceled = true;
      await download.downloader.cancel({ deleteTempFile: false }).catch(() => {});
    }
    return getState();
  }

  async function removeModel(id) {
    const m = MODELS.find((x) => x.id === id);
    if (!m) return getState();
    if (loaded && loaded.id === id) await unload();
    try { fs.rmSync(modelPath(m), { force: true }); } catch (e) { deps.log(`🧠 IA: não consegui apagar o modelo: ${e.message}`); }
    setStatus("off");
    return getState();
  }

  // ---- Carregar o modelo na memória ----
  async function unload() {
    const l = loaded;
    loaded = null;
    if (l) { try { await l.context.dispose(); await l.model.dispose(); } catch {} }
  }

  function ensureLoaded() {
    const m = current();
    if (loaded && loaded.id === m.id) return Promise.resolve(loaded);
    if (loading) return loading;
    if (!installed(m)) return Promise.reject(new Error(`o modelo "${m.name}" ainda não foi baixado`));
    loading = (async () => {
      setStatus("carregando");
      const t0 = Date.now();
      try {
        const { getLlama } = await getLib();
        if (!llama) llama = await getLlama({ gpu: "auto" });
        await unload();
        const model = await llama.loadModel({ modelPath: modelPath(m) });
        const context = await model.createContext({ contextSize: 4096 });
        loaded = { id: m.id, model, context, sequence: context.getSequence(), grammars: new Map() };
        deps.log(`🧠 IA pronta (${m.name}, ${llama.gpu ? "placa de vídeo: " + llama.gpu : "processador"}) em ${((Date.now() - t0) / 1000).toFixed(1)}s`);
        setStatus("pronta");
        return loaded;
      } catch (e) {
        deps.log(`🧠 IA: não consegui carregar o modelo: ${e.message}`);
        setStatus("erro", `Não consegui carregar o modelo: ${e.message}`);
        throw e;
      } finally {
        loading = null;
      }
    })();
    return loading;
  }

  // ---- Entender uma mensagem ----
  // flows: lista de fluxos; dialog: mensagem pendente na tela (ou null).
  // Devolve { acao, fluxo (índice 1..n ou 0), valores: {nome: valor}, faltando: [nomes], botao, resposta, certeza, ms }
  function interpret(text, flows, dialog) {
    const job = queue.then(() => doInterpret(text, flows, dialog));
    queue = job.catch(() => {});
    return job;
  }

  async function grammarFor(l, schema) {
    const key = JSON.stringify(schema);
    if (!l.grammars.has(key)) {
      if (l.grammars.size > 20) l.grammars.clear();
      l.grammars.set(key, await llama.createGrammarForJsonSchema(schema));
    }
    return l.grammars.get(key);
  }

  async function ask(l, system, text, grammar, maxTokens) {
    const { LlamaChatSession } = await getLib();
    // Não limpa a sequência: o começo igual (instruções) é reaproveitado e responde mais rápido.
    const session = new LlamaChatSession({ contextSequence: l.sequence, systemPrompt: system, autoDisposeSequence: false });
    try {
      const raw = await session.prompt(text, { grammar, temperature: 0, maxTokens });
      return grammar.parse(raw);
    } finally {
      session.dispose({ disposeSequence: false });
    }
  }

  async function doInterpret(text, flows, dialog) {
    const l = await ensureLoaded();
    const t0 = Date.now();
    text = text.slice(0, 500);
    const flowsText = flows.map((f, i) => describeFlow(f, i + 1)).join("\n");
    const extra = dialog
      ? `\nAgora há uma mensagem aberta na tela: "${dialog.title || ""} ${dialog.text || ""}" com os botões: ${dialog.buttons.map((b) => b.name).join(", ")}.\n`
      : "\nAgora não há nenhuma mensagem aberta na tela (não use \"clicar\" nem \"ignorar\").\n";
    let r;
    try { r = await ask(l, SYSTEM(flowsText, extra), text, await grammarFor(l, schemaFor(flows)), 200); }
    catch { r = { acao: "nao_entendi" }; }
    let idx = flows.findIndex((f) => f.name === r.fluxo);
    // "roda o 2", "para o fluxo 3": o número dito vale mais que a escolha da IA.
    const num = norm(text).match(/(?:^|\s)(?:fluxo|comando|numero|n[ºo°]?|o)\s*:?\s*(\d{1,3})(?!\d)/);
    if (num && ["rodar", "pausar", "retomar", "parar", "nao_entendi"].includes(r.acao)) {
      const n = parseInt(num[1], 10);
      if (n >= 1 && n <= flows.length) { idx = n - 1; if (r.acao === "nao_entendi") r.acao = "rodar"; }
    }
    // "manda o relatório pro fulano": se não falou em pdf/arquivo e bate com o nome de um fluxo, é o fluxo.
    if (r.acao === "enviar_pdf" && !/(pdf|arquivo|documento)/.test(norm(text))) {
      const rel = flows.findIndex((f) => nameRelated(text, f));
      if (rel >= 0) { r.acao = "rodar"; idx = rel; }
    }
    // "quero cadastrar um produto": às vezes a IA acha o fluxo mas responde outra coisa
    // ("não entendi", "conversa", "listar", ou "clicar" sem mensagem na tela).
    // Se a frase bate com o nome de um fluxo (o escolhido, ou um só), é para rodar.
    const pedeLista = /(lista|quais|que voce|o que|fluxos|comandos|sabe fazer|consegue fazer|ajuda)/.test(norm(text));
    if (["nao_entendi", "conversa"].includes(r.acao) || (r.acao === "listar" && !pedeLista) || (["clicar", "ignorar"].includes(r.acao) && !dialog)) {
      if (idx < 0 || !nameRelated(text, flows[idx])) {
        const rel = flows.map((f, i) => (nameRelated(text, f) ? i : -1)).filter((i) => i >= 0);
        if (rel.length === 1) idx = rel[0];
      }
      if (idx >= 0 && nameRelated(text, flows[idx])) r.acao = "rodar";
    }
    r.fluxo = idx + 1;
    r.valores = {};
    if (r.acao === "rodar" && idx >= 0) {
      const inputs = flowInputs(flows[idx]);
      if (inputs.length) {
        const schema = { type: "object", properties: Object.fromEntries(inputs.map((i) => [i, { type: "string", maxLength: 200 }])) };
        try {
          r.valores = await ask(l, VALUES_SYSTEM, `Campos: ${inputs.join(", ")}.\nMensagem: "${text}"`, await grammarFor(l, schema), 150);
        } catch {}
      }
      r.certeza = looksRelated(text, flows[idx], idx + 1) ? "alta" : "baixa";
    }
    r.text = text;
    return normalize(r, flows, dialog, Date.now() - t0);
  }

  // Confere a resposta da IA contra o que existe de verdade.
  function normalize(r, flows, dialog, ms) {
    const out = {
      acao: ACOES.includes(r.acao) ? r.acao : "nao_entendi",
      fluxo: Number.isInteger(r.fluxo) ? r.fluxo : 0,
      valores: {},
      faltando: [],
      botao: String(r.botao || "").trim(),
      arquivo: String(r.arquivo || "").trim(),
      resposta: String(r.resposta || "").trim(),
      certeza: r.certeza === "baixa" ? "baixa" : "alta",
      ms,
    };
    const flow = out.fluxo >= 1 && out.fluxo <= flows.length ? flows[out.fluxo - 1] : null;
    if (!flow) out.fluxo = 0;
    if (out.acao === "rodar") {
      if (!flow) { out.acao = "nao_entendi"; return out; }
      const inputs = flowInputs(flow);
      for (const nome of inputs) {
        const valor = String((r.valores || {})[nome] || "").trim();
        // Só aceita o que está na mensagem de verdade (evita valor inventado pela IA).
        const nv = norm(valor);
        // "produto novo" em "Cadastrar produto": só repete o nome do fluxo, não é um valor.
        const nameW = new Set(norm(flow.name).split(/[^a-z0-9]+/));
        const rest = nv.split(/\s+/).filter((w) => w && !nameW.has(w) && !/^(um|uma|uns|umas|o|a|os|as|de|do|da|novo|nova|novos|novas)$/.test(w));
        const junk = /^(roda|rodar|executa|executar|faz|faca|fluxo|o|a|\d{1,3})$/.test(nv) || !rest.length;
        if (valor && !junk && !valor.includes("{{") && norm(r.text).includes(nv)) out.valores[nome] = valor;
      }
      out.faltando = inputs.filter((i) => !(i in out.valores));
    }
    if ((out.acao === "clicar" || out.acao === "ignorar") && !dialog) out.acao = "nao_entendi";
    if (out.acao === "conversa" && !out.resposta) out.acao = "nao_entendi";
    return out;
  }

  // Ao abrir o app: já deixa a IA carregada se estiver ligada e baixada.
  function autoStart() {
    if (config.enabled && installed(current())) ensureLoaded().catch(() => {});
  }

  // Pergunta sobre o catálogo → { tipo, grupo, termo, n, min, max } (ou tipo "nenhuma").
  function catalogQuery(text, groups, tipos, info) {
    const job = queue.then(async () => {
      const l = await ensureLoaded();
      const schema = {
        type: "object",
        properties: {
          tipo: { enum: [...tipos, "nenhuma"] },
          grupo: { enum: [...groups, "nenhum"] },
          termo: { type: "string", maxLength: 60 },
          quantidade: { type: "integer" },
          preco_min: { type: "number" },
          preco_max: { type: "number" },
        },
      };
      const t0 = Date.now();
      const r = await ask(l, CATALOG_SYSTEM(groups, info || ""), String(text).slice(0, 300), await grammarFor(l, schema), 120);
      const termo = String(r.termo || "").trim();
      return {
        tipo: r.tipo,
        grupo: r.grupo && r.grupo !== "nenhum" ? r.grupo : "",
        // Só aceita um termo que está na frase (evita produto inventado).
        termo: termo && norm(text).includes(norm(termo)) ? termo : termo.split(/\s+/).filter((w) => norm(text).includes(norm(w))).join(" "),
        n: Math.max(1, Math.min(30, parseInt(r.quantidade, 10) || 1)),
        min: r.preco_min > 0 ? r.preco_min : null,
        max: r.preco_max > 0 ? r.preco_max : null,
        ms: Date.now() - t0,
      };
    });
    queue = job.catch(() => {});
    return job;
  }

  // Conversa livre (quando não é um pedido nem uma consulta): resposta curta, só com os dados dados.
  function chat(text, facts) {
    const job = queue.then(async () => {
      const l = await ensureLoaded();
      const { LlamaChatSession } = await getLib();
      const system = `Você é o assistente do AutoFlow, que ajuda o dono de um restaurante pelo WhatsApp.
Responda em português do Brasil, de forma natural e curta (no máximo 4 frases), como um colega de trabalho.
As informações abaixo SÃO o cardápio/catálogo e os fluxos do usuário: você tem acesso a elas, use-as para responder.
Use SOMENTE essas informações. Nunca invente produtos, preços, códigos ou fluxos; ao citar um produto, use o nome e o preço exatamente como estão abaixo. Se a informação não estiver abaixo, diga que não sabe.
O que você consegue fazer: executar os fluxos da lista; responder sobre o catálogo (produto mais caro ou mais barato, preço e código de um produto, códigos livres de um grupo, produtos de um grupo, produtos numa faixa de preço, quantos produtos tem); mandar print da tela.
Quando fizer sentido, termine sugerindo 1 ou 2 perguntas que você sabe responder.

${facts}`;
      const session = new LlamaChatSession({ contextSequence: l.sequence, systemPrompt: system, autoDisposeSequence: false });
      try {
        const out = await session.prompt(String(text).slice(0, 400), { temperature: 0.3, maxTokens: 220 });
        return out.trim();
      } finally {
        session.dispose({ disposeSequence: false });
      }
    });
    queue = job.catch(() => {});
    return job;
  }

  function isReady() { return config.enabled && installed(current()); }

  return { getState, saveConfig, startDownload, cancelDownload, removeModel, interpret, catalogQuery, chat, autoStart, isReady, ensureLoaded };
}

module.exports = { createIA, flowInputs, describeFlow, MODELS };
