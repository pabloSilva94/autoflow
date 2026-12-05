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
  function nextCode(groupText) {
    const g = findGroup(groupText);
    if (!g) return null;
    const codes = itemsOf(g).map((p) => p.code).filter((c) => c > 0 && c < 99999);
    const used = usedCodes();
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

  function remove() { data = null; try { fs.unlinkSync(FILE); } catch {} }

  return { importFile, summary, findGroup, nextCode, search, exists, addLocal, remove, groupNames: () => (fresh() ? data.groups.map((g) => g.name) : []), loaded: () => !!data, _data: () => data };
}

const fmtPrice = (n) => (n == null ? "" : "R$ " + n.toFixed(2).replace(".", ","));

module.exports = { createCatalog, parseReport, readText, fmtPrice, norm };
