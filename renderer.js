const ACTIONS = {
  http: { label: 'Requisição HTTP', fields: [
    { k: 'method', l: 'Método (GET, POST...)', d: 'GET' },
    { k: 'url', l: 'URL', d: 'https://' },
    { k: 'headers', l: 'Headers (JSON)', d: '{}' },
    { k: 'body', l: 'Corpo', d: '', multi: true },
    { k: 'repeat', l: 'Repetições (vezes)', d: '1' }] },
  command: { label: 'Executar comando / script', fields: [
    { k: 'cmd', l: 'Comando (cmd)', d: 'echo olá', multi: true },
    { k: 'timeout', l: 'Timeout (segundos)', d: '300' },
    { k: 'repeat', l: 'Repetições (vezes)', d: '1' }] },
  delay: { label: 'Esperar', fields: [
    { k: 'seconds', l: 'Segundos', d: '5' },
    { k: 'repeat', l: 'Repetições (vezes)', d: '1' }] },
  write_file: { label: 'Escrever em arquivo', fields: [
    { k: 'path', l: 'Caminho do arquivo', d: 'C:\\temp\\saida.txt' },
    { k: 'content', l: 'Conteúdo', d: '{{last}}', multi: true },
    { k: 'append', l: 'Adicionar ao final? (sim/não)', d: 'sim' },
    { k: 'on_duplicate', l: 'Se o arquivo já existir? (sobrescrever / renomear / parar)', d: 'sobrescrever' },
    { k: 'repeat', l: 'Repetições (vezes)', d: '1' }] },
  open: { label: 'Abrir programa / arquivo / site', fields: [
    { k: 'target', l: 'Caminho ou URL', d: 'https://' },
    { k: 'repeat', l: 'Repetições (vezes)', d: '1' }] },
  message: { label: 'Mostrar mensagem', fields: [
    { k: 'title', l: 'Título', d: 'AutoFlow' },
    { k: 'text', l: 'Texto', d: '{{last}}', multi: true },
    { k: 'repeat', l: 'Repetições (vezes)', d: '1' }] },
  email: { label: 'Enviar e-mail (SMTP)', fields: [
    { k: 'host', l: 'Servidor SMTP', d: 'smtp.gmail.com' },
    { k: 'port', l: 'Porta (465 = SSL)', d: '465' },
    { k: 'user', l: 'Usuário', d: '' },
    { k: 'password', l: 'Senha / senha de app', d: '' },
    { k: 'to', l: 'Para', d: '' },
    { k: 'subject', l: 'Assunto', d: 'AutoFlow' },
    { k: 'body', l: 'Mensagem', d: '{{last}}', multi: true },
    { k: 'repeat', l: 'Repetições (vezes)', d: '1' }] },
  web_upload: { label: 'Página web: enviar arquivo (automático)', fields: [
    { k: 'url', l: 'Página (caminho do .html ou URL)', d: 'C:\\pasta\\pagina.html' },
    { k: 'input', l: 'Seletor CSS do campo de arquivo', d: 'input[type=file]' },
    { k: 'file', l: 'Arquivo a enviar (.json)', d: 'C:\\pasta\\dados.json' },
    { k: 'button', l: 'Seletor CSS do botão Enviar (opcional)', d: 'button' },
    { k: 'wait', l: 'Esperar resposta (segundos)', d: '3' },
    { k: 'show', l: 'Mostrar a janela? (sim/não)', d: 'não' },
    { k: 'repeat', l: 'Repetições (vezes)', d: '1' }] },
  http_upload: { label: 'Enviar arquivo via HTTP (multipart)', fields: [
    { k: 'url', l: 'URL de destino', d: 'https://' },
    { k: 'field', l: 'Nome do campo do arquivo', d: 'file' },
    { k: 'file', l: 'Arquivo a enviar', d: 'C:\\pasta\\dados.json' },
    { k: 'headers', l: 'Headers (JSON)', d: '{}' },
    { k: 'repeat', l: 'Repetições (vezes)', d: '1' }] },
  click_element: { label: 'Clicar no elemento (botão, campo, item)', capture: true, fields: [
    { k: 'programa', l: 'Programa (nome do processo, ex.: BitBarAdmin2)', d: '' },
    { k: 'janela', l: 'Título da janela (opcional; ajuda quando o programa tem várias)', d: '' },
    { k: 'nome', l: 'Nome do elemento (texto do botão/item; pode usar {{variável}})', d: '' },
    { k: 'tipo', l: 'Tipo do elemento (Button, Edit, ListItem...)', d: '' },
    { k: 'id', l: 'Código interno do elemento (se o programa informar)', d: '' },
    { k: 'kind', l: 'Tipo de clique (simples / duplo / direito)', d: 'simples' },
    { k: 'espera', l: 'Esperar o elemento aparecer por até (segundos)', d: '10' },
    { k: 'se_nao_achar', l: 'Se não achar pelo nome (usar a posição / parar)', d: 'usar a posição' },
    { k: 'pos', l: 'Posição gravada na janela (plano B — preenchido pela captura)', d: '' },
    { k: 'repeat', l: 'Repetições (vezes)', d: '1' }] },
  window: { label: 'Janela do programa (trazer para frente / abrir)', fields: [
    { k: 'programa', l: 'Programa (nome do processo, ex.: BitBarAdmin2)', d: '' },
    { k: 'caminho', l: 'Caminho do .exe (para abrir se estiver fechado)', d: '' },
    { k: 'janela', l: 'Título da janela (opcional)', d: '' },
    { k: 'estado', l: 'Janela (maximizar / normal)', d: 'maximizar' },
    { k: 'fechado', l: 'Se estiver fechado (abrir e esperar / abrir e parar / parar)', d: 'abrir e esperar' },
    { k: 'espera', l: 'Esperar a janela abrir por até (segundos)', d: '60' },
    { k: 'repeat', l: 'Repetições (vezes)', d: '1' }] },
  mouse_click: { label: 'Mouse: clicar na tela (posição fixa)', fields: [
    { k: 'x', l: 'Posição X', d: '500' },
    { k: 'y', l: 'Posição Y', d: '400' },
    { k: 'kind', l: 'Tipo (simples / duplo / direito)', d: 'simples' },
    { k: 'repeat', l: 'Repetições (vezes)', d: '1' }] },
  mouse_scroll: { label: 'Mouse: rolar a página', fields: [
    { k: 'x', l: 'Posição X (opcional)', d: '500' },
    { k: 'y', l: 'Posição Y (opcional)', d: '400' },
    { k: 'amount', l: 'Quantidade de rolagens (positivo = descer, negativo = subir)', d: '5' },
    { k: 'repeat', l: 'Repetições (vezes)', d: '1' }] },
  type_text: { label: 'Teclado: digitar texto', fields: [
    { k: 'text', l: 'Texto (ex.: caminho do arquivo)', d: 'C:\\pasta\\dados.json' },
    { k: 'enter', l: 'Apertar Enter no final? (sim/não)', d: 'sim' },
    { k: 'repeat', l: 'Repetições (vezes)', d: '1' }] },
  press_keys: { label: 'Teclado: pressionar teclas / atalhos', fields: [
    { k: 'keys', l: 'Teclas (ex.: Win+R  ou  Ctrl+Shift+Esc  ou  Win+R, Enter)', d: 'Win+R' },
    { k: 'repeat', l: 'Repetições (vezes)', d: '1' }] },
  mouse_pos: { label: 'Descobrir posição do mouse', fields: [
    { k: 'seconds', l: 'Segundos para posicionar o mouse', d: '5' },
    { k: 'repeat', l: 'Repetições (vezes)', d: '1' }] },
  set_var: { label: 'Definir variável', fields: [
    { k: 'name', l: 'Nome', d: 'minha_var' },
    { k: 'value', l: 'Valor', d: '{{last}}' },
    { k: 'repeat', l: 'Repetições (vezes)', d: '1' }] },
  whatsapp_file: { label: 'Enviar arquivo no WhatsApp', fields: [
    { k: 'file', l: 'Arquivo (caminho, ou pasta\\*.pdf para mandar o mais novo)', d: 'C:\\pasta\\*.pdf' },
    { k: 'caption', l: 'Mensagem junto (opcional)', d: '', multi: true },
    { k: 'to', l: 'Para (vazio = conversa que pediu o fluxo; ou número com DDI+DDD)', d: '' },
    { k: 'repeat', l: 'Repetições (vezes)', d: '1' }] },
  if_contains: { label: 'Parar se NÃO contiver texto', fields: [
    { k: 'text', l: 'Texto procurado na saída anterior', d: '' },
    { k: 'repeat', l: 'Repetições (vezes)', d: '1' }] }
};

const ACTION_GROUPS = [
  { label: 'Mouse e janelas', items: ['click_element', 'window', 'mouse_click', 'mouse_scroll', 'mouse_pos'] },
  { label: 'Teclado', items: ['type_text', 'press_keys'] },
  { label: 'Web e rede', items: ['http', 'http_upload', 'web_upload'] },
  { label: 'Arquivos e sistema', items: ['command', 'open', 'write_file'] },
  { label: 'Comunicação', items: ['message', 'email', 'whatsapp_file'] },
  { label: 'Lógica e controle', items: ['delay', 'set_var', 'if_contains'] }
];

const ACTION_META = {
  click_element: { icon: '🎯', desc: 'Clica num botão, campo ou item pelo nome, em qualquer tela ou resolução. Use 🎯 Capturar e aponte para o elemento (F8). Se o programa não informar o nome, usa a posição dentro da janela.' },
  window: { icon: '🪟', desc: 'Traz a janela de um programa para a frente (e maximiza), para os cliques sempre começarem igual. Se estiver fechado, pode abrir.' },
  mouse_click: { icon: '🖱️', desc: 'Move o cursor até a posição X/Y da tela e clica. Só funciona em telas iguais à sua: prefira "Clicar no elemento".' },
  mouse_scroll: { icon: '↕️', desc: 'Rola a página para cima ou para baixo usando a roda do mouse, opcionalmente numa posição X/Y.' },
  mouse_pos: { icon: '📍', desc: 'Espera alguns segundos para você posicionar o mouse e devolve as coordenadas X,Y. Útil para descobrir onde clicar.' },
  type_text: { icon: '⌨️', desc: 'Digita um texto como se você estivesse no teclado, com Enter opcional no final.' },
  press_keys: { icon: '🔣', desc: 'Aperta teclas ou atalhos, como Win+R, Ctrl+C ou uma sequência (Win+R, Enter).' },
  http: { icon: '🌐', desc: 'Faz uma requisição HTTP (GET, POST...) para uma URL e guarda a resposta em {{last}}.' },
  http_upload: { icon: '📤', desc: 'Envia um arquivo para uma URL via HTTP (multipart/form-data).' },
  web_upload: { icon: '🧭', desc: 'Abre uma página web em segundo plano, anexa um arquivo no campo de upload e clica em enviar automaticamente.' },
  command: { icon: '💻', desc: 'Executa um comando ou script no cmd do Windows e guarda a saída em {{last}}.' },
  open: { icon: '🚀', desc: 'Abre um programa, arquivo, pasta ou site no navegador padrão.' },
  write_file: { icon: '📝', desc: 'Grava (ou adiciona) um conteúdo em um arquivo, com opção para quando ele já existir.' },
  message: { icon: '💬', desc: 'Mostra uma janela de aviso na tela com título e texto.' },
  email: { icon: '✉️', desc: 'Envia um e-mail usando um servidor SMTP (ex.: Gmail com senha de app).' },
  whatsapp_file: { icon: '📎', desc: 'Manda um arquivo pelo WhatsApp conectado. Use pasta\\*.pdf para mandar o arquivo mais novo (ex.: a nota que o fluxo acabou de gerar).' },
  delay: { icon: '⏱️', desc: 'Pausa o fluxo por alguns segundos antes de seguir para a próxima ação.' },
  set_var: { icon: '📦', desc: 'Cria ou altera uma variável para usar depois com {{nome}}.' },
  if_contains: { icon: '🔀', desc: 'Encerra o fluxo se a saída da ação anterior não contiver o texto procurado.' }
};

const TRIGGERS = {
  manual: { label: 'Manual (só pelo botão)', hint: 'Só executa quando você clicar em "Executar agora".', ph: '' },
  interval: { label: 'A cada X segundos', hint: 'Exemplo: 60 = a cada minuto; 3600 = a cada hora.', ph: '60' },
  daily: { label: 'Todo dia nos horários', hint: 'Horários HH:MM separados por vírgula. Exemplo: 08:00, 18:30', ph: '08:00, 18:30' },
  once: { label: 'Uma única vez', hint: 'Formato AAAA-MM-DD HH:MM. Exemplo: 2026-12-01 09:00', ph: '2026-12-01 09:00' }
};

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

let flows = [];
let cur = null;
let editing = -1;
let zoomScale = 1;
let folders = [];        // [{ id, name, open }]
let selFolder = null;    // pasta "ativa": recebe os novos fluxos
let folderEditId = null; // null = criando pasta, id = renomeando

let simState = {
  running: false,
  paused: false,
  currentIndex: 0,
  timer: null
};

const runStates = new Map(); // id do fluxo -> { state: 'running' | 'paused', step }

const persist = () => window.api.saveFlows(flows);
const persistFolders = () => window.api.saveFolders(folders);
const flow = () => (cur !== null ? flows[cur] : null);

const TABS = { tabFlows: 'viewFlows', tabLogs: 'viewLogs', tabChat: 'viewChat', tabWa: 'viewWa' };
function showTab(tab) {
  for (const [t, v] of Object.entries(TABS)) {
    $(t).classList.toggle('active', t === tab);
    $(v).hidden = t !== tab;
  }
  if (tab === 'tabChat') { $('chatText').focus(); chatScroll(); }
}

// ---- Chat: testar o assistente aqui dentro (mesmo atendimento do WhatsApp) ----
// Formatação do WhatsApp: *negrito*, _itálico_, ~riscado~, ```código```.
const waFormat = (t) => esc(t)
  .replace(/```([\s\S]+?)```/g, '<code>$1</code>')
  .replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1<b>$2</b>')
  .replace(/(^|[\s(])_([^_\n]+)_/g, '$1<i>$2</i>')
  .replace(/(^|[\s(])~([^~\n]+)~/g, '$1<s>$2</s>');
const chatScroll = () => { const l = $('chatLog'); l.scrollTop = l.scrollHeight; };
let chatWaiting = 0;
function chatAdd(m) {
  const el = document.createElement('div');
  el.className = 'chat-msg ' + (m.from === 'me' ? 'me' : 'bot');
  let html = m.text ? `<div class="chat-text">${waFormat(m.text)}</div>` : '';
  if (m.image) html += `<img class="chat-img" src="${m.image}" alt="print da tela">`;
  if (m.file) html += `<button class="chat-file" data-file="${esc(m.file.path)}">📄 ${esc(m.file.name)} <small>${Math.max(1, Math.round(m.file.size / 1024))} KB · abrir</small></button>`;
  html += `<span class="chat-time">${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>`;
  el.innerHTML = html;
  $('chatLog').querySelector('.chat-typing')?.remove();
  $('chatLog').appendChild(el);
  if (chatWaiting > 0) chatTyping();
  chatScroll();
}
function chatTyping() {
  if ($('chatLog').querySelector('.chat-typing')) return;
  const t = document.createElement('div');
  t.className = 'chat-msg bot chat-typing';
  t.innerHTML = '<span></span><span></span><span></span>';
  $('chatLog').appendChild(t);
}
async function chatSend(text) {
  text = String(text || '').trim();
  if (!text) return;
  $('chatText').value = '';
  chatAdd({ from: 'me', text });
  chatWaiting++;
  chatTyping();
  chatScroll();
  try { await window.api.chatSend(text); }
  catch (e) { chatAdd({ from: 'bot', text: '❌ ' + e.message }); }
  finally {
    chatWaiting--;
    if (!chatWaiting) $('chatLog').querySelector('.chat-typing')?.remove();
  }
}
window.api.onChatMsg(chatAdd);
// 📎 Anexar .txt (cadastro em lote)
$('chatAttach').onclick = async () => {
  const f = await window.api.chatPick();
  if (!f) return;
  chatAdd({ from: 'me', text: '📎 ' + f.name });
  chatWaiting++;
  chatTyping();
  chatScroll();
  try { await window.api.chatFile(f.path); }
  catch (e) { chatAdd({ from: 'bot', text: '❌ ' + e.message }); }
  finally {
    chatWaiting--;
    if (!chatWaiting) $('chatLog').querySelector('.chat-typing')?.remove();
  }
};
$('chatSend').onclick = () => chatSend($('chatText').value);
$('chatText').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); chatSend($('chatText').value); } };
$('chatClear').onclick = () => { $('chatLog').innerHTML = ''; };
document.querySelector('.chat-chips').onclick = (e) => { const b = e.target.closest('[data-chat]'); if (b) chatSend(b.dataset.chat); };
$('chatLog').onclick = async (e) => {
  const f = e.target.closest('.chat-file');
  if (f) { const err = await window.api.chatOpen(f.dataset.file); if (err) alert('Não consegui abrir: ' + err); }
  const img = e.target.closest('.chat-img');
  if (img) img.classList.toggle('big');
};
for (const t of Object.keys(TABS)) $(t).onclick = () => showTab(t);

$('btnClearLog').onclick = () => { $('log').textContent = ''; };

function setZoom(newScale, clientX = null, clientY = null) {
  const container = $('canvas-container');
  const viewport = $('canvas-viewport');
  if (!container || !viewport) return;

  const clamped = Math.min(2, Math.max(0.35, Number(newScale.toFixed(2))));
  if (clamped === zoomScale) return;

  const rect = container.getBoundingClientRect();
  const mouseX = clientX !== null ? clientX - rect.left : rect.width / 2;
  const mouseY = clientY !== null ? clientY - rect.top : rect.height / 2;

  const worldX = (container.scrollLeft + mouseX) / zoomScale;
  const worldY = (container.scrollTop + mouseY) / zoomScale;

  zoomScale = clamped;
  viewport.style.transform = `scale(${zoomScale})`;
  container.style.backgroundSize = `${24 * zoomScale}px ${24 * zoomScale}px`;
  $('btnZoomReset').textContent = `${Math.round(zoomScale * 100)}%`;

  container.scrollLeft = worldX * zoomScale - mouseX;
  container.scrollTop = worldY * zoomScale - mouseY;
}

$('canvas-container').addEventListener('wheel', (e) => {
  e.preventDefault();
  const delta = e.deltaY < 0 ? 0.1 : -0.1;
  setZoom(zoomScale + delta, e.clientX, e.clientY);
}, { passive: false });

$('btnZoomIn').onclick = () => setZoom(zoomScale + 0.15);
$('btnZoomOut').onclick = () => setZoom(zoomScale - 0.15);
$('btnZoomReset').onclick = () => setZoom(1);

function startSimulation() {
  const f = flow();
  if (!f || !f.steps || f.steps.length === 0) {
    alert('Nenhuma ação no fluxo para simular.');
    return;
  }
  if (simState.paused) {
    simState.paused = false;
    simState.running = true;
    updateSimButtons();
    runSimStep();
    return;
  }
  if (simState.running) return;

  simState.running = true;
  simState.paused = false;
  simState.currentIndex = 0;
  updateSimButtons();
  runSimStep();
}

function pauseSimulation() {
  if (!simState.running) return;
  simState.running = false;
  simState.paused = true;
  if (simState.timer) { clearTimeout(simState.timer); simState.timer = null; }
  updateSimButtons();
}

function stopSimulation() {
  simState.running = false;
  simState.paused = false;
  simState.currentIndex = 0;
  if (simState.timer) { clearTimeout(simState.timer); simState.timer = null; }
  updateSimButtons();
  renderSteps();
}

function updateSimButtons() {
  $('btnSimStart').disabled = simState.running;
  $('btnSimPause').disabled = !simState.running;
  $('btnSimStop').disabled = !simState.running && !simState.paused;
}

function runSimStep() {
  const f = flow();
  if (!f || !simState.running) return;

  if (simState.currentIndex >= f.steps.length) {
    alert('Simulação concluída com sucesso!');
    stopSimulation();
    return;
  }

  highlightSimNodes();
  const st = f.steps[simState.currentIndex];
  const waitMs = (parseFloat(String((st.params && st.params.after) || '0').replace(',', '.')) || 0) * 1000;
  simState.timer = setTimeout(() => {
    if (!simState.running) return;
    simState.currentIndex++;
    runSimStep();
  }, 1500 + waitMs);
}

function highlightSimNodes() {
  const isActiveSim = simState.running || simState.paused;
  const nodeEls = document.querySelectorAll('.flow-node');
  nodeEls.forEach((el, i) => {
    el.classList.remove('sim-active', 'sim-waiting');
    if (isActiveSim) {
      if (i === simState.currentIndex) el.classList.add('sim-active');
      else if (i > simState.currentIndex) el.classList.add('sim-waiting');
    }
  });
}

$('btnSimStart').onclick = () => startSimulation();
$('btnSimPause').onclick = () => pauseSimulation();
$('btnSimStop').onclick = () => stopSimulation();

// ---------- Pastas ----------
const folderById = (id) => folders.find((x) => x.id === id) || null;

function flowLi(f, i, inFolder) {
  return `<li class="${inFolder ? 'in-folder ' : ''}${i === cur ? 'sel' : ''}" data-i="${i}" data-drop="${inFolder ? f.folderId : ''}" draggable="true">` +
    `<span class="dot ${f.enabled ? 'on' : ''}"></span><span class="li-name">${esc(f.name)}</span>` +
    (runStates.has(f.id) ? `<span class="run-badge" title="${runStates.get(f.id).state === 'paused' ? 'Pausado' : 'Executando'}">${runStates.get(f.id).state === 'paused' ? '⏸' : '▶'}</span>` : '') +
    `</li>`;
}

function renderList() {
  const byFolder = new Map(folders.map((fo) => [fo.id, []]));
  const loose = [];
  flows.forEach((f, i) => { (byFolder.get(f.folderId) || loose).push([f, i]); });

  let html = '';
  folders.forEach((fo) => {
    const items = byFolder.get(fo.id);
    html += `<li class="folder-li ${fo.id === selFolder ? 'sel-folder' : ''}" data-folder="${fo.id}" data-drop="${fo.id}">` +
      `<span class="caret">${fo.open ? '▾' : '▸'}</span><span class="f-ico">${fo.open ? '📂' : '📁'}</span>` +
      `<span class="li-name">${esc(fo.name)}</span><span class="f-count">${items.length}</span>` +
      `<span class="f-actions"><button type="button" class="mini" data-fa="rename" title="Renomear pasta">✎</button>` +
      `<button type="button" class="mini" data-fa="del" title="Excluir pasta">✕</button></span></li>`;
    if (fo.open) {
      if (!items.length) html += `<li class="list-empty" data-drop="${fo.id}">Pasta vazia — arraste fluxos para cá</li>`;
      else html += items.map(([f, i]) => flowLi(f, i, true)).join('');
    }
  });
  if (folders.length && loose.length) html += `<li class="list-sep" data-sep="1" data-drop="">Sem pasta</li>`;
  html += loose.map(([f, i]) => flowLi(f, i, false)).join('');
  $('list').innerHTML = html;
}

function fillFolderSelect(f) {
  $('flowFolder').innerHTML = '<option value="">📂 Sem pasta</option>' +
    folders.map((fo) => `<option value="${fo.id}">📁 ${esc(fo.name)}</option>`).join('');
  $('flowFolder').value = folderById(f.folderId) ? f.folderId : '';
}

function openFolderDialog(id) {
  folderEditId = id || null;
  const fo = id ? folderById(id) : null;
  $('folderTitle').textContent = fo ? 'Renomear pasta' : 'Nova pasta';
  $('folderName').value = fo ? fo.name : '';
  $('dlgFolder').showModal();
  $('folderName').focus();
  $('folderName').select();
}

function saveFolderDialog() {
  const name = $('folderName').value.trim();
  if (!name) { $('folderName').focus(); return; }
  if (folderEditId) {
    const fo = folderById(folderEditId);
    if (fo) fo.name = name;
  } else {
    const fo = { id: uid(), name, open: true };
    folders.push(fo);
    selFolder = fo.id;
  }
  persistFolders();
  $('dlgFolder').close();
  renderAll();
}

function deleteFolder(id) {
  const fo = folderById(id);
  if (!fo) return;
  const n = flows.filter((f) => f.folderId === id).length;
  const msg = n
    ? `Excluir a pasta "${fo.name}"?\n\nOs ${n} fluxo(s) dentro dela NÃO serão apagados: voltam para "Sem pasta".`
    : `Excluir a pasta "${fo.name}"?`;
  if (!confirm(msg)) return;
  flows.forEach((f) => { if (f.folderId === id) delete f.folderId; });
  folders = folders.filter((x) => x.id !== id);
  if (selFolder === id) selFolder = null;
  persist(); persistFolders(); renderAll();
}

function moveFlowToFolder(f, id) {
  if (id && folderById(id)) {
    f.folderId = id;
    const fo = folderById(id);
    if (!fo.open) { fo.open = true; persistFolders(); }
  } else {
    delete f.folderId;
  }
}

$('btnNewFolder').onclick = () => openFolderDialog(null);
$('folderCancel').onclick = () => $('dlgFolder').close();
$('folderOk').onclick = saveFolderDialog;
$('folderName').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); saveFolderDialog(); } };

// ---- Perguntas da IA: o que perguntar no WhatsApp para cada {{variável}} do fluxo ----
// Mesma regra do ia.js: {{nome}} usado nas ações e não criado antes por "Definir variável".
function flowInputs(f) {
  const defined = new Set(['last', 'now']);
  const inputs = [];
  for (const st of f.steps || []) {
    for (const [k, v] of Object.entries(st.params || {})) {
      if (k === 'password' || typeof v !== 'string') continue;
      for (const m of v.matchAll(/\{\{(\w+)\}\}/g)) {
        if (!defined.has(m[1]) && !inputs.includes(m[1])) inputs.push(m[1]);
      }
    }
    if (st.type === 'set_var' && st.params && st.params.name) defined.add(st.params.name);
  }
  return sortByOrder(inputs, f.ordemPerguntas);
}

// Ordem das perguntas escolhida na tela "Perguntas" (f.ordemPerguntas); as que não estão lá vêm depois, na ordem do fluxo.
function sortByOrder(inputs, order) {
  if (!Array.isArray(order) || !order.length) return inputs;
  const pos = (k) => (order.includes(k) ? order.indexOf(k) : order.length + inputs.indexOf(k));
  return [...inputs].sort((a, b) => pos(a) - pos(b));
}

function openAskDialog() {
  const f = flow();
  if (!f) return;
  const inputs = flowInputs(f);
  const qs = f.perguntas || {};
  $('askList').innerHTML = inputs.length
    ? inputs.map((n) => {
        const q = qs[n] || {};
        // Sugestão com catálogo importado: {{grupo}} = grupos do catálogo, {{codigo}} = próximo código.
        const fonte = q.fonte !== undefined ? q.fonte : !catalogInfo ? '' : /^grupo/i.test(n) ? 'grupos' : /^(cod|codigo|código)/i.test(n) ? 'codigo_livre' : '';
        const opt = (v, l) => `<option value="${v}" ${fonte === v ? 'selected' : ''}>${l}</option>`;
        return `<div class="ask-row" data-var="${esc(n)}">
          <div class="ask-var">{{${esc(n)}}}
            <div class="ask-move"><button type="button" data-move="-1" title="Perguntar antes">▲</button><button type="button" data-move="1" title="Perguntar depois">▼</button></div>
          </div>
          <select data-k="fonte" title="De onde vem o valor">
            ${opt('', 'Perguntar no chat')}${opt('grupos', '📦 Escolher um grupo do catálogo')}${opt('codigo_livre', '📦 Primeiro código livre do grupo (automático)')}${opt('proximo_codigo', '📦 Próximo código depois do último (automático)')}
          </select>
          <input data-k="texto" value="${esc(q.texto || '')}" placeholder="Pergunta. Ex.: Qual é o ${esc(n)}?">
          <input data-k="opcoes" value="${esc(q.opcoes || '')}" placeholder="Opções (opcional), separadas por vírgula. Ex.: Bebidas, Lanches">
        </div>`;
      }).join('')
    : '<div class="ask-empty">Este fluxo ainda não usa nenhuma variável. Coloque <b>{{nome}}</b> nas ações (ex.: Digitar texto <b>{{produto}}</b>) e ela aparece aqui para você escrever a pergunta.</div>';
  $('askResumo').checked = !!f.iaResumo;
  const sync = () => $('askList').querySelectorAll('.ask-row').forEach((row) => {
    const fo = row.querySelector('[data-k="fonte"]').value;
    row.querySelector('[data-k="texto"]').hidden = fo === 'proximo_codigo' || fo === 'codigo_livre';
    row.querySelector('[data-k="opcoes"]').hidden = !!fo;
  });
  $('askList').onchange = sync;
  // ▲▼: muda a ordem em que o chat faz as perguntas.
  $('askList').onclick = (e) => {
    const b = e.target.closest('[data-move]');
    if (!b) return;
    const row = b.closest('.ask-row');
    if (b.dataset.move === '-1' && row.previousElementSibling) row.parentNode.insertBefore(row, row.previousElementSibling);
    if (b.dataset.move === '1' && row.nextElementSibling) row.parentNode.insertBefore(row.nextElementSibling, row);
  };
  sync();
  $('askCatHint').hidden = !!catalogInfo;
  $('dlgAsk').showModal();
}

function saveAskDialog() {
  const f = flow();
  if (!f) return;
  const perguntas = {};
  $('askList').querySelectorAll('.ask-row').forEach((row) => {
    const texto = row.querySelector('[data-k="texto"]').value.trim();
    const opcoes = row.querySelector('[data-k="opcoes"]').value.trim();
    const fonte = row.querySelector('[data-k="fonte"]').value;
    if (texto || opcoes || fonte) perguntas[row.dataset.var] = { texto, opcoes, fonte };
  });
  // Mantém perguntas de variáveis que sumiram do fluxo (caso a ação volte depois).
  const keep = Object.fromEntries(Object.entries(f.perguntas || {}).filter(([k]) => !flowInputs(f).includes(k)));
  f.perguntas = { ...keep, ...perguntas };
  f.ordemPerguntas = [...$('askList').querySelectorAll('.ask-row')].map((row) => row.dataset.var);
  f.iaResumo = $('askResumo').checked;
  persist();
  $('dlgAsk').close();
}

$('btnAsk').onclick = openAskDialog;
$('askCancel').onclick = () => $('dlgAsk').close();
$('askOk').onclick = saveAskDialog;

$('flowFolder').onchange = () => {
  const f = flow();
  if (!f) return;
  const id = $('flowFolder').value;
  moveFlowToFolder(f, id);
  selFolder = id || null;
  persist(); renderList();
};

// Arrastar fluxo para uma pasta (ou para "Sem pasta" / área vazia da lista)
let dragFlowIdx = null;
const clearDropMarks = () => {
  $('list').classList.remove('drop-root');
  $('list').querySelectorAll('.drop-over').forEach((el) => el.classList.remove('drop-over'));
};
const dropTarget = (e) => { const t = e.target.closest('li[data-drop]'); return t ? t.dataset.drop : ''; };

$('list').addEventListener('dragstart', (e) => {
  const li = e.target.closest('li[data-i]');
  if (!li) return;
  dragFlowIdx = +li.dataset.i;
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', String(dragFlowIdx));
});
$('list').addEventListener('dragend', () => { dragFlowIdx = null; clearDropMarks(); });
$('list').addEventListener('dragover', (e) => {
  if (dragFlowIdx === null) return;
  e.preventDefault();
  clearDropMarks();
  const id = dropTarget(e);
  const head = id ? $('list').querySelector(`li.folder-li[data-folder="${id}"]`) : null;
  if (head) head.classList.add('drop-over'); else $('list').classList.add('drop-root');
});
$('list').addEventListener('drop', (e) => {
  if (dragFlowIdx === null) return;
  e.preventDefault();
  const f = flows[dragFlowIdx];
  const id = dropTarget(e);
  clearDropMarks();
  dragFlowIdx = null;
  if (!f) return;
  moveFlowToFolder(f, id);
  persist(); renderAll();
});

function renderEditor() {
  const f = flow();
  $('empty').hidden = !!f;
  $('editor').hidden = !f;
  if (!f) return;
  $('name').value = f.name;
  $('enabled').checked = f.enabled;
  fillFolderSelect(f);
  $('trigType').value = f.trigger.type;
  $('trigValue').value = f.trigger.value;
  updateTriggerUI();
  renderSteps();
  updateRunButtons();
}

// Botões da execução real (o "Executar agora"), para o fluxo selecionado.
function updateRunButtons() {
  const f = flow();
  const st = f ? runStates.get(f.id) : null;
  $('btnRun').disabled = !!st;
  $('btnRun').textContent = !st ? '▶ Executar agora' : st.state === 'paused' ? '⏸ Pausado' : '● Executando...';
  $('btnRunPause').disabled = !st;
  $('btnRunPause').textContent = st && st.state === 'paused' ? '▶ Retomar' : '⏸ Pausar';
  $('btnRunStop').disabled = !st;
}

function updateTriggerUI() {
  const t = TRIGGERS[$('trigType').value];
  $('trigHint').textContent = t.hint;
  $('trigValue').placeholder = t.ph;
  $('trigValue').disabled = $('trigType').value === 'manual';
}

$('btnExport').onclick = async () => {
  const f = flow();
  if (!f) { alert('Selecione um fluxo para exportar.'); return; }
  try { const { folderId, ...portable } = f; await window.api.exportFlow(portable); } catch (e) { alert('Erro ao exportar: ' + e.message); }
};

$('btnImport').onclick = async () => {
  try {
    const imported = await window.api.importFlow();
    if (imported) {
      if (!imported.name || !Array.isArray(imported.steps)) {
        alert('O arquivo selecionado não é um fluxo válido do AutoFlow.');
        return;
      }
      imported.id = uid();
      if (folderById(selFolder)) imported.folderId = selFolder; else delete imported.folderId;
      flows.push(imported);
      cur = flows.length - 1;
      stopSimulation();
      ensureStepCoords(flow());
      persist();
      renderAll();
    }
  } catch (e) { alert('Erro ao importar: ' + e.message); }
};

function ensureStepCoords(f) {
  if (!f || !f.steps) return;
  let changed = false;
  f.steps.forEach((s, i) => {
    if (typeof s.x !== 'number' || isNaN(s.x)) {
      const prev = i > 0 ? f.steps[i - 1] : null;
      s.x = prev && typeof prev.x === 'number' ? prev.x + 340 : 80;
      changed = true;
    }
    if (typeof s.y !== 'number' || isNaN(s.y)) {
      const prev = i > 0 ? f.steps[i - 1] : null;
      s.y = prev && typeof prev.y === 'number' ? prev.y : 80;
      changed = true;
    }
  });
  if (changed) persist();
}

function updateSvgConnections(f) {
  const svgContainer = $('canvas-svg');
  if (!svgContainer) return;
  ensureStepCoords(f);
  let svgHtml = '';
  f.steps.forEach((s, i) => {
    if (i < f.steps.length - 1) {
      const nextS = f.steps[i + 1];
      const x1 = s.x + 130, y1 = s.y + 90, x2 = nextS.x + 130, y2 = nextS.y;
      const pathData = `M ${x1} ${y1} C ${x1} ${y1 + 40}, ${x2} ${y2 - 40}, ${x2} ${y2}`;
      svgHtml += `<path d="${pathData}" stroke="#4c6fff" stroke-width="2.5" fill="none" stroke-dasharray="4,4" opacity="0.7"/>`;
    }
  });
  svgContainer.innerHTML = svgHtml;
}

function renderSteps() {
  const f = flow();
  const nodesContainer = $('nodes-canvas');

  if (!f || !f.steps.length) {
    nodesContainer.innerHTML = '<div class="canvas-empty">Nenhuma ação ainda. Clique em "+ Adicionar ação".</div>';
    const svgContainer = $('canvas-svg');
    if (svgContainer) svgContainer.innerHTML = '';
    return;
  }

  ensureStepCoords(f);
  let nodesHtml = '';
  
  f.steps.forEach((s, i) => {
    const sum = Object.entries(s.params || {}).filter(([k]) => k !== 'password' && k !== 'after' && k !== 'pos' && k !== 'se_nao_achar' && k !== 'espera')
      .map(([, v]) => String(v).replace(/\s+/g, ' ').slice(0, 30)).join(' | ');
    
    const actionLabel = ACTIONS[s.type] ? ACTIONS[s.type].label : s.type;
    const customTitle = (s.title || '').trim();
    const repeatVal = parseInt(s.params && s.params.repeat) || 1;
    const repeatText = repeatVal > 1 ? ` (x${repeatVal})` : '';
    const waitVal = parseFloat(String((s.params && s.params.after) || '0').replace(',', '.')) || 0;
    const waitText = waitVal > 0 ? ` ⏱${waitVal}s` : '';
    const titleText = (customTitle ? customTitle : actionLabel) + repeatText + waitText;

    nodesHtml += `
      <div class="flow-node" data-index="${i}">
        <div class="node-handle in"></div>
        <div class="node-header">
          <div class="node-icon">${i + 1}</div>
          <div class="node-title" title="${esc(titleText)}">${esc(titleText)}</div>
        </div>
        <div class="node-body" title="${esc(sum)}">${esc(sum || actionLabel)}</div>
        <div class="node-footer">
          <button data-a="edit" data-i="${i}">Editar</button>
          <button data-a="dup" data-i="${i}">Duplicar</button>
          <button data-a="up" data-i="${i}">↑</button>
          <button data-a="down" data-i="${i}">↓</button>
          <button data-a="del" data-i="${i}" class="danger">✕</button>
        </div>
        <div class="node-handle out"></div>
      </div>
    `;
  });

  nodesContainer.innerHTML = nodesHtml;

  nodesContainer.querySelectorAll('.flow-node').forEach((el) => {
    const st = f.steps[+el.dataset.index];
    el.style.left = `${st.x}px`;
    el.style.top = `${st.y}px`;
  });

  highlightSimNodes();
  updateSvgConnections(f);
}

function openStep(i) {
  editing = i;
  const s = i >= 0 ? flow().steps[i] : null;
  const titleInput = $('stepTitle');
  if (titleInput) titleInput.value = (s && s.title) ? s.title : '';
  $('stepType').value = s ? s.type : 'http';
  buildFields($('stepType').value, s ? s.params : null);
  $('dlg').showModal();
}

$('stepType').onchange = () => {
  const s = editing >= 0 ? flow().steps[editing] : null;
  buildFields($('stepType').value, s && s.type === $('stepType').value ? s.params : null);
};

$('dlgCancel').onclick = () => $('dlg').close();

$('dlgOk').onclick = () => {
  const titleEl = $('stepTitle');
  const title = titleEl ? titleEl.value.trim() : '';
  const params = {};
  $('fields').querySelectorAll('[data-k]').forEach((el) => { params[el.dataset.k] = el.value; });
  
  const f = flow();
  const step = { type: $('stepType').value, title, params };
  
  if (editing >= 0) {
    const existing = f.steps[editing];
    step.x = typeof existing.x === 'number' ? existing.x : 80;
    step.y = typeof existing.y === 'number' ? existing.y : 80;
    f.steps[editing] = step;
  } else {
    const lastStep = f.steps.length > 0 ? f.steps[f.steps.length - 1] : null;
    step.x = lastStep && typeof lastStep.x === 'number' ? lastStep.x + 340 : 80;
    step.y = lastStep && typeof lastStep.y === 'number' ? lastStep.y : 80;
    f.steps.push(step);
  }
  persist(); 
  renderSteps();
  $('dlg').close();
};

function renderAll() { 
  if (flow()) ensureStepCoords(flow());
  renderList(); 
  renderEditor(); 
}

$('btnNew').onclick = () => {
  stopSimulation();
  const target = folderById(selFolder);
  if (target && !target.open) { target.open = true; persistFolders(); }
  flows.push({ id: uid(), name: `Fluxo ${flows.length + 1}`, folderId: target ? target.id : undefined, enabled: false, trigger: { type: 'manual', value: '' }, steps: [] });
  cur = flows.length - 1;
  persist(); renderAll();
};
$('list').onclick = (e) => {
  const head = e.target.closest('li.folder-li');
  if (head) {
    const fo = folderById(head.dataset.folder);
    if (!fo) return;
    const act = e.target.closest('[data-fa]');
    if (act && act.dataset.fa === 'rename') { openFolderDialog(fo.id); return; }
    if (act && act.dataset.fa === 'del') { deleteFolder(fo.id); return; }
    fo.open = !fo.open;
    selFolder = fo.id;
    persistFolders(); renderList();
    return;
  }
  if (e.target.closest('li[data-sep]')) { selFolder = null; renderList(); return; }
  const li = e.target.closest('li[data-i]');
  if (li) {
    stopSimulation();
    cur = +li.dataset.i;
    selFolder = folderById(flow().folderId) ? flow().folderId : null;
    renderAll();
  }
};
$('btnDel').onclick = () => {
  const f = flow();
  if (f && confirm(`Excluir o fluxo "${f.name}"?`)) { stopSimulation(); flows.splice(cur, 1); cur = null; persist(); renderAll(); }
};
$('btnRun').onclick = () => { const f = flow(); if (f) window.api.runFlow(f.id); };
$('btnRunPause').onclick = () => {
  const f = flow();
  const st = f && runStates.get(f.id);
  if (st) window.api.pauseFlow(f.id, st.state !== 'paused');
};
$('btnRunStop').onclick = () => { const f = flow(); if (f && runStates.has(f.id)) window.api.stopFlow(f.id); };
window.api.onRunState(({ id, state, step }) => {
  if (state === 'idle') runStates.delete(id); else runStates.set(id, { state, step });
  updateRunButtons();
  renderList();
});

$('name').oninput = () => { flow().name = $('name').value || 'Sem nome'; persist(); renderList(); };
$('enabled').onchange = () => { flow().enabled = $('enabled').checked; persist(); renderList(); };
$('trigType').onchange = () => {
  flow().trigger.type = $('trigType').value;
  flow().trigger.value = TRIGGERS[$('trigType').value].ph;
  $('trigValue').value = flow().trigger.value;
  updateTriggerUI(); persist();
};
$('trigValue').oninput = () => { flow().trigger.value = $('trigValue').value; persist(); };

$('nodes-canvas').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const i = +b.dataset.i, f = flow(), a = b.dataset.a;
  
  if (a === 'edit') openStep(i);
  if (a === 'dup') {
    const source = f.steps[i];
    const clonedStep = JSON.parse(JSON.stringify(source));
    clonedStep.x = (typeof source.x === 'number' ? source.x : 80) + 340;
    clonedStep.y = typeof source.y === 'number' ? source.y : 80;
    f.steps.splice(i + 1, 0, clonedStep);
  }
  if (a === 'del') f.steps.splice(i, 1);
  if (a === 'up' && i > 0) [f.steps[i - 1], f.steps[i]] = [f.steps[i], f.steps[i - 1]];
  if (a === 'down' && i < f.steps.length - 1) [f.steps[i + 1], f.steps[i]] = [f.steps[i], f.steps[i + 1]];
  
  if (a !== 'edit') { persist(); renderSteps(); }
};
$('btnAdd').onclick = () => openStep(-1);

let draggingNodeIndex = null;
let dragStartX = 0, dragStartY = 0, nodeStartX = 0, nodeStartY = 0;
let isPanning = false, panStartX = 0, panStartY = 0, panStartScrollLeft = 0, panStartScrollTop = 0;

$('canvas-container').addEventListener('mousedown', (e) => {
  if (e.target.closest('.zoom-controls')) return;
  const nodeEl = e.target.closest('.flow-node');
  if (nodeEl) {
    if (e.target.tagName === 'BUTTON' || e.target.closest('button')) return;
    draggingNodeIndex = +nodeEl.dataset.index;
    const f = flow();
    const s = f.steps[draggingNodeIndex];
    dragStartX = e.clientX; dragStartY = e.clientY;
    nodeStartX = typeof s.x === 'number' ? s.x : 80;
    nodeStartY = typeof s.y === 'number' ? s.y : 80;
    nodeEl.style.zIndex = 1000;
    e.stopPropagation();
    return;
  }
  isPanning = true;
  panStartX = e.clientX; panStartY = e.clientY;
  panStartScrollLeft = $('canvas-container').scrollLeft;
  panStartScrollTop = $('canvas-container').scrollTop;
});

document.addEventListener('mousemove', (e) => {
  if (draggingNodeIndex !== null) {
    const f = flow();
    if (!f) return;
    const s = f.steps[draggingNodeIndex];
    const dx = (e.clientX - dragStartX) / zoomScale;
    const dy = (e.clientY - dragStartY) / zoomScale;
    s.x = Math.max(10, Math.round(nodeStartX + dx));
    s.y = Math.max(10, Math.round(nodeStartY + dy));
    const nodeEl = document.querySelector(`.flow-node[data-index="${draggingNodeIndex}"]`);
    if (nodeEl) { nodeEl.style.left = `${s.x}px`; nodeEl.style.top = `${s.y}px`; }
    updateSvgConnections(f);
    return;
  }
  if (isPanning) {
    const container = $('canvas-container');
    container.scrollLeft = panStartScrollLeft - (e.clientX - panStartX);
    container.scrollTop = panStartScrollTop - (e.clientY - panStartY);
  }
});

document.addEventListener('mouseup', () => {
  if (draggingNodeIndex !== null) {
    const nodeEl = document.querySelector(`.flow-node[data-index="${draggingNodeIndex}"]`);
    if (nodeEl) nodeEl.style.zIndex = '';
    draggingNodeIndex = null;
    persist();
    updateSvgConnections(flow());
  }
  isPanning = false;
});

const WAIT_FIELD = { k: 'after', l: 'Aguardar depois de executar (segundos)', d: '0' };

const shortName = (k) => {
  const l = ACTIONS[k].label.replace(/^(Mouse|Teclado):\s*/i, '');
  return l.charAt(0).toUpperCase() + l.slice(1);
};

function typeItemHtml(k) {
  const m = ACTION_META[k] || {};
  return `<button type="button" class="type-item" data-type="${k}">` +
    `<span class="type-ico">${m.icon || '⚙️'}</span>` +
    `<span class="type-name">${esc(shortName(k))}</span>` +
    `<span class="tip" data-tip="${esc(m.desc || ACTIONS[k].label)}">?</span></button>`;
}

function buildTypePicker() {
  const known = new Set(ACTION_GROUPS.flatMap((g) => g.items));
  const groups = ACTION_GROUPS.map((g) => ({ label: g.label, items: g.items.filter((k) => ACTIONS[k]) }));
  const rest = Object.keys(ACTIONS).filter((k) => !known.has(k));
  if (rest.length) groups.push({ label: 'Outros', items: rest });
  let opts = '';
  let panel = '';
  groups.forEach((g) => {
    if (!g.items.length) return;
    opts += `<optgroup label="${esc(g.label)}">` +
      g.items.map((k) => `<option value="${k}">${esc(ACTIONS[k].label)}</option>`).join('') + '</optgroup>';
    panel += `<div class="type-group">${esc(g.label)}</div>` + g.items.map(typeItemHtml).join('');
  });
  $('stepType').innerHTML = opts;
  $('typePanel').innerHTML = panel;
}

function syncTypePicker(type) {
  const m = ACTION_META[type] || {};
  $('typeBtn').innerHTML =
    `<span class="type-ico">${m.icon || '⚙️'}</span>` +
    `<span class="type-name">${esc(shortName(type))}</span>` +
    `<span class="tip" data-tip="${esc(m.desc || ACTIONS[type].label)}">?</span>` +
    '<span class="type-caret">▾</span>';
  $('typePanel').querySelectorAll('.type-item').forEach((b) => b.classList.toggle('sel', b.dataset.type === type));
  $('typePanel').hidden = true;
}

$('typeBtn').onclick = (e) => {
  if (e.target.closest('.tip')) return;
  $('typePanel').hidden = !$('typePanel').hidden;
};
$('typePanel').addEventListener('click', (e) => {
  if (e.target.closest('.tip')) return;
  const b = e.target.closest('.type-item');
  if (!b) return;
  $('stepType').value = b.dataset.type;
  $('stepType').onchange();
  $('tipBox').hidden = true;
});

// Balão de ajuda do "?" (fica dentro do <dialog> para aparecer acima dele)
$('dlg').addEventListener('mouseover', (e) => {
  const t = e.target.closest('.tip');
  if (!t) return;
  const box = $('tipBox');
  box.textContent = t.dataset.tip;
  box.hidden = false;
  const r = t.getBoundingClientRect();
  box.style.left = Math.max(8, Math.min(r.right - box.offsetWidth, window.innerWidth - box.offsetWidth - 8)) + 'px';
  let top = r.bottom + 8;
  if (top + box.offsetHeight > window.innerHeight - 8) top = r.top - box.offsetHeight - 8;
  box.style.top = Math.max(8, top) + 'px';
});
$('dlg').addEventListener('mouseout', (e) => { if (e.target.closest('.tip')) $('tipBox').hidden = true; });
$('dlg').addEventListener('close', () => { $('tipBox').hidden = true; });

function buildFields(type, saved) {
  syncTypePicker(type);
  const fields = [...ACTIONS[type].fields, WAIT_FIELD];
  const cap = ACTIONS[type].capture
    ? '<div class="cap-box"><button type="button" id="capBtn" class="primary">🎯 Capturar elemento</button><span id="capInfo">Clique, vá até o programa, aponte o mouse para o botão e aperte <b>F8</b>.</span></div>'
    : '';
  $('fields').innerHTML = cap + fields.map((fd) => {
    const val = saved && saved[fd.k] !== undefined ? saved[fd.k] : fd.d;
    const input = fd.multi ? `<textarea data-k="${fd.k}">${esc(val)}</textarea>` : `<input data-k="${fd.k}" value="${esc(val)}">`;
    return `<label>${esc(fd.l)}${input}</label>`;
  }).join('');
  renderGuide(type);
  if (ACTIONS[type].capture) $('capBtn').onclick = captureElement;
}

const EL_TYPE_PT = { Button: 'Botão', Edit: 'Campo', MenuItem: 'Menu', ListItem: 'Item', DataItem: 'Item', TabItem: 'Aba', CheckBox: 'Caixa', RadioButton: 'Opção', ComboBox: 'Lista', Hyperlink: 'Link', TreeItem: 'Item', Text: 'Texto' };
// 🎯 Capturar: o AutoFlow minimiza, você aponta para o elemento no programa e aperta F8.
async function captureElement() {
  const info = $('capInfo');
  info.textContent = 'Aponte o mouse para o elemento e aperte F8 (Esc cancela)...';
  const r = await window.api.uiaCapture();
  if (!r) { info.textContent = 'Captura cancelada.'; return; }
  if (r.error) { info.textContent = '❌ ' + r.error; return; }
  for (const [k, v] of Object.entries(r.step)) {
    const el = $('fields').querySelector(`[data-k="${k}"]`);
    if (el && k !== 'kind' && k !== 'espera' && k !== 'se_nao_achar') el.value = v;
  }
  const i = r.info;
  const alvo = i.name ? `"${i.name}"` : i.aid ? `#${i.aid}` : '';
  info.innerHTML = !i.proc
    ? '⚠ Não achei nenhuma janela nesse ponto. Tente de novo.'
    : alvo
      ? `✅ ${esc(EL_TYPE_PT[i.type] || i.type || 'elemento')} ${esc(alvo)} em <b>${esc(i.proc)}</b> (${esc(i.title || 'sem título')}).`
      : `⚠ <b>${esc(i.proc)}</b> não informa o nome deste ponto: vai clicar pela posição dentro da janela (plano B). Funciona se a janela tiver o mesmo layout, mesmo com outro tamanho ou lugar.`;
}

const KEY_GUIDE = [
  ['Atalhos do Windows', [
    ['Win+R', 'Abre o Executar'], ['Win+E', 'Explorador de Arquivos'], ['Win+D', 'Área de trabalho'],
    ['Win+I', 'Configurações'], ['Win+S', 'Pesquisa'], ['Alt+Tab', 'Alterna janelas'],
    ['Alt+F4', 'Fecha janela'], ['Ctrl+Shift+Esc', 'Gerenciador de Tarefas'], ['Win+Shift+S', 'Captura de tela']]],
  ['Edição', [
    ['Ctrl+A', 'Selecionar tudo'], ['Ctrl+C', 'Copiar'], ['Ctrl+X', 'Recortar'], ['Ctrl+V', 'Colar'],
    ['Ctrl+Z', 'Desfazer'], ['Ctrl+Y', 'Refazer'], ['Ctrl+S', 'Salvar'], ['Ctrl+F', 'Localizar']]],
  ['Navegador', [
    ['Ctrl+T', 'Nova aba'], ['Ctrl+W', 'Fecha aba'], ['Ctrl+L', 'Barra de endereço'],
    ['F5', 'Recarregar'], ['Ctrl+Shift+T', 'Reabre aba fechada'], ['Ctrl+Tab', 'Próxima aba'], ['F12', 'DevTools']]],
  ['Teclas simples', [
    ['Enter', 'Confirmar'], ['Tab', 'Próximo campo'], ['Esc', 'Cancelar'], ['Space', 'Espaço'],
    ['Backspace', 'Apagar esq'], ['Delete', 'Apagar dir'], ['Home', 'Início'], ['End', 'Fim'],
    ['PageUp', 'Pág acima'], ['PageDown', 'Pág abaixo'], ['Up', 'Seta cima'], ['Down', 'Seta baixo'],
    ['Left', 'Seta esq'], ['Right', 'Seta dir'], ['PrintScreen', 'Print Screen']]],
  ['Exemplos de sequência', [
    ['Win+R, Enter', 'Executar e confirmar'], ['Ctrl+A, Ctrl+C', 'Selecionar e copiar']]]
];

function renderGuide(type) {
  const g = $('guide');
  if (type !== 'press_keys') { g.hidden = true; g.innerHTML = ''; return; }
  g.hidden = false;
  g.innerHTML =
    '<b>Guia de teclas</b><small>Clique em um exemplo para usar (Shift+clique adiciona à sequência).</small>' +
    KEY_GUIDE.map(([title, items]) =>
      `<div class="gt">${esc(title)}</div><div class="chips">` +
      items.map(([k, d]) => `<button type="button" class="chip" data-key="${esc(k)}" title="${esc(d)}"><b>${esc(k)}</b><span>${esc(d)}</span></button>`).join('') +
      '</div>').join('');
}

$('guide').onclick = (e) => {
  const b = e.target.closest('.chip');
  if (!b) return;
  const input = $('fields').querySelector('[data-k="keys"]');
  if (!input) return;
  input.value = e.shiftKey && input.value.trim() ? input.value.trim() + ', ' + b.dataset.key : b.dataset.key;
};

$('btnRec').onclick = () => {
  if (!flow()) return;
  window.api.recStart({ pauses: $('recPauses').checked });
};
window.api.onRecDone((steps) => {
  const f = flow();
  if (f && steps.length) { 
    steps.forEach((step) => {
      const last = f.steps.length > 0 ? f.steps[f.steps.length - 1] : null;
      step.x = last && typeof last.x === 'number' ? last.x + 340 : 80;
      step.y = last && typeof last.y === 'number' ? last.y : 80;
    });
    f.steps.push(...steps); 
    persist(); 
    renderSteps(); 
  }
});

// ---------- WhatsApp ----------
const WA_LABEL = {
  off: 'Desconectado',
  connecting: 'Conectando...',
  qr: 'Aguardando leitura do QR code',
  connected: 'Conectado',
};
let waFormLoaded = false;
function renderWa(s) {
  if (!s) return;
  $('waStatus').textContent = WA_LABEL[s.status] + (s.status === 'connected' && s.me ? ` (+${s.me})` : '');
  $('waStatus').dataset.status = s.status;
  $('tabWa').classList.toggle('wa-on', s.status === 'connected');
  $('waQrBox').hidden = s.status !== 'qr' || !s.qr;
  if (s.qr) $('waQr').src = s.qr;
  $('waHowTo').hidden = s.status !== 'qr';
  $('waHint').textContent = s.status === 'connected'
    ? 'Pronto! Mande /comandos para ver a lista dos seus fluxos.'
    : s.status === 'qr' ? 'Escaneie o QR code com o WhatsApp do número que vai ser o robô.'
    : s.status === 'connecting' ? 'Conectando ao WhatsApp...'
    : 'Conecte o AutoFlow ao WhatsApp para executar seus fluxos por mensagem.';
  $('waConnect').hidden = s.status !== 'off';
  $('waOff').hidden = s.status === 'off';
  $('waLogout').hidden = s.status !== 'connected';
  if (!waFormLoaded) {
    waFormLoaded = true;
    $('waSelf').checked = s.config.allowSelf;
    $('waWatch').checked = s.config.watchDialogs !== false;
    $('waAllowed').value = s.config.allowed.join('\n');
  }
  const folders = s.config.fileFolders || [];
  $('waFolders').innerHTML = folders.length
    ? folders.map((f, i) => `<div class="wa-folder"><span title="${esc(f)}">📁 ${esc(f)}</span><button class="mini" data-rm-folder="${i}">Remover</button></div>`).join('')
    : '<small>Nenhuma pasta liberada ainda.</small>';
}
// ---- Catálogo de produtos (relatório exportado do sistema) ----
let catalogInfo = null;
function renderCatalog(s) {
  catalogInfo = s;
  $('catStatus').textContent = s ? `${s.products} produtos` : 'Nenhum';
  $('catStatus').dataset.status = s ? 'connected' : 'off';
  $('catReload').hidden = $('catRemove').hidden = !s;
  $('catInfo').innerHTML = !s ? '' :
    `Arquivo: <b>${esc(s.source)}</b><br>Importado em ${new Date(s.importedAt).toLocaleString('pt-BR')}` +
    (s.extras ? ` · ${s.extras} produto(s) criado(s) pelo robô desde então` : '') +
    '<br><small>Se você exportar o relatório de novo no mesmo lugar, o AutoFlow relê sozinho.</small>';
  $('catGroups').innerHTML = !s ? '' :
    '<table><thead><tr><th>Grupo</th><th>Produtos</th><th>Próximo código</th></tr></thead><tbody>' +
    s.groups.map((g) => `<tr><td>${esc(g.name)}</td><td>${g.count}</td><td><b>${g.next ?? ''}</b></td></tr>`).join('') + '</tbody></table>';
}
const catDo = async (fn) => {
  const r = await fn();
  if (r && r.error) alert('Catálogo: ' + r.error);
  if (r && r.ok) renderCatalog(r.summary);
};
$('catImport').onclick = () => catDo(window.api.catalogImport);
$('catReload').onclick = () => catDo(window.api.catalogReload);
$('catRemove').onclick = async () => { if (confirm('Remover o catálogo do AutoFlow? (o arquivo original não é apagado)')) renderCatalog(await window.api.catalogRemove()); };

$('waAddFolder').onclick = async () => {
  const picked = await window.api.waPickFolder();
  if (!picked || !picked.length) return;
  const s = await window.api.waGet();
  renderWa(await window.api.waConfig({ ...s.config, fileFolders: [...(s.config.fileFolders || []), ...picked] }));
};
$('waFolders').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-rm-folder]');
  if (!b) return;
  const s = await window.api.waGet();
  const list = (s.config.fileFolders || []).filter((_, i) => i !== parseInt(b.dataset.rmFolder, 10));
  renderWa(await window.api.waConfig({ ...s.config, fileFolders: list }));
});
$('waConnect').onclick = async () => renderWa(await window.api.waConnect());
$('waOff').onclick = async () => renderWa(await window.api.waDisconnect(false));
$('waLogout').onclick = async () => {
  if (confirm('Desconectar este aparelho do WhatsApp? Para usar de novo será preciso escanear o QR code.')) {
    renderWa(await window.api.waDisconnect(true));
  }
};
$('waSave').onclick = async () => {
  const s = await window.api.waGet();
  const allowed = $('waAllowed').value.split(/[\n,;]+/).map((x) => x.replace(/\D/g, '')).filter(Boolean);
  const bad = allowed.filter((n) => n.length < 10);
  if (bad.length) { alert('Confira estes números (use DDI + DDD + número, ex.: 5511999998888):\n' + bad.join('\n')); return; }
  const r = await window.api.waConfig({ ...s.config, allowSelf: $('waSelf').checked, allowed });
  $('waAllowed').value = r.config.allowed.join('\n');
  renderWa(r);
  alert('Salvo!');
};
$('waWatch').onchange = async () => {
  const s = await window.api.waGet();
  renderWa(await window.api.waConfig({ ...s.config, watchDialogs: $('waWatch').checked }));
};
window.api.onWaState(renderWa);

// ---------- Assistente com IA ----------
const IA_LABEL = { off: 'Desligada', baixando: 'Baixando modelo...', carregando: 'Carregando...', pronta: 'Pronta', erro: 'Erro' };
const gb = (n) => (n / 1e9).toFixed(2).replace('.', ',') + ' GB';
let iaState = null;
function renderIa(s) {
  if (!s) return;
  iaState = s;
  const cur = s.models.find((m) => m.id === s.config.model) || s.models[0];
  let label = IA_LABEL[s.status] || s.status;
  if (s.status === 'off') label = !cur.installed ? 'Modelo não baixado' : s.config.enabled ? 'Carrega na primeira mensagem' : 'Desligada';
  if (s.status === 'pronta' && s.gpu) label += s.gpu === 'cpu' || s.gpu === false ? ' (processador)' : ` (placa de vídeo: ${s.gpu})`;
  $('iaStatus').textContent = label;
  $('iaStatus').dataset.status = s.status === 'pronta' ? 'connected' : s.status === 'erro' ? 'error' : ['baixando', 'carregando'].includes(s.status) ? 'connecting' : 'off';
  $('iaStatus').title = s.error || '';
  $('chatIa').textContent = '🧠 ' + label;
  $('chatIa').dataset.status = $('iaStatus').dataset.status;
  $('chatIa').title = s.error || '';
  const busy = !!s.download;
  $('iaModels').innerHTML = s.models.map((m) => `
    <label class="ia-model${m.id === s.config.model ? ' sel' : ''}">
      <input type="radio" name="iaModel" value="${m.id}" ${m.id === s.config.model ? 'checked' : ''} ${busy ? 'disabled' : ''}>
      <span class="ia-model-info"><b>${esc(m.name)}</b> <span class="muted">${gb(m.size)}</span><br><small>${esc(m.desc)}</small></span>
      ${m.installed
        ? `<span class="ia-ok">✓ Baixado</span><button class="mini" data-ia-remove="${m.id}" ${busy ? 'disabled' : ''}>Apagar</button>`
        : `<button class="mini primary" data-ia-download="${m.id}" ${busy ? 'disabled' : ''}>Baixar</button>`}
    </label>`).join('');
  $('iaProgress').hidden = !busy;
  if (busy) {
    const pct = s.download.total ? Math.min(100, (s.download.done / s.download.total) * 100) : 0;
    $('iaBar').style.width = pct.toFixed(1) + '%';
    $('iaProgText').textContent = `${pct.toFixed(0)}%  ${gb(s.download.done)} de ${gb(s.download.total)}`;
  }
  $('iaOn').checked = s.config.enabled;
  $('iaConfirm').checked = s.config.confirm;
  $('iaOn').disabled = !cur.installed;
  $('iaTestBtn').disabled = !cur.installed || busy;
}
$('iaModels').addEventListener('click', async (e) => {
  const dl = e.target.closest('[data-ia-download]');
  const rm = e.target.closest('[data-ia-remove]');
  if (dl) {
    e.preventDefault();
    const m = iaState.models.find((x) => x.id === dl.dataset.iaDownload);
    if (!confirm(`Baixar o modelo "${m.name}" (${gb(m.size)})?\n\nO download é feito uma vez só, direto do Hugging Face. Depois a IA funciona sem internet.`)) return;
    renderIa(await window.api.iaDownload(m.id));
  } else if (rm) {
    e.preventDefault();
    if (!confirm('Apagar este modelo do computador? Para usar de novo será preciso baixar outra vez.')) return;
    renderIa(await window.api.iaRemove(rm.dataset.iaRemove));
  }
});
$('iaModels').addEventListener('change', async (e) => {
  if (e.target.name !== 'iaModel') return;
  renderIa(await window.api.iaConfig({ ...iaState.config, model: e.target.value }));
});
$('iaCancel').onclick = async () => renderIa(await window.api.iaCancel());
$('iaOn').onchange = async () => renderIa(await window.api.iaConfig({ ...iaState.config, enabled: $('iaOn').checked }));
$('iaConfirm').onchange = async () => renderIa(await window.api.iaConfig({ ...iaState.config, confirm: $('iaConfirm').checked }));
function explainIa(r) {
  const f = r.fluxo ? flows[r.fluxo - 1] : null;
  const fname = f ? `"${f.name}"` : '';
  const vals = Object.entries(r.valores || {}).map(([k, v]) => `${k} = ${v}`).join(', ');
  const what = {
    rodar: `Rodaria o fluxo ${r.fluxo}. ${fname}${vals ? ` com ${vals}` : ''}` + (r.faltando.length ? `\nPerguntaria: ${r.faltando.join(', ')}` : ''),
    listar: 'Listaria os seus fluxos (/comandos)',
    status: 'Mostraria o que está rodando (/status)',
    pausar: `Pausaria ${f ? fname : 'os fluxos em execução'}`,
    retomar: `Retomaria ${f ? fname : 'os fluxos pausados'}`,
    parar: `Pararia ${f ? fname : 'os fluxos em execução'}`,
    print: 'Mandaria um print da tela (/print)',
    tela: 'Procuraria mensagens abertas na tela (/tela)',
    clicar: `Clicaria no botão "${r.botao}"`,
    ignorar: 'Ignoraria a mensagem da tela',
    enviar_pdf: `Procuraria um PDF${r.arquivo ? ` com "${r.arquivo}"` : ' (o mais recente)'} nas pastas liberadas e mandaria`,
    conversa: `Responderia: ${r.resposta}`,
    nao_entendi: 'Não entendeu: responderia pedindo para usar /comandos',
  }[r.acao] || r.acao;
  return `${what}\n\nCerteza: ${r.certeza}  ·  ${(r.ms / 1000).toFixed(1)}s`;
}
async function testIa() {
  const text = $('iaTestText').value.trim();
  if (!text) return;
  $('iaTestOut').hidden = false;
  $('iaTestOut').textContent = 'Pensando...';
  $('iaTestBtn').disabled = true;
  try {
    const res = await window.api.iaTest(text);
    $('iaTestOut').textContent = res.ok ? explainIa(res.r) : 'Erro: ' + res.error;
  } finally {
    $('iaTestBtn').disabled = false;
  }
}
$('iaTestBtn').onclick = testIa;
$('iaTestText').addEventListener('keydown', (e) => { if (e.key === 'Enter') testIa(); });
window.api.onIaState(renderIa);

window.api.onLog((msg) => {
  const el = $('log');
  el.textContent += msg + '\n';
  el.scrollTop = el.scrollHeight;
});
$('autostart').onchange = () => window.api.setAutostart($('autostart').checked);

(async function init() {
  $('trigType').innerHTML = Object.entries(TRIGGERS).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('');
  buildTypePicker();
  $('trigType').addEventListener('change', updateTriggerUI);
  flows = await window.api.getFlows();
  folders = (await window.api.getFolders()) || [];
  $('autostart').checked = await window.api.getAutostart();
  for (const s of (await window.api.getRunStates()) || []) runStates.set(s.id, s);
  renderWa(await window.api.waGet());
  renderIa(await window.api.iaGet());
  renderCatalog(await window.api.catalogGet());
  if (flows.length) { cur = 0; ensureStepCoords(flows[cur]); if (folderById(flows[cur].folderId)) selFolder = flows[cur].folderId; }
  renderAll();
})();