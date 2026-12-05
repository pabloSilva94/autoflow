// ---- Catálogo de produtos (lido do relatório exportado pelo sistema) ----
// Lê o relatório "produtos.html" (FastReport): grupos, código, nome e preço de cada produto.
// O relatório é um quadro com várias colunas por página (como jornal): o grupo continua da
// coluna da esquerda para a da direita. Por isso cada célula é posicionada (linha/coluna,
// considerando rowspan/colspan) e lida na ordem: página → coluna → de cima para baixo.
//
// Serve para o assistente: saber os grupos, o próximo código livre de um grupo, achar um
// produto (preço/código) e avisar se um produto já existe antes de cadastrar.

const fs = require("fs");
const path = require("path");

const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const decodeEntities = (s) => s
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)));

// O relatório diz "utf-8", mas às vezes vem em Latin-1 (acentos viram �). Testa os dois.
function readText(file) {
  const buf = fs.readFileSync(file);
  const utf = buf.toString("utf8");
  return utf.includes("�") ? buf.toString("latin1") : utf;
}

const isCode = (t) => /^\d{1,8}$/.test(t);
const isPrice = (t) => /^-?(?:R\$\s*)?\d{1,3}(?:\.\d{3})*,\d{2}$|^-?\d+,\d{2}$/.test(t);
const priceNum = (t) => parseFloat(t.replace(/[R$\s.]/g, "").replace(",", "."));

// Células com texto de uma tabela, com posição (x, y) em pixels.
function tableCells(tableHtml, boldClasses) {
  const rows = [...tableHtml.matchAll(/<tr([^>]*)>([\s\S]*?)<\/tr>/g)];
  // larguras das colunas: primeira linha com <td width>
  const widths = [];
  for (const [, , body] of rows) {
    const ws = [...body.matchAll(/<td[^>]*\swidth="(\d+)"/g)].map((m) => +m[1]);
    if (ws.length > 3) { widths.push(...ws); break; }
  }
  const colX = [0];
  for (const w of widths) colX.push(colX[colX.length - 1] + w);
  const occupied = new Map(); // "r,c" ocupado por rowspan de cima
  const cells = [];
  let y = 0;
  rows.forEach(([, attrs, body], r) => {
    const h = +((/height:\s*(\d+)px/.exec(attrs) || [])[1] || 0);
    let c = 0;
    for (const m of body.matchAll(/<td([^>]*?)(?:\/>|>([\s\S]*?)<\/td>)/g)) {
      while (occupied.has(r + "," + c)) c++;
      const a = m[1];
      const cs = +((/colspan="(\d+)"/.exec(a) || [])[1] || 1);
      const rs = +((/rowspan="(\d+)"/.exec(a) || [])[1] || 1);
      for (let i = 0; i < rs; i++) for (let j = 0; j < cs; j++) if (i) occupied.set((r + i) + "," + (c + j), 1);
      const text = decodeEntities(String(m[2] || "").replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
      if (text) {
        const cls = (/class="([^"]+)"/.exec(a) || [])[1] || "";
        cells.push({ r, c, x: colX[c] ?? c * 10, y, text, bold: /font-weight:\s*bold/i.test(a) || cls.split(/\s+/).some((k) => boldClasses.has(k)) });
      }
      c += cs;
    }
    y += h;
  });
  return cells;
}

// Agrupa posições x parecidas (início de cada coluna do relatório).
function columnStarts(xs, tol = 40) {
  const sorted = [...new Set(xs)].sort((a, b) => a - b);
  const starts = [];
  for (const x of sorted) if (!starts.length || x - starts[starts.length - 1] > tol) starts.push(x);
  return starts;
}

function parseReport(html) {
  // classes CSS em negrito = títulos de grupo
  const boldClasses = new Set();
  for (const m of html.matchAll(/\.([\w-]+)\s*\{([^}]*)\}/g)) if (/font-weight:\s*bold/i.test(m[2])) boldClasses.add(m[1]);
  const tables = html.split(/<table\b/i).slice(1).map((t) => t.split(/<\/table>/i)[0]);
  const seq = []; // na ordem de leitura
  tables.forEach((t, page) => {
    const cells = tableCells(t, boldClasses);
    const codes = cells.filter((k) => isCode(k.text) && !k.bold);
    const starts = columnStarts(codes.map((k) => k.x));
    const band = (x) => { let b = 0; starts.forEach((s, i) => { if (x >= s - 30) b = i; }); return b; };
    const items = [];
    for (const k of cells) {
      if (k.bold && !isPrice(k.text) && !isCode(k.text)) { items.push({ kind: "group", name: k.text, page, band: band(k.x), y: k.y }); continue; }
      if (k.bold || isCode(k.text) || isPrice(k.text)) continue;
      // nome do produto: código à esquerda e preço à direita, na mesma linha
      const code = cells.filter((o) => o.r === k.r && isCode(o.text) && o.x < k.x && k.x - o.x < 200).sort((a, b) => b.x - a.x)[0];
      if (!code) continue;
      const price = cells.filter((o) => o.r === k.r && isPrice(o.text) && o.x > k.x).sort((a, b) => a.x - b.x)[0];
      items.push({ kind: "item", code: +code.text, name: k.text, price: price ? priceNum(price.text) : null, page, band: band(code.x), y: k.y });
    }
    items.sort((a, b) => a.band - b.band || a.y - b.y || (a.kind === "group" ? -1 : 1));
    seq.push(...items);
  });
  const groups = [];
  let cur = null;
  for (const it of seq) {
    if (it.kind === "group") {
      cur = groups.find((g) => g.name === it.name) || null;
      if (!cur) { cur = { name: it.name, items: [] }; groups.push(cur); }
      continue;
    }
    if (!cur) { cur = { name: "(sem grupo)", items: [] }; groups.push(cur); }
    cur.items.push({ code: it.code, name: it.name, price: it.price });
  }
  // "203 Xis Calabresa - Pão Doce 0,00" logo depois de "203 Xis Calabresa": é opção (etapa) do produto.
  for (const g of groups) {
    const main = new Map();
    const out = [];
    for (const p of g.items) {
      const base = main.get(p.code);
      if (base && norm(p.name).startsWith(norm(base.name) + " - ")) {
        (base.options || (base.options = [])).push(p.name.slice(base.name.length).replace(/^\s*-\s*/, ""));
        continue;
      }
      if (!main.has(p.code)) main.set(p.code, p);
      out.push(p);
    }
    g.items = out;
  }
  return groups.filter((g) => g.items.length);
}

function createCatalog({ userData, log = () => {} }) {
  const FILE = path.join(userData, "catalogo.json");
  let data = null; // { source, mtime, importedAt, groups, extras: [{group, code, name, price, at}] }
  try { data = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch {}
  const save = () => { fs.mkdirSync(userData, { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(data, null, 1)); };

  function importFile(file) {
    const groups = parseReport(readText(file));
    if (!groups.length) throw new Error("não achei produtos nesse arquivo (esperado: relatório com grupo, código, nome e preço)");
    const all = new Set(groups.flatMap((g) => g.items.map((p) => p.code)));
    const extras = data && data.extras ? data.extras.filter((e) => !all.has(e.code)) : [];
    data = { source: file, mtime: fs.statSync(file).mtimeMs, importedAt: Date.now(), groups, extras };
    save();
    log(`📦 Catálogo importado: ${groups.length} grupos, ${count()} produtos (${path.basename(file)})`);
    return summary();
  }

  // Se o arquivo de origem mudou (exportou de novo), relê sozinho.
  function fresh() {
    if (!data) return null;
    try {
      const m = fs.statSync(data.source).mtimeMs;
      if (m > data.mtime + 1000) importFile(data.source);
    } catch {}
    return data;
  }

  const count = () => (data ? data.groups.reduce((n, g) => n + g.items.length, 0) : 0);
  // Produtos do grupo, incluindo os criados pelo robô depois da última importação.
  const itemsOf = (g) => [...g.items, ...((data && data.extras) || []).filter((e) => e.group === g.name)];
  const usedCodes = () => new Set(data.groups.flatMap((g) => itemsOf(g).map((p) => p.code)));

  function findGroup(text) {
    const d = fresh();
    if (!d) return null;
    const t = norm(text);
    if (!t) return null;
    const exact = d.groups.find((g) => norm(g.name) === t);
    if (exact) return exact;
    // "xis" → "Xis", "lanche" → "Lanches", "refri" → "Refrigerantes"
    const scored = d.groups.map((g) => {
      const n = norm(g.name);
      let s = 0;
      if (n.startsWith(t) || t.startsWith(n)) s = 3;
      else if (n.includes(t) || t.includes(n)) s = 2;
      else if (t.split(" ").some((w) => w.length >= 4 && n.includes(w.slice(0, Math.max(4, w.length - 1))))) s = 1;
      return { g, s };
    }).filter((x) => x.s).sort((a, b) => b.s - a.s);
    return scored.length && (scored.length === 1 || scored[0].s > scored[1].s) ? scored[0].g : null;
  }

  // Próximo código: o maior do grupo + 1, pulando os que já existem em outro grupo.
  // reserved: códigos já separados para outros produtos do mesmo lote (ainda não cadastrados).
  function nextCode(groupText, reserved) {
    const g = findGroup(groupText);
    if (!g) return null;
    const codes = itemsOf(g).map((p) => p.code).filter((c) => c > 0 && c < 99999);
    const used = usedCodes();
    for (const c of reserved || []) used.add(c);
    // Último código do grupo, ignorando um código solto muito maior que os outros
    // (ex.: "Taxa pedido mínimo 99Food" 10099 no meio dos vinhos 67..73).
    codes.sort((a, b) => a - b);
    const inRange = [...codes];
    while (inRange.length > 1 && inRange[inRange.length - 1] > inRange[inRange.length - 2] * 3 + 100) inRange.pop();
    const last = inRange.length ? inRange[inRange.length - 1] : 0;
    let next = last + 1;
    while (used.has(next)) next++;
    return { group: g.name, code: next, last: last || null };
  }

  // Primeiro código livre do grupo: o menor buraco na faixa de códigos do grupo
  // (que não exista em nenhum grupo). Sem buraco, usa o próximo depois do último.
  function freeCode(groupText, reserved) {
    const nc = nextCode(groupText, reserved);
    if (!nc) return null;
    const g = findGroup(groupText);
    const codes = itemsOf(g).map((p) => p.code).filter((c) => c > 0 && c < 99999).sort((a, b) => a - b);
    while (codes.length > 1 && codes[codes.length - 1] > codes[codes.length - 2] * 3 + 100) codes.pop();
    const used = usedCodes();
    for (const c of reserved || []) used.add(c);
    if (codes.length) for (let c = codes[0] + 1; c < codes[codes.length - 1]; c++) if (!used.has(c)) return { group: nc.group, code: c, last: nc.last, gap: true };
    return { ...nc, gap: false };
  }

  // Busca por nome (todas as palavras) ou código.
  function search(text, limit = 12) {
    const d = fresh();
    if (!d) return [];
    const t = norm(text).replace(/\b(o|a|os|as|do|da|de|dos|das|um|uma|produto|preco|codigo|quanto|custa|qual|e|tem)\b/g, " ").replace(/\s+/g, " ").trim();
    if (!t) return [];
    const words = t.split(" ");
    const out = [];
    for (const g of d.groups) {
      for (const p of itemsOf(g)) {
        const n = norm(p.name);
        if ((isCode(t) && p.code === +t) || words.every((w) => n.includes(w))) out.push({ ...p, group: g.name });
      }
    }
    return out.slice(0, limit);
  }

  function exists(name) {
    const d = fresh();
    if (!d) return null;
    const n = norm(name);
    for (const g of d.groups) for (const p of itemsOf(g)) if (norm(p.name) === n) return { ...p, group: g.name };
    return null;
  }

  // Produto criado pelo robô: entra no catálogo até a próxima importação (para o código seguinte não repetir).
  function addLocal({ group, code, name, price }) {
    if (!data || !code) return;
    const g = findGroup(group);
    data.extras = (data.extras || []).filter((e) => e.code !== +code);
    data.extras.push({ group: g ? g.name : group, code: +code, name: name || "", price: price ?? null, at: Date.now() });
    save();
  }

  function summary() {
    const d = fresh();
    if (!d) return null;
    return {
      source: d.source, importedAt: d.importedAt, products: count(), extras: (d.extras || []).length,
      groups: d.groups.map((g) => {
        const nc = nextCode(g.name);
        return { name: g.name, count: itemsOf(g).length, next: nc ? nc.code : null };
      }),
    };
  }

  // ---- Consultas do assistente ----
  // q = { tipo, grupo, termo, n, min, max }. tipo: grupos | produtos_grupo | mais_caro | mais_barato |
  // codigos_livres | proximo_codigo | contar | media | faixa_preco | buscar | resumo
  const TIPOS = ["grupos", "produtos_grupo", "mais_caro", "mais_barato", "codigos_livres", "proximo_codigo", "contar", "media", "faixa_preco", "buscar", "resumo"];
  const money = (n) => "R$ " + Number(n).toFixed(2).replace(".", ",");
  const line = (p, withGroup) => `${p.code} — ${p.name}${p.price != null ? " — " + money(p.price) : ""}${withGroup ? ` _(${p.group})_` : ""}`;
  const allItems = () => data.groups.flatMap((g) => itemsOf(g).map((p) => ({ ...p, group: g.name })));
  const groupItems = (g) => itemsOf(g).map((p) => ({ ...p, group: g.name }));

  // Faixa de códigos do grupo (sem o código solto muito maior, como a taxa 10099 nos vinhos).
  function codeRange(g) {
    const codes = itemsOf(g).map((p) => p.code).filter((c) => c > 0 && c < 99999).sort((a, b) => a - b);
    while (codes.length > 1 && codes[codes.length - 1] > codes[codes.length - 2] * 3 + 100) codes.pop();
    return codes.length ? { min: codes[0], max: codes[codes.length - 1] } : null;
  }
  // [1,2,3,7,9,10] → "1–3, 7, 9–10"
  function ranges(nums, maxParts = 25) {
    const parts = [];
    for (let i = 0; i < nums.length; i++) {
      let j = i;
      while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
      parts.push(i === j ? `${nums[i]}` : `${nums[i]}–${nums[j]}`);
      i = j;
    }
    return parts.length > maxParts ? parts.slice(0, maxParts).join(", ") + ", ..." : parts.join(", ");
  }
  function priceStats(items) {
    const paid = items.filter((p) => p.price != null && p.price > 0);
    if (!paid.length) return null;
    const ps = paid.map((p) => p.price);
    return { n: paid.length, zero: items.filter((p) => p.price === 0).length, min: Math.min(...ps), max: Math.max(...ps), avg: ps.reduce((a, b) => a + b, 0) / ps.length };
  }

  const STOP = new Set(["sobre", "para", "mais", "menos", "qual", "quais", "quanto", "todos", "todas", "tudo", "esta", "estao", "grupo", "grupos", "voce", "voces", "catalogo", "meus", "minha", "tenho", "temos", "entre", "acima", "abaixo", "custa", "livre", "livres", "lista", "mostra", "media", "preco"]);
  // Grupo citado na frase: "do xis", "nos refrigerantes", "refri", "hamburguer".
  function mentionedGroup(t) {
    const words = t.split(/[^a-z0-9]+/).filter(Boolean);
    let best = null;
    for (const g of data.groups) {
      const n = norm(g.name);
      const stem = n.replace(/(es|s)$/, "");
      let s = 0;
      if (new RegExp(`(^|[^a-z0-9])${n.replace(/[^a-z0-9 ]/g, ".")}($|[^a-z0-9])`).test(t)) s = 100 + n.length;
      else if (stem.length >= 3 && words.some((w) => w === stem || (stem.length >= 3 && w.startsWith(stem)))) s = 50 + stem.length;
      else if (words.some((w) => w.length >= 4 && n.startsWith(w) && !STOP.has(w) && !/^(prod|codi|prec|vale)/.test(w))) s = 10 + words.length;
      if (s && (!best || s > best.s)) best = { g, s };
    }
    return best ? best.g : null;
  }
  // "bebida", "lanche", "doce": juntam vários grupos.
  const CONCEPTS = [
    { label: "bebidas", words: /\b(bebidas?|drinks?|beber|liquidos?)\b/, groups: /refri|suco|cerve|vinho|agua|bebida|drink|dose|destil|chopp|whisk|energ/ },
    { label: "lanches", words: /\b(lanches?|sanduiches?)\b/, groups: /xis|hamb|dog|torrad|lanche|sanduic|baur/ },
    { label: "doces", words: /\b(doces?|docinhos?)\b/, groups: /chocol|sobremesa|doce|torta|sorvet|bala|bombo|pasteis doces/ },
  ];
  function mentionedConcept(t) {
    const c = CONCEPTS.find((x) => x.words.test(t));
    if (!c) return null;
    const gs = data.groups.filter((g) => c.groups.test(norm(g.name))).map((g) => g.name);
    return gs.length ? { label: c.label, grupos: gs } : null;
  }
  // Palavras que já sei ler numa pergunta sobre o catálogo. Sobrando outra palavra (ex.: "salgado"),
  // a resposta sem a IA é "incerta" e a IA confere.
  const KNOWN = new Set(("qual quais quanto quantos quantas produto produtos item itens mais menos caro cara caros caras barato barata baratos baratas " +
    "preco precos valor valores maior menor alto alta baixo baixa media medio tem temos tenho cadastrado cadastrada cadastrados catalogo cardapio geral " +
    "todos todas tudo sistema voce voces gente vende vendemos vendo custa custam codigo codigos livre livres sobrando sobra numero numeros proximo proxima " +
    "ultimo ultima grupo grupos reais real conto entre abaixo acima partir minimo maximo lista listar mostra mostrar quero queria saber sabe dizer fala " +
    "conta existe esta estao sao seus suas meus minha minhas nosso nossa nossos nossas sobre resumo visao quantidade total agora hoje consigo comprar " +
    "posso pode podemos aqui disponivel disponiveis vago vagos usado usados inferior superior menor maior") .split(" "));
  function unknownWords(t, g) {
    const gw = g ? norm(g.name).split(/\s+/) : [];
    return t.split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !/^\d+$/.test(w) && !KNOWN.has(w) && !gw.some((x) => x.startsWith(w.replace(/(es|s)$/, "")) || w.startsWith(x.replace(/(es|s)$/, ""))));
  }
  const NUMS = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, quinze: 15, vinte: 20 };
  function quantity(t, plural) {
    const m = t.match(/\b(\d{1,2}|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|quinze|vinte)\s+(produtos?\s+|itens?\s+)?(mais|menos)\b/) || t.match(/\btop\s*(\d{1,2})\b/);
    if (m) return NUMS[m[1]] || parseInt(m[1], 10);
    return plural ? 5 : 1;
  }
  const num = (s) => parseFloat(String(s).replace(",", "."));
  function priceBounds(t) {
    const N = "(?:r\\$\\s*)?(\\d+(?:[.,]\\d{1,2})?)(?:\\s*(?:reais|real|conto))?";
    let m = t.match(new RegExp(`entre\\s+${N}\\s+e\\s+${N}`));
    if (m) return { min: num(m[1]), max: num(m[2]) };
    m = t.match(new RegExp(`(abaixo de|menos de|ate|no maximo|menor que|inferior a|por menos de)\\s+${N}`));
    if (m) return { max: num(m[2]) };
    m = t.match(new RegExp(`(acima de|mais de|a partir de|no minimo|maior que|superior a|por mais de)\\s+${N}`));
    if (m) return { min: num(m[2]) };
    return null;
  }

  // Entende a pergunta sem a IA (rápido e certo nos casos comuns). ctx = última consulta da conversa.
  function parseQuestion(text, ctx) {
    if (!fresh()) return null;
    const t = norm(text).replace(/[?!.]+$/, "").trim();
    if (!t) return null;
    // "cadastra um produto...": é pedido de fluxo, não pergunta.
    if (/\b(cadastr(a|ar|e|em|ando)\b|criar?\b|crie\b|adicion(a|ar|e)\b|inclui|incluir|rod[ae]r?\b|execut)/.test(t)) return null;
    // Pedido de opinião ("o que você acha que falta?", "o que recomenda?"): conversa livre, não consulta.
    if (/\b(acha|achas|opiniao|sugere|sugestao|sugestoes|recomenda|recomendacao|indica|deveria|devia|falta|faltando no|melhorar|ideia|ideias)\b/.test(t) && !/\bcodigos?\b/.test(t)) return null;
    const followUp = /^e\s/.test(t) && ctx;
    const g0 = mentionedGroup(t);
    const g = g0 || (followUp && ctx.grupo ? findGroup(ctx.grupo) : null);
    const grupo = g ? g.name : "";
    const geral = /\b(geral|todos|todo o|catalogo inteiro|de tudo|do catalogo|no catalogo)\b/.test(t);
    const plural = /\b(os|as)\s+(\d+\s+)?(produtos?\s+)?mais\b|\bmais (caros|caras|baratos|baratas)\b|\btop\b/.test(t);
    const pb = priceBounds(t);
    const concept = !g0 ? mentionedConcept(t) : null;
    const incerto = !g0 && !concept && unknownWords(t, null).length > 0;
    const q = (tipo, extra = {}) => ({ tipo, grupo: geral && !g0 ? "" : grupo, termo: "", ...(concept ? { grupos: concept.grupos, rotulo: concept.label } : {}), ...(incerto ? { incerto: true } : {}), ...extra });

    // "qual grupo tem mais produtos?" / "menor grupo"
    if (/\b(grupos?|categorias?)\b.*\b(mais|menos)\b.*\b(produtos?|itens?|coisas?)\b|\b(maior|menor)(es)? grupos?\b/.test(t))
      return { tipo: "grupos", grupo: "", termo: "", ordem: /\b(menos|menor|menores)\b/.test(t) ? "menor" : "maior" };
    if (/\bcodigos?\b|\bnumeros?\b/.test(t) && /\b(livres?|vagos?|disponive|sobrando|sobra|nao (usad|utilizad)|sem uso|buracos?|pular?am|faltando)/.test(t)) return q("codigos_livres");
    if (/\b(proxim[oa]|ultim[oa])\s+(codigo|numero)/.test(t) || /\bcodigo seguinte\b/.test(t)) return q("proximo_codigo");
    if (/\bmais (car[oa]s?)\b|\b(maior|mais alto) (preco|valor)\b|\bcaro\b.*\bmais\b/.test(t)) return q("mais_caro", { n: quantity(t, plural) });
    if (/\bmais (barat[oa]s?|em conta)\b|\b(menor|mais baixo) (preco|valor)\b/.test(t)) return q("mais_barato", { n: quantity(t, plural) });
    if (pb && /\b(produtos?|itens?|o que|quais|tem|custam?|lista|mostra|coisas?)\b/.test(t)) return q("faixa_preco", pb);
    if (/\b(quantos|quantas|quantidade|total de|numero de)\b.*\b(produtos?|itens?|cadastr\w*|tem|tenho|temos|existem|vendemos|grupos?)\b/.test(t) || (/\b(quantos|quantas)\b/.test(t) && (g0 || concept))) {
      if (/\bgrupos\b/.test(t) && !g0) return q("grupos");
      return q("contar");
    }
    if (/\b(media|medio)\b/.test(t)) return q("media");
    if (/\b(resumo|visao geral|panorama)\b|\b(o que|como) (voce sabe|e|esta) (sobre |d)?o (meu )?catalogo\b|^catalogo$|me (fala|conta) (sobre )?o (meu )?catalogo/.test(t)) return q("resumo");
    if (/\bgrupos\b/.test(t) && !g0) return q("grupos");
    const listWords = /^(quais|lista|listar|liste|mostra|mostre|me (lista|mostra|passa|fala|manda|diz)|o que|cardapio|produtos)\b|\bo que (tem|vende|temos)\b/;
    const listVerb = /^(lista|listar|liste|mostra|mostre|me (lista|mostra|passa|manda))\b/;
    const extra = g0 ? unknownWords(t, g0).filter((w) => !/^(sabores?|opcoes|tipos?|variedades?|vende|vendem|temos|existem)$/.test(w)) : [];
    if (g0 && extra.length && /\b(quais|qual|tem|com|que)\b/.test(t)) return { tipo: "buscar", grupo: g0.name, termo: extra.join(" ") };
    if (g0 && (listVerb.test(t) || (listWords.test(t) && /\b(produtos?|itens?|tem|temos|vende|cardapio|opcoes|sabores?)\b/.test(t)))) return q("produtos_grupo");
    if (/^(quais (sao )?(os )?)?(produtos|itens) d[oa]s?\s/.test(t) && g0) return q("produtos_grupo");
    // Produto específico: preço, código, grupo, se existe.
    const m = text.match(/(?:quanto (?:custa|é|e|ta|tá|sai)|qual (?:[ée] )?o (?:pre[çc]o|valor|c[óo]digo|grupo)|(?:em )?(?:qual|que) grupo (?:est[áa]|fica|[ée])|pre[çc]o d[oa]s?|valor d[oa]s?|c[óo]digo d[oa]s?|j[áa] (?:existe|tem)|existe|tem|^procura|^busca|^acha)\s+(.+)$/i);
    if (m) {
      const termo = m[1].replace(/\s*(cadastrad[oa]s?|no card[áa]pio|no cat[áa]logo|no sistema|a[íi]|ainda|hoje|[?!.])+\s*$/i, "").replace(/^(algum|alguma|alguns|algumas|o|a|os|as|um|uma|d[oa]s?)\s+/i, "").replace(/^(produto|item)\s+/i, "").trim();
      if (termo && !/^(produtos?|itens?|grupos?)$/i.test(termo)) return { tipo: "buscar", grupo: "", termo };
    }
    // "e no grupo dogs?" / "e dos hamburguers?": repete a última consulta com outro grupo.
    if (followUp && g0 && ctx.tipo && ctx.tipo !== "buscar") return { ...ctx, grupo: g0.name };
    // Fala do catálogo como um todo ("olhe o meu catálogo", "entendeu meu cardápio?"): resumo.
    if (/\b(catal[oa]g\w*|catalgo|cardap\w*|cardapi\w*|menu|meus produtos|nossos produtos)\b/.test(t) && !g0) return { ...q("resumo"), incerto: false };
    return null;
  }

  // Executa a consulta e responde em texto (formato do WhatsApp).
  function answer(q) {
    if (!fresh() || !q || !TIPOS.includes(q.tipo)) return null;
    const g = q.grupo ? findGroup(q.grupo) : null;
    if (q.grupo && !g) return `Não achei o grupo "${q.grupo}". Os grupos são:\n${data.groups.map((x, i) => `*${i + 1}.* ${x.name}`).join("\n")}`;
    const gs = !g && Array.isArray(q.grupos) && q.grupos.length ? data.groups.filter((x) => q.grupos.includes(x.name)) : null;
    const where = g ? ` em *${g.name}*` : gs ? ` em *${q.rotulo || "vários grupos"}* _(${gs.map((x) => x.name).join(", ")})_` : " no catálogo";
    const items = g ? groupItems(g) : gs ? gs.flatMap(groupItems) : allItems();
    const needGroup = (what) => `${what} de qual grupo? Por exemplo: _${what.toLowerCase()} do grupo ${data.groups[0].name}_.\n${data.groups.map((x, i) => `*${i + 1}.* ${x.name}`).join("\n")}`;
    const n = Math.max(1, Math.min(30, q.n || 1));
    switch (q.tipo) {
      case "grupos":
        if (q.ordem) {
          const by = [...data.groups].sort((a, b) => (q.ordem === "menor" ? 1 : -1) * (itemsOf(a).length - itemsOf(b).length));
          return `📦 O ${q.ordem} grupo é *${by[0].name}*, com ${itemsOf(by[0]).length} produtos.\nDepois: ${by.slice(1, 6).map((x) => `${x.name} (${itemsOf(x).length})`).join(", ")}.`;
        }
        return `📦 *${data.groups.length} grupos*, ${count()} produtos:\n` + data.groups.map((x, i) => {
          const r = codeRange(x), s = priceStats(itemsOf(x));
          return `*${i + 1}.* ${x.name} — ${itemsOf(x).length} produtos${r ? `, códigos ${r.min}–${r.max}` : ""}${s ? `, ${money(s.min)} a ${money(s.max)}` : ""}`;
        }).join("\n");
      case "resumo": {
        const s = priceStats(allItems());
        const top = allItems().filter((p) => p.price != null).sort((a, b) => b.price - a.price)[0];
        const big = [...data.groups].sort((a, b) => itemsOf(b).length - itemsOf(a).length)[0];
        return `📦 *Seu catálogo*: ${count()} produtos em ${data.groups.length} grupos.\n` +
          (s ? `• Preços de ${money(s.min)} a ${money(s.max)}, média ${money(s.avg)}\n` : "") +
          (top ? `• Mais caro: ${line(top, true)}\n` : "") +
          `• Maior grupo: ${big.name} (${itemsOf(big).length} produtos)\n` +
          `• Grupos: ${data.groups.map((x) => x.name).join(", ")}\n\nPergunte, por exemplo: _mais caro dos xis_, _códigos livres nos dogs_, _produtos até 10 reais_.`;
      }
      case "produtos_grupo": {
        if (!g) return needGroup("Produtos");
        const all = groupItems(g).sort((a, b) => a.code - b.code);
        const s = priceStats(all);
        return `📦 *${g.name}* — ${all.length} produtos${s ? ` (${money(s.min)} a ${money(s.max)})` : ""}\n` +
          all.slice(0, 50).map((p) => line(p) + (p.options ? `\n    opções: ${p.options.join(", ")}` : "")).join("\n") + (all.length > 50 ? `\n... e mais ${all.length - 50}` : "");
      }
      case "mais_caro": case "mais_barato": {
        const caro = q.tipo === "mais_caro";
        const list = items.filter((p) => p.price != null && (caro || p.price > 0)).sort((a, b) => (caro ? b.price - a.price : a.price - b.price)).slice(0, n);
        if (!list.length) return `Não achei produtos com preço${where}.`;
        const zero = !caro && items.some((p) => p.price === 0) ? "\n_(sem contar os de R$ 0,00)_" : "";
        if (n === 1) return `💰 O mais ${caro ? "caro" : "barato"}${where} é:\n${line(list[0], !g)}${zero}`;
        return `💰 Os ${list.length} mais ${caro ? "caros" : "baratos"}${where}:\n${list.map((p, i) => `${i + 1}. ${line(p, !g)}`).join("\n")}${zero}`;
      }
      case "codigos_livres": case "proximo_codigo": {
        if (!g) return needGroup(q.tipo === "proximo_codigo" ? "Próximo código" : "Códigos livres");
        const nc = nextCode(g.name);
        if (q.tipo === "proximo_codigo") return `📦 *${g.name}*: o último código é *${nc.last}*, então o próximo é *${nc.code}*.`;
        const r = codeRange(g);
        const used = usedCodes();
        const free = [];
        if (r) for (let c = r.min; c <= r.max; c++) if (!used.has(c)) free.push(c);
        return `🔢 *${g.name}* usa os códigos de *${r ? r.min : "-"}* a *${r ? r.max : "-"}*.\n` +
          (free.length ? `Livres no meio (${free.length}): ${ranges(free)}\n` : "Não sobrou nenhum código livre no meio.\n") +
          `Próximo depois do último: *${nc.code}*` +
          (free.length > 30 ? "\n_(os códigos desse grupo são misturados com outros grupos, por isso tantos livres)_" : "");
      }
      case "contar": {
        const opts = items.reduce((k, p) => k + (p.options ? p.options.length : 0), 0);
        return g ? `📦 *${g.name}* tem *${items.length}* produtos${opts ? ` (+ ${opts} opções/variações)` : ""}.`
          : gs ? `📦 São *${items.length}* produtos${where}${opts ? ` (+ ${opts} opções/variações)` : ""}.`
          : `📦 São *${items.length}* produtos em *${data.groups.length}* grupos${opts ? ` (+ ${opts} opções/variações)` : ""}.`;
      }
      case "media": {
        const s = priceStats(items);
        if (!s) return `Não achei produtos com preço${where}.`;
        return `💰 Preço médio${where}: *${money(s.avg)}* (de ${money(s.min)} a ${money(s.max)}, ${s.n} produtos${s.zero ? `, sem contar ${s.zero} de R$ 0,00` : ""}).`;
      }
      case "faixa_preco": {
        const min = q.min != null ? q.min : 0.01, max = q.max != null ? q.max : Infinity;
        const list = items.filter((p) => p.price != null && p.price >= min && p.price <= max).sort((a, b) => a.price - b.price);
        const desc = q.min != null && q.max != null ? `entre ${money(q.min)} e ${money(q.max)}` : q.max != null ? `até ${money(q.max)}` : `a partir de ${money(q.min)}`;
        if (!list.length) return `Nenhum produto ${desc}${where}.`;
        return `💰 ${list.length} produto(s) ${desc}${where}:\n${list.slice(0, 40).map((p) => line(p, !g)).join("\n")}${list.length > 40 ? `\n... e mais ${list.length - 40}` : ""}`;
      }
      case "buscar": {
        const termo = String(q.termo || "").trim();
        if (!termo) return null;
        let found = search(termo, 50);
        if (g) found = found.filter((p) => p.group === g.name);
        // O nome igual primeiro, depois os que começam igual, depois os mais curtos.
        const nt = norm(termo).replace(/^x\s/, "xis ");
        const rank = (p) => { const n = norm(p.name); return (n === nt ? 0 : n.startsWith(nt) ? 1 : 2) * 1000 + n.length; };
        found.sort((a, b) => rank(a) - rank(b));
        if (!found.length) {
          // "dogão", "pasteizinhos": tenta sem o aumentativo/diminutivo/plural.
          const stem = norm(termo).split(" ").map((w) => w.replace(/(zinhos|zinhas|zinho|zinha|inhos|inhas|inho|inha|oes|ao|aes|s)$/, "")).filter((w) => w.length >= 2).join(" ");
          if (stem && stem !== norm(termo)) found = search(stem, 50);
        }
        if (!found.length) {
          // É o nome de um grupo ("tem dogão?" → Dogs): mostra o grupo.
          const gg = mentionedGroup(norm(termo));
          if (gg) return answer({ tipo: "produtos_grupo", grupo: gg.name });
        }
        if (!found.length) {
          // Nenhum com todas as palavras: tenta pela palavra mais longa.
          const w = norm(termo).split(" ").filter((x) => x.length >= 4).sort((a, b) => b.length - a.length)[0];
          const near = w && w !== norm(termo) ? search(w, 8) : [];
          return `🔎 Não achei *${termo}* no catálogo.` + (near.length ? `\nParecidos:\n${near.map((p) => line(p, true)).join("\n")}` : "");
        }
        const shown = found.slice(0, 15);
        return `🔎 Achei ${found.length > 1 ? found.length + " produtos" : ""}:\n`.replace(" :", ":") +
          shown.map((p) => `${line(p, true)}${p.options ? `\n    opções: ${p.options.join(", ")}` : ""}`).join("\n") + (found.length > 15 ? `\n... e mais ${found.length - 15}` : "");
      }
    }
    return null;
  }

  // Dados para a IA responder uma conversa livre: resumo e os produtos citados na frase.
  function factsFor(text) {
    if (!fresh()) return "";
    const s = priceStats(allItems());
    const top = allItems().filter((p) => p.price != null).sort((a, b) => b.price - a.price)[0];
    const SYN = { crianca: "kids", criancas: "kids", infantil: "kids", filho: "kids", filha: "kids", refrigerante: "refri", cerveja: "latao" };
    const words = norm(text).split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !KNOWN.has(w) && !STOP.has(w)).map((w) => SYN[w] || w);
    const hits = [];
    for (const w of words) for (const p of search(w, 6)) if (!hits.some((h) => h.code === p.code)) hits.push(p);
    const g = mentionedGroup(norm(text));
    return [
      contextText(),
      s ? `Preços de ${money(s.min)} a ${money(s.max)}, média ${money(s.avg)}.` : "",
      top ? `Produto mais caro: ${top.name} (${money(top.price)}, ${top.group}).` : "",
      "Grupos (quantidade, faixa de preço, exemplos):\n" + data.groups.map((x) => {
        const st = priceStats(itemsOf(x));
        return `- ${x.name}: ${itemsOf(x).length} produtos${st ? `, ${money(st.min)} a ${money(st.max)}` : ""}; ex.: ${itemsOf(x).slice(0, 3).map((p) => p.name).join(", ")}`;
      }).join("\n"),
      g ? `Grupo ${g.name}: ${itemsOf(g).slice(0, 15).map((p) => `${p.name} ${p.price != null ? money(p.price) : ""}`).join("; ")}.` : "",
      hits.length ? `Produtos que combinam com a mensagem: ${hits.slice(0, 10).map((p) => `${p.code} ${p.name} ${p.price != null ? money(p.price) : ""} (${p.group})`).join("; ")}.` : "",
    ].filter(Boolean).join("\n");
  }

  // Resumo curto para a IA saber o que existe (nomes dos grupos e quantidades).
  function contextText() {
    if (!fresh()) return "";
    return `Catálogo de produtos: ${count()} produtos em ${data.groups.length} grupos (${data.groups.map((x) => `${x.name} ${itemsOf(x).length}`).join(", ")}).`;
  }

  function remove() { data = null; try { fs.unlinkSync(FILE); } catch {} }

  return { importFile, summary, findGroup, nextCode, freeCode, search, exists, addLocal, remove, groupNames: () => (fresh() ? data.groups.map((g) => g.name) : []), parseQuestion, answer, contextText, factsFor, TIPOS, loaded: () => !!data, _data: () => data };
}

const fmtPrice = (n) => (n == null ? "" : "R$ " + n.toFixed(2).replace(".", ","));

module.exports = { createCatalog, parseReport, readText, fmtPrice, norm };
