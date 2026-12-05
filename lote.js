// Cadastro em lote: um arquivo .txt com uma linha por produto.
// Linha 1 = nomes das colunas (as {{variáveis}} do fluxo); da linha 2 em diante, um produto por linha.
// Colunas separadas por ponto e vírgula (;) — também aceita TAB (colado do Excel) e barra (|).

const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

// Nomes alternativos que a pessoa pode usar no cabeçalho.
const ALIAS = { valor: "preco", price: "preco", precos: "preco", produto: "nome", descricao: "nome", titulo: "nome", grupos: "grupo", categoria: "grupo", sub: "subgrupo", "sub grupo": "subgrupo", "sub-grupo": "subgrupo", codigo: "codigo", cod: "codigo" };

// Texto do arquivo: UTF-8 (Bloco de Notas novo) ou ANSI/Latin-1 (Bloco de Notas antigo, Excel).
function decode(buf) {
  if (typeof buf === "string") return buf.replace(/^﻿/, "");
  const b = Buffer.from(buf);
  if (b[0] === 0xff && b[1] === 0xfe) return b.slice(2).toString("utf16le");
  const u = b.toString("utf8").replace(/^﻿/, "");
  return u.includes("�") ? b.toString("latin1") : u;
}

function splitter(header) {
  if (header.includes("\t")) return "\t";
  if (header.includes(";")) return ";";
  if (header.includes("|")) return "|";
  if (header.includes(",")) return ",";
  return null;
}

// Modelo para mandar para a pessoa preencher.
function template(cols) {
  return cols.join(";") + "\r\n";
}

// cols: as variáveis que o arquivo deve trazer (na ordem das perguntas).
// Retorna { cols, rows: [{ line, values: {var: valor} }], erro }.
function parse(buf, cols) {
  const lines = decode(buf).split(/\r?\n/);
  let i = 0;
  while (i < lines.length && !lines[i].trim()) i++;
  if (i >= lines.length) return { erro: "o arquivo está vazio" };
  const header = lines[i];
  const sep = splitter(header);
  const want = new Map(cols.map((c) => [norm(c), c]));
  const names = (sep ? header.split(sep) : [header]).map((h) => {
    const n = norm(h);
    return want.get(n) || want.get(ALIAS[n]) || null;
  });
  const faltam = cols.filter((c) => !names.includes(c));
  if (!sep || faltam.length) {
    return { erro: `a primeira linha precisa ter as colunas *${cols.join(";")}*` + (faltam.length && sep ? ` (faltou: ${faltam.join(", ")})` : "") };
  }
  const rows = [];
  for (let j = i + 1; j < lines.length; j++) {
    const raw = lines[j];
    if (!raw.trim() || /^\s*#/.test(raw)) continue;
    const parts = raw.split(sep);
    const values = {};
    names.forEach((n, k) => { if (n) values[n] = String(parts[k] || "").trim().replace(/^"(.*)"$/, "$1").trim(); });
    if (Object.values(values).every((v) => !v)) continue;
    rows.push({ line: j + 1, values });
  }
  if (!rows.length) return { erro: "não achei nenhum produto a partir da linha 2" };
  return { cols, rows };
}

// "12", "12,5", "R$ 1.234,50", "12.50" → "12,50" (ou null se não for número).
function money(v) {
  let s = String(v || "").replace(/[R$\s]/gi, "");
  if (!s) return null;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  const n = Number(s);
  if (!isFinite(n) || n < 0) return null;
  return n.toFixed(2).replace(".", ",");
}

module.exports = { parse, template, money, decode };
