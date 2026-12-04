// ---- Busca de arquivos PDF para enviar pelo WhatsApp ----
// Só procura dentro das pastas que o usuário autorizou na tela do AutoFlow.

const path = require("path");
const fs = require("fs");

const MAX_FILES = 5000;   // limite de arquivos olhados por busca
const MAX_DEPTH = 4;      // subpastas
const MAX_SIZE = 100 * 1024 * 1024; // 100 MB

const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
// Palavras que não ajudam a achar o arquivo ("me manda o pdf da nota" → "nota").
const STOP = new Set(("me manda mande envia envie enviar mandar passa passe quero preciso pode por favor pf pfv " +
  "o a os as um uma uns umas de da do das dos em no na nos nas pra pro para com e ai aí " +
  "pdf pdfs arquivo arquivos documento documentos doc file ultimo ultima mais recente novo nova agora hoje aquele aquela esse essa este esta").split(" "));

function terms(query) {
  return norm(query).split(/[^a-z0-9]+/).filter((w) => w && !STOP.has(w));
}

function walk(dir, depth, out) {
  if (out.length >= MAX_FILES || depth > MAX_DEPTH) return;
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (out.length >= MAX_FILES) return;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!e.name.startsWith(".") && !/^(node_modules|\$recycle\.bin)$/i.test(e.name)) walk(full, depth + 1, out);
    } else if (e.isFile() && /\.pdf$/i.test(e.name)) {
      try {
        const st = fs.statSync(full);
        out.push({ path: full, name: e.name, size: st.size, mtime: st.mtimeMs, rel: path.relative(dir, full) });
      } catch {}
    }
  }
}

// Devolve os PDFs que combinam com a busca, do melhor para o pior (empate: mais recente primeiro).
// Sem palavras na busca → os mais recentes.
function searchPdfs(folders, query) {
  const all = [];
  for (const f of folders || []) {
    walk(f, 0, all);
  }
  const t = terms(query);
  const scored = all.map((f) => {
    const hay = norm(path.relative(path.parse(f.path).root, f.path));
    const name = norm(f.name);
    let score = 0;
    for (const w of t) {
      if (name.includes(w)) score += 2;
      else if (hay.includes(w)) score += 1;            // está no nome de uma pasta
      else if (w.length >= 5 && name.includes(w.slice(0, -1))) score += 1; // plural/singular
    }
    return { ...f, score, full: t.length > 0 && t.every((w) => name.includes(w) || hay.includes(w)) };
  });
  const list = t.length ? scored.filter((f) => f.score > 0) : scored;
  list.sort((a, b) => b.score - a.score || b.mtime - a.mtime);
  return { terms: t, results: list };
}

// Escolhe o que fazer: um só arquivo claro → enviar; vários → perguntar.
// latest: o pedido fala em "último"/"mais recente" → manda o mais novo entre os melhores.
function pick(found, latest) {
  const r = found.results;
  if (!r.length) return { kind: "none" };
  if (latest) {
    const top = r.filter((x) => x.score === r[0].score).sort((a, b) => b.mtime - a.mtime);
    return { kind: "one", file: top[0] };
  }
  if (!found.terms.length) return { kind: "choose", list: r.slice(0, 5) }; // "me manda um pdf" → mostra os mais recentes
  const best = r[0];
  const ties = r.filter((x) => x.score === best.score);
  if (best.full && ties.length === 1) return { kind: "one", file: best };
  return { kind: "choose", list: r.slice(0, 5) };
}

// Arquivo de uma ação de fluxo: caminho exato, uma pasta (o arquivo mais novo dela)
// ou um padrão como C:\Notas\*.pdf (o mais novo que combina).
function resolveFile(spec) {
  const s = String(spec || "").trim().replace(/^"(.*)"$/, "$1");
  if (!s) throw new Error("diga qual arquivo enviar");
  const newest = (dir, test, what) => {
    let list;
    try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { throw new Error(`não achei a pasta ${dir}`); }
    const found = list.filter((e) => e.isFile() && test(e.name)).map((e) => {
      const p = path.join(dir, e.name);
      const st = fs.statSync(p);
      return { path: p, name: e.name, size: st.size, mtime: st.mtimeMs };
    }).sort((a, b) => b.mtime - a.mtime);
    if (!found.length) throw new Error(`nenhum arquivo ${what} em ${dir}`);
    return found[0];
  };
  if (/[*?]/.test(path.basename(s))) {
    const re = new RegExp("^" + path.basename(s).replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "$", "i");
    return newest(path.dirname(s), (n) => re.test(n), `com o nome ${path.basename(s)}`);
  }
  let st;
  try { st = fs.statSync(s); } catch { throw new Error(`não achei o arquivo ${s}`); }
  if (st.isDirectory()) return newest(s, () => true, "");
  return { path: s, name: path.basename(s), size: st.size, mtime: st.mtimeMs };
}

const MIME = {
  pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif",
  txt: "text/plain", csv: "text/csv", xml: "application/xml", json: "application/json", zip: "application/zip",
  doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};
const mimeOf = (name) => MIME[path.extname(name).slice(1).toLowerCase()] || "application/octet-stream";

const fmtSize = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1).replace(".", ",") + " MB" : Math.max(1, Math.round(n / 1e3)) + " KB");
const fmtDate = (ms) => new Date(ms).toLocaleDateString("pt-BR");

const wantsLatest = (q) => /(^|[^a-z])(ultim[oa]|mais recente|mais novo|mais nova)([^a-z]|$)/.test(norm(q));

module.exports = { searchPdfs, pick, wantsLatest, resolveFile, mimeOf, terms, fmtSize, fmtDate, MAX_SIZE };
