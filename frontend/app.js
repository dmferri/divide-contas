// ─────────────────────────────────────────────────────────────────────────────
// Estado global
// ─────────────────────────────────────────────────────────────────────────────
const E = {
  eventoAtivoId: null,
  eventoAtivo: null,
  despesas: [],
  modoDivisao: 'igual',
  despesaEditandoId: null,   // null = modo criar, número = modo editar
};

const SIMBOLOS = { BRL: 'R$', USD: '$', EUR: '€' };
const LABELS_STATUS = { aberto: 'Aberto', fechado: 'Fechado', quitado: 'Quitado', arquivado: 'Arquivado' };

const fmt = (v, moeda) => `${SIMBOLOS[moeda] || moeda} ${Number(v).toFixed(2).replace('.', ',')}`;
const fmtData = iso => { if (!iso) return ''; const [a,m,d] = iso.slice(0,10).split('-'); return `${d}/${m}/${a}`; };
const esc = str => { const d = document.createElement('div'); d.textContent = str; return d.innerHTML; };
const ini = n => n.trim().slice(0,2).toUpperCase();

// ─────────────────────────────────────────────────────────────────────────────
// API
// ─────────────────────────────────────────────────────────────────────────────
const api = {
  async get(url) { const r = await fetch(url); return r.json(); },
  async post(url, body) { const r = await fetch(url, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body) }); return { ok:r.ok, data:await r.json() }; },
  async put(url, body) { const r = await fetch(url, { method:'PUT', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body) }); return { ok:r.ok, data:await r.json() }; },
  async del(url) { const r = await fetch(url, { method:'DELETE' }); return { ok: r.ok || r.status===204, data: r.status===204 ? null : await r.json().catch(()=>null) }; },

  listarEventos: () => api.get('/api/eventos'),
  criarEvento: b => api.post('/api/eventos', b),
  obterEvento: id => api.get(`/api/eventos/${id}`),
  editarEvento: (id, b) => api.put(`/api/eventos/${id}`, b),
  alterarStatus: (id, status) => api.put(`/api/eventos/${id}/status`, {status}),
  excluirEvento: id => api.del(`/api/eventos/${id}`),

  adicionarParticipante: (eid, nome) => api.post(`/api/eventos/${eid}/participantes`, {nome}),
  editarParticipante: (pid, nome) => api.put(`/api/participantes/${pid}`, {nome}),
  excluirParticipante: pid => api.del(`/api/participantes/${pid}`),
  atribuirGrupo: (pid, grupo_id) => api.put(`/api/participantes/${pid}/grupo`, {grupo_id}),

  criarGrupo: (eid, nome) => api.post(`/api/eventos/${eid}/grupos`, {nome}),
  editarGrupo: (gid, nome) => api.put(`/api/grupos/${gid}`, {nome}),
  excluirGrupo: gid => api.del(`/api/grupos/${gid}`),

  listarDespesas: eid => api.get(`/api/eventos/${eid}/despesas`),
  criarDespesa: (eid, b) => api.post(`/api/eventos/${eid}/despesas`, b),
  editarDespesa: (did, b) => api.put(`/api/despesas/${did}`, b),
  excluirDespesa: did => api.del(`/api/despesas/${did}`),

  listarPagamentos: eid => api.get(`/api/eventos/${eid}/pagamentos`),
  registrarPagamento: (eid, b) => api.post(`/api/eventos/${eid}/pagamentos`, b),
  excluirPagamento: pid => api.del(`/api/pagamentos/${pid}`),

  relatorio: eid => api.get(`/api/eventos/${eid}/relatorio`),
};

// ─────────────────────────────────────────────────────────────────────────────
// Init
// ─────────────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  carregarEventos();
  configurarListeners();
});

// ─────────────────────────────────────────────────────────────────────────────
// Sidebar
// ─────────────────────────────────────────────────────────────────────────────
async function carregarEventos() {
  const { ativos, arquivados } = await api.listarEventos();
  renderizarListaEventos(ativos, arquivados);
}

function renderizarListaEventos(ativos, arquivados) {
  const cont = document.getElementById('lista-eventos');
  cont.innerHTML = '';
  if (!ativos.length) {
    cont.innerHTML = '<p class="vazio-mensagem" style="font-size:12.5px">Nenhum evento ainda.</p>';
  }
  ativos.forEach(ev => cont.appendChild(itemEvento(ev)));

  // arquivados
  const listaArq = document.getElementById('lista-arquivados');
  const badge = document.getElementById('badge-count-arquivados');
  badge.textContent = arquivados.length;
  listaArq.innerHTML = '';
  arquivados.forEach(ev => listaArq.appendChild(itemEvento(ev)));
}

function itemEvento(ev) {
  const div = document.createElement('div');
  div.className = 'item-evento' + (ev.id === E.eventoAtivoId ? ' ativo' : '');
  div.innerHTML = `
    <div class="item-evento-info">
      <div class="item-evento-titulo">${esc(ev.titulo)}</div>
      <div class="item-evento-meta">${SIMBOLOS[ev.moeda]||ev.moeda} · ${fmtData(ev.criado_em)}</div>
    </div>
    <span class="badge-status-sidebar ${ev.status}">${LABELS_STATUS[ev.status]||ev.status}</span>
  `;
  div.addEventListener('click', () => selecionarEvento(ev.id));
  return div;
}

document.getElementById('btn-toggle-arquivados').addEventListener('click', () => {
  const lista = document.getElementById('lista-arquivados');
  const icon = document.getElementById('toggle-icon-arquivados');
  const aberto = !lista.classList.contains('oculto');
  lista.classList.toggle('oculto', aberto);
  icon.classList.toggle('aberto', !aberto);
});

// ─────────────────────────────────────────────────────────────────────────────
// Selecionar evento
// ─────────────────────────────────────────────────────────────────────────────
async function selecionarEvento(id) {
  E.eventoAtivoId = id;
  E.eventoAtivo = await api.obterEvento(id);
  E.despesas = await api.listarDespesas(id);
  E.despesaEditandoId = null;

  document.getElementById('estado-vazio').classList.add('oculto');
  document.getElementById('evento-ativo').classList.remove('oculto');

  await carregarEventos();
  renderizarHeader();
  renderizarParticipantes();
  renderizarGrupos();
  prepararFormDespesa();
  prepararFormPagamento();
  renderizarDespesas();
  ativarTab('participantes');
}

// ─────────────────────────────────────────────────────────────────────────────
// Header do evento
// ─────────────────────────────────────────────────────────────────────────────
function renderizarHeader() {
  const ev = E.eventoAtivo;
  document.getElementById('evento-titulo').textContent = ev.titulo;
  document.getElementById('evento-meta').textContent =
    `${ev.participantes.length} participante(s) · ${ev.moeda}`;

  const status = ev.status;
  const badge = document.getElementById('badge-status');
  badge.textContent = LABELS_STATUS[status] || status;
  badge.className = `badge-status ${status}`;

  const btnToggle = document.getElementById('btn-toggle-status');
  const btnArq = document.getElementById('btn-arquivar');
  const encerrado = status !== 'aberto';

  if (status === 'aberto') {
    btnToggle.textContent = 'Fechar lançamentos';
    btnToggle.classList.remove('oculto');
  } else if (status === 'fechado') {
    btnToggle.textContent = 'Reabrir lançamentos';
    btnToggle.classList.remove('oculto');
  } else if (status === 'quitado') {
    btnToggle.textContent = 'Reabrir lançamentos';
    btnToggle.classList.remove('oculto');
  } else if (status === 'arquivado') {
    btnToggle.textContent = 'Desarquivar';
    btnToggle.classList.remove('oculto');
  }

  btnArq.classList.toggle('oculto', status !== 'quitado');

  // bloqueios visuais nas abas
  const abaAberta = status === 'aberto';
  document.getElementById('card-form-despesa').classList.toggle('oculto', !abaAberta);
  document.getElementById('aviso-despesas-encerrado').classList.toggle('oculto', abaAberta);
  document.getElementById('form-add-participante').classList.toggle('oculto', !abaAberta);
  document.getElementById('aviso-part-encerrado').classList.toggle('oculto', abaAberta);
  document.getElementById('form-add-grupo').classList.toggle('oculto', !abaAberta);
  document.getElementById('aviso-grupo-encerrado').classList.toggle('oculto', abaAberta);

  // formulário de pagamento só aparece quando evento está fechado ou quitado
  const podePagar = status === 'fechado' || status === 'quitado';
  document.getElementById('card-registrar-pagamento').classList.toggle('oculto', !podePagar);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tabs
// ─────────────────────────────────────────────────────────────────────────────
function ativarTab(nome) {
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('ativa', t.dataset.tab === nome));
  document.querySelectorAll('.tab-conteudo').forEach(c => c.classList.toggle('oculto', c.id !== `tab-${nome}`));
  if (nome === 'relatorio') carregarRelatorio();
}

// ─────────────────────────────────────────────────────────────────────────────
// Participantes
// ─────────────────────────────────────────────────────────────────────────────
function renderizarParticipantes() {
  const lista = document.getElementById('lista-participantes');
  const encerrado = E.eventoAtivo.status !== 'aberto';
  const grupos = E.eventoAtivo.grupos || [];
  lista.innerHTML = '';

  for (const p of E.eventoAtivo.participantes) {
    const li = document.createElement('li');
    li.dataset.pid = p.id;
    const opcs = `<option value="">sem grupo</option>` +
      grupos.map(g => `<option value="${g.id}" ${g.id===p.grupo_id?'selected':''}>${esc(g.nome)}</option>`).join('');

    li.innerHTML = `
      <span class="avatar-inicial">${ini(p.nome)}</span>
      <span class="participante-nome-exibicao">${esc(p.nome)}</span>
      <span class="participante-nome-edicao">
        <input type="text" class="input-editar-p" value="${esc(p.nome)}">
        <button class="btn-secundario btn-pequeno btn-salvar-p">Salvar</button>
        <button class="btn-secundario btn-pequeno btn-cancelar-p">Cancelar</button>
      </span>
      ${grupos.length ? `<select class="select-grupo-participante ${p.grupo_id?'com-grupo':''}" ${encerrado?'disabled':''}>${opcs}</select>` : ''}
      ${encerrado ? '' : `<span class="participante-acoes">
        <button class="btn-editar-participante">editar</button>
        <button class="btn-remover-participante">remover</button>
      </span>`}
    `;
    lista.appendChild(li);
  }

  lista.querySelectorAll('.select-grupo-participante').forEach(sel => {
    sel.addEventListener('change', async () => {
      const pid = Number(sel.closest('li').dataset.pid);
      const gid = sel.value ? Number(sel.value) : null;
      const { ok, data } = await api.atribuirGrupo(pid, gid);
      if (!ok) { alert(data.erro); return; }
      E.eventoAtivo = await api.obterEvento(E.eventoAtivoId);
      renderizarParticipantes(); renderizarGrupos();
    });
  });

  if (encerrado) return;

  lista.querySelectorAll('.btn-editar-participante').forEach(btn => {
    btn.addEventListener('click', () => {
      const li = btn.closest('li');
      li.querySelector('.participante-nome-exibicao').style.display = 'none';
      li.querySelector('.participante-acoes').style.display = 'none';
      li.querySelector('.participante-nome-edicao').style.display = 'flex';
    });
  });
  lista.querySelectorAll('.btn-cancelar-p').forEach(btn => {
    btn.addEventListener('click', () => {
      const li = btn.closest('li');
      li.querySelector('.participante-nome-exibicao').style.display = '';
      li.querySelector('.participante-acoes').style.display = '';
      li.querySelector('.participante-nome-edicao').style.display = 'none';
    });
  });
  lista.querySelectorAll('.btn-salvar-p').forEach(btn => {
    btn.addEventListener('click', async () => {
      const li = btn.closest('li');
      const pid = Number(li.dataset.pid);
      const nome = li.querySelector('.input-editar-p').value.trim();
      if (!nome) return;
      const { ok, data } = await api.editarParticipante(pid, nome);
      if (!ok) { alert(data.erro); return; }
      E.eventoAtivo = await api.obterEvento(E.eventoAtivoId);
      renderizarParticipantes(); renderizarGrupos(); prepararFormDespesa();
    });
  });
  lista.querySelectorAll('.btn-remover-participante').forEach(btn => {
    btn.addEventListener('click', async () => {
      const li = btn.closest('li');
      const pid = Number(li.dataset.pid);
      const nome = li.querySelector('.participante-nome-exibicao').textContent;
      if (!confirm(`Remover ${nome}?`)) return;
      const { ok, data } = await api.excluirParticipante(pid);
      if (!ok) { alert(data.erro); return; }
      E.eventoAtivo = await api.obterEvento(E.eventoAtivoId);
      renderizarParticipantes(); renderizarGrupos(); prepararFormDespesa();
    });
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Grupos
// ─────────────────────────────────────────────────────────────────────────────
function renderizarGrupos() {
  const lista = document.getElementById('lista-grupos');
  const encerrado = E.eventoAtivo.status !== 'aberto';
  const grupos = E.eventoAtivo.grupos || [];
  const participantes = E.eventoAtivo.participantes;

  if (!grupos.length) {
    lista.innerHTML = '<p class="vazio-mensagem" style="font-size:12.5px;text-align:left">Nenhum grupo ainda — grupos são opcionais.</p>';
    return;
  }

  lista.innerHTML = grupos.map(g => {
    const membros = participantes.filter(p => p.grupo_id === g.id).map(p => p.nome);
    return `<li class="item-grupo" data-gid="${g.id}">
      <span class="item-grupo-icone">G</span>
      <span class="item-grupo-nome">${esc(g.nome)}</span>
      <span class="item-grupo-membros">${membros.length ? membros.map(esc).join(', ') : 'sem membros'}</span>
      ${encerrado ? '' : `<span class="participante-acoes">
        <button class="btn-renomear-grupo">renomear</button>
        <button class="btn-remover-grupo">remover</button>
      </span>`}
    </li>`;
  }).join('');

  if (encerrado) return;

  lista.querySelectorAll('.btn-renomear-grupo').forEach(btn => {
    btn.addEventListener('click', async () => {
      const li = btn.closest('li');
      const gid = Number(li.dataset.gid);
      const atual = li.querySelector('.item-grupo-nome').textContent;
      const novo = prompt('Novo nome:', atual);
      if (!novo?.trim()) return;
      const { ok, data } = await api.editarGrupo(gid, novo.trim());
      if (!ok) { alert(data.erro); return; }
      E.eventoAtivo = await api.obterEvento(E.eventoAtivoId);
      renderizarGrupos(); renderizarParticipantes();
    });
  });
  lista.querySelectorAll('.btn-remover-grupo').forEach(btn => {
    btn.addEventListener('click', async () => {
      const li = btn.closest('li');
      const gid = Number(li.dataset.gid);
      const nome = li.querySelector('.item-grupo-nome').textContent;
      if (!confirm(`Remover grupo "${nome}"? Os participantes não serão excluídos.`)) return;
      const { ok, data } = await api.excluirGrupo(gid);
      if (!ok) { alert(data.erro); return; }
      E.eventoAtivo = await api.obterEvento(E.eventoAtivoId);
      renderizarGrupos(); renderizarParticipantes();
    });
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Formulário de despesa (criar + editar)
// ─────────────────────────────────────────────────────────────────────────────
function prepararFormDespesa(despesa = null) {
  const participantes = E.eventoAtivo.participantes;
  E.despesaEditandoId = despesa ? despesa.id : null;

  // título do card e botão
  document.getElementById('titulo-form-despesa').textContent = despesa ? 'Editar despesa' : 'Lançar nova despesa';
  document.getElementById('btn-submit-despesa').textContent = despesa ? 'Salvar alterações' : 'Lançar despesa';
  document.getElementById('btn-cancelar-edicao-despesa').classList.toggle('oculto', !despesa);
  document.getElementById('erro-despesa').textContent = '';

  // populate select pagador
  document.getElementById('despesa-pagador').innerHTML = participantes
    .map(p => `<option value="${p.id}" ${despesa?.pago_por===p.id?'selected':''}>${esc(p.nome)}</option>`).join('');

  // campos simples
  document.getElementById('despesa-titulo').value = despesa?.titulo || '';
  document.getElementById('despesa-valor').value = despesa?.valor_total || '';
  document.getElementById('despesa-data').value = despesa?.data_pagamento || new Date().toISOString().slice(0,10);

  // modo de divisão
  const modo = despesa?.modo_divisao || 'igual';
  E.modoDivisao = modo;
  document.querySelectorAll('.modo-tab').forEach(t => t.classList.toggle('ativa', t.dataset.modo === modo));

  // checkboxes dos participantes
  const checkCont = document.getElementById('checkbox-participantes-despesa');
  const selecionados = despesa ? new Set(despesa.divisoes.map(d => d.participante_id)) : new Set(participantes.map(p => p.id));
  checkCont.innerHTML = participantes.map(p => `
    <label class="chip-checkbox ${selecionados.has(p.id)?'marcado':''}" data-pid="${p.id}">
      <input type="checkbox" value="${p.id}" ${selecionados.has(p.id)?'checked':''}>
      ${esc(p.nome)}
    </label>`).join('');

  checkCont.querySelectorAll('.chip-checkbox').forEach(chip => {
    chip.querySelector('input').addEventListener('change', e => {
      chip.classList.toggle('marcado', e.target.checked);
      renderizarPainelDivisao();
    });
  });

  renderizarPainelDivisao(despesa);

  // scroll para o form se for edição
  if (despesa) {
    document.getElementById('card-form-despesa').scrollIntoView({ behavior: 'smooth', block: 'start' });
    document.getElementById('card-form-despesa').classList.add('editando');
  } else {
    document.getElementById('card-form-despesa').classList.remove('editando');
  }
}

function participantesSelecionados() {
  return Array.from(document.querySelectorAll('#checkbox-participantes-despesa input:checked')).map(e => Number(e.value));
}

function renderizarPainelDivisao(despesa = null) {
  ['igual','cotas','manual'].forEach(m =>
    document.getElementById(`painel-${m}`).classList.toggle('oculto', E.modoDivisao !== m));

  const selecionados = participantesSelecionados();
  const participantes = E.eventoAtivo.participantes.filter(p => selecionados.includes(p.id));

  if (E.modoDivisao === 'cotas') {
    const cotas_existentes = despesa?.modo_divisao === 'cotas'
      ? Object.fromEntries(despesa.divisoes.map(d => [d.participante_id, d.cotas]))
      : {};
    document.getElementById('input-total-cotas').value = despesa?.total_cotas || '';
    document.getElementById('lista-cotas').innerHTML = participantes.map(p =>
      `<div class="linha-cota" data-pid="${p.id}">
        <span>${esc(p.nome)}</span>
        <input type="number" class="input-cota" min="0" step="1" value="${cotas_existentes[p.id]||0}" data-pid="${p.id}">
      </div>`).join('');
    atualizarContadorCotas();
    document.getElementById('lista-cotas').querySelectorAll('.input-cota').forEach(i => i.addEventListener('input', atualizarContadorCotas));
    document.getElementById('input-total-cotas').oninput = atualizarContadorCotas;
  }

  if (E.modoDivisao === 'manual') {
    const vals = despesa?.modo_divisao === 'manual'
      ? Object.fromEntries(despesa.divisoes.map(d => [d.participante_id, d.valor]))
      : {};
    document.getElementById('lista-manual').innerHTML = participantes.map(p =>
      `<div class="linha-manual" data-pid="${p.id}">
        <span>${esc(p.nome)}</span>
        <input type="number" class="input-manual" min="0" step="0.01" value="${vals[p.id]||'0.00'}" data-pid="${p.id}">
      </div>`).join('');
    atualizarContadorManual();
    document.getElementById('lista-manual').querySelectorAll('.input-manual').forEach(i => i.addEventListener('input', atualizarContadorManual));
    document.getElementById('despesa-valor').oninput = () => { if (E.modoDivisao==='manual') atualizarContadorManual(); };
  }
}

function atualizarContadorCotas() {
  const total = Number(document.getElementById('input-total-cotas').value||0);
  const soma = Array.from(document.querySelectorAll('.input-cota')).reduce((a,e)=>a+Number(e.value||0),0);
  let el = document.querySelector('#lista-cotas + .contador-soma');
  if (!el) { el = document.createElement('div'); el.className='contador-soma'; document.getElementById('lista-cotas').after(el); }
  const ok = total>0 && soma===total;
  el.className = `contador-soma ${total===0?'':ok?'ok':'erro'}`;
  el.textContent = `Cotas atribuídas: ${soma} / ${total||'—'}`;
}

function atualizarContadorManual() {
  const total = Number(document.getElementById('despesa-valor').value||0);
  const soma = Array.from(document.querySelectorAll('.input-manual')).reduce((a,e)=>a+Number(e.value||0),0);
  const diff = Math.round((total-soma)*100)/100;
  const ok = Math.abs(diff) < 0.005;
  let el = document.querySelector('#lista-manual + .contador-soma');
  if (!el) { el = document.createElement('div'); el.className='contador-soma'; document.getElementById('lista-manual').after(el); }
  el.className = `contador-soma ${ok?'ok':'erro'}`;
  el.textContent = ok ? `Soma: ${soma.toFixed(2)} ✓` : `Soma: ${soma.toFixed(2)} — faltam ${diff.toFixed(2)}`;
}

function coletarPayloadDespesa() {
  const titulo = document.getElementById('despesa-titulo').value.trim();
  const valor_total = Number(document.getElementById('despesa-valor').value);
  const pago_por = Number(document.getElementById('despesa-pagador').value);
  const data_pagamento = document.getElementById('despesa-data').value;
  const modo_divisao = E.modoDivisao;
  const selecionados = participantesSelecionados();

  const payload = { titulo, valor_total, pago_por, data_pagamento, modo_divisao, participantes_selecionados: selecionados };

  if (modo_divisao === 'cotas') {
    payload.total_cotas = Number(document.getElementById('input-total-cotas').value||0);
    const obj = {};
    document.querySelectorAll('.input-cota').forEach(i => { obj[i.dataset.pid] = Number(i.value||0); });
    payload.cotas_por_participante = obj;
  }
  if (modo_divisao === 'manual') {
    const obj = {};
    document.querySelectorAll('.input-manual').forEach(i => { obj[i.dataset.pid] = Number(i.value||0); });
    payload.valores_manuais = obj;
  }
  return payload;
}

document.getElementById('form-despesa').addEventListener('submit', async e => {
  e.preventDefault();
  const erroEl = document.getElementById('erro-despesa');
  erroEl.textContent = '';
  const payload = coletarPayloadDespesa();
  const { ok, data } = E.despesaEditandoId
    ? await api.editarDespesa(E.despesaEditandoId, payload)
    : await api.criarDespesa(E.eventoAtivoId, payload);
  if (!ok) { erroEl.textContent = data.erro || 'Erro ao salvar despesa.'; return; }
  E.despesas = await api.listarDespesas(E.eventoAtivoId);
  prepararFormDespesa();   // limpa o form
  renderizarDespesas();
});

document.getElementById('btn-cancelar-edicao-despesa').addEventListener('click', () => {
  E.despesaEditandoId = null;
  prepararFormDespesa();
  renderizarDespesas();
});

document.addEventListener('click', e => {
  const t = e.target.closest('.modo-tab');
  if (!t) return;
  E.modoDivisao = t.dataset.modo;
  document.querySelectorAll('.modo-tab').forEach(b => b.classList.toggle('ativa', b===t));
  renderizarPainelDivisao();
});

// ─────────────────────────────────────────────────────────────────────────────
// Lista de despesas
// ─────────────────────────────────────────────────────────────────────────────
function renderizarDespesas() {
  const cont = document.getElementById('lista-despesas');
  const moeda = E.eventoAtivo.moeda;
  const aberto = E.eventoAtivo.status === 'aberto';

  if (!E.despesas.length) {
    cont.innerHTML = '<p class="vazio-mensagem">Nenhuma despesa ainda.</p>';
    return;
  }

  const MODOS = { igual:'Divisão igual', cotas:'Por cotas', manual:'Manual' };
  cont.innerHTML = E.despesas.map(d => `
    <div class="item-despesa ${E.despesaEditandoId===d.id?'editando':''}" data-id="${d.id}">
      <div class="item-despesa-topo">
        <div>
          <div class="item-despesa-titulo">${esc(d.titulo)}</div>
          <div class="item-despesa-meta">Pago por ${esc(d.pago_por_nome||'?')} em ${fmtData(d.data_pagamento)} · ${MODOS[d.modo_divisao]||d.modo_divisao}</div>
        </div>
        <div class="item-despesa-acoes">
          <div class="item-despesa-valor">${fmt(d.valor_total, moeda)}</div>
          ${aberto ? `
            <button class="btn-acao-despesa editar" data-id="${d.id}">editar</button>
            <button class="btn-acao-despesa excluir" data-id="${d.id}">excluir</button>
          ` : ''}
        </div>
      </div>
      <div class="item-despesa-divisoes">
        ${(d.divisoes||[]).map(dv => `<span class="tag-divisao">${esc(dv.participante_nome)}: ${fmt(dv.valor, moeda)}</span>`).join('')}
      </div>
    </div>`).join('');

  cont.querySelectorAll('.btn-acao-despesa.editar').forEach(btn => {
    btn.addEventListener('click', () => {
      const despesa = E.despesas.find(d => d.id === Number(btn.dataset.id));
      if (!despesa) return;
      ativarTab('despesas');
      prepararFormDespesa(despesa);
      renderizarDespesas();
    });
  });

  cont.querySelectorAll('.btn-acao-despesa.excluir').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm('Excluir esta despesa?')) return;
      const { ok, data } = await api.excluirDespesa(Number(btn.dataset.id));
      if (!ok) { alert(data?.erro || 'Erro.'); return; }
      if (E.despesaEditandoId === Number(btn.dataset.id)) { E.despesaEditandoId = null; prepararFormDespesa(); }
      E.despesas = await api.listarDespesas(E.eventoAtivoId);
      renderizarDespesas();
    });
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Relatório
// ─────────────────────────────────────────────────────────────────────────────
async function carregarRelatorio() {
  const rel = await api.relatorio(E.eventoAtivoId);
  const moeda = rel.evento.moeda;

  // resumo
  document.getElementById('resumo-grid').innerHTML = `
    <div class="resumo-item"><div class="resumo-item-label">Total gasto</div><div class="resumo-item-valor">${fmt(rel.total_gasto, moeda)}</div></div>
    <div class="resumo-item"><div class="resumo-item-label">Despesas</div><div class="resumo-item-valor">${rel.numero_despesas}</div></div>
    <div class="resumo-item"><div class="resumo-item-label">Já pago em baixas</div><div class="resumo-item-valor">${fmt(rel.total_ja_pago_em_baixas, moeda)}</div></div>
  `;

  // grupos
  const cardGrupos = document.getElementById('card-grupos-relatorio');
  if (rel.grupos?.length) {
    cardGrupos.classList.remove('oculto');
    document.getElementById('lista-grupos-relatorio').innerHTML = rel.grupos.map(g => `
      <div class="card-grupo-relatorio">
        <div class="card-grupo-relatorio-titulo">
          <span>${esc(g.nome_grupo)}</span>
          <span class="card-grupo-relatorio-liquido">líquido: ${g.saldo_liquido>=0?'+':'−'}${fmt(Math.abs(g.saldo_liquido), moeda)}</span>
        </div>
        ${g.membros.map(m => `
          <div class="card-grupo-relatorio-membro ${m.participante_id===g.representante_id?'representante':''}">
            <span>${esc(m.nome)}${m.participante_id===g.representante_id?' ★':''}</span>
            <span class="valor">${m.saldo_antes_grupo>=0?'+':'−'}${fmt(Math.abs(m.saldo_antes_grupo), moeda)}</span>
          </div>`).join('')}
      </div>`).join('');
  } else {
    cardGrupos.classList.add('oculto');
  }

  // saldos
  document.getElementById('lista-saldos').innerHTML = rel.saldos.map(s => {
    const teveAjuste = Math.abs(s.saldo) < Math.abs(s.saldo_original) - 0.005;
    const nomeGrupo = s.grupo_id ? rel.grupos?.find(g => g.grupo_id===s.grupo_id)?.nome_grupo : null;
    return `<div class="linha-saldo">
      <span class="linha-saldo-nome">${esc(s.nome)}${nomeGrupo?` <span class="saldo-hint">(${esc(nomeGrupo)})</span>`:''}
      </span>
      <span style="display:flex;align-items:center;gap:6px">
        ${teveAjuste?`<span class="saldo-hint">era ${fmt(Math.abs(s.saldo_original),moeda)} →</span>`:''}
        <span class="linha-saldo-valor ${s.status}">${s.status==='credor'?'+':s.status==='devedor'?'−':''}${fmt(Math.abs(s.saldo),moeda)}</span>
      </span>
    </div>`;
  }).join('');

  // transações
  const contT = document.getElementById('lista-transacoes');
  if (!rel.transacoes_sugeridas.length) {
    contT.innerHTML = `<div class="tudo-quitado"><div class="tudo-quitado-icone">✓</div>Tudo quitado — ninguém deve nada.</div>`;
  } else {
    contT.innerHTML = rel.transacoes_sugeridas.map(t => `
      <div class="transacao-card">
        <span class="transacao-nome origem">${esc(t.de)}</span>
        <div class="transacao-seta">
          <div class="transacao-linha"></div>
          <span class="transacao-valor">${fmt(t.valor, moeda)}</span>
          <div class="transacao-linha"></div>
        </div>
        <span class="transacao-nome destino">${esc(t.para)}</span>
      </div>`).join('');
  }

  // pagamentos
  await renderizarListaPagamentos(moeda);

  // recarregar header caso status tenha mudado para quitado automaticamente
  const evAtualizado = await api.obterEvento(E.eventoAtivoId);
  if (evAtualizado.status !== E.eventoAtivo.status) {
    E.eventoAtivo = evAtualizado;
    renderizarHeader();
    await carregarEventos();
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Pagamentos
// ─────────────────────────────────────────────────────────────────────────────
function prepararFormPagamento() {
  const opts = E.eventoAtivo.participantes
    .map(p => `<option value="${p.id}">${esc(p.nome)}</option>`).join('');
  document.getElementById('pagamento-de').innerHTML = opts;
  document.getElementById('pagamento-para').innerHTML = opts;
  document.getElementById('pagamento-data').value = new Date().toISOString().slice(0,10);
  document.getElementById('erro-pagamento').textContent = '';
}

async function renderizarListaPagamentos(moeda) {
  const pagamentos = await api.listarPagamentos(E.eventoAtivoId);
  const cont = document.getElementById('lista-pagamentos');
  if (!pagamentos.length) { cont.innerHTML = '<p class="vazio-mensagem">Nenhum pagamento registrado ainda.</p>'; return; }
  cont.innerHTML = pagamentos.map(p => `
    <div class="item-pagamento" data-id="${p.id}">
      <div>
        <div><strong>${esc(p.de_nome)}</strong> pagou <strong>${esc(p.para_nome)}</strong></div>
        <div class="item-pagamento-meta">${fmtData(p.data_pagamento)}${p.observacao?` · ${esc(p.observacao)}`:''}</div>
      </div>
      <div style="display:flex;align-items:center;gap:12px">
        <span class="item-pagamento-valor">${fmt(p.valor, moeda)}</span>
        <button class="btn-excluir-pagamento" data-id="${p.id}">excluir</button>
      </div>
    </div>`).join('');

  cont.querySelectorAll('.btn-excluir-pagamento').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm('Excluir este pagamento?')) return;
      await api.excluirPagamento(Number(btn.dataset.id));
      await carregarRelatorio();
    });
  });
}

document.getElementById('form-pagamento').addEventListener('submit', async e => {
  e.preventDefault();
  const erroEl = document.getElementById('erro-pagamento');
  erroEl.textContent = '';
  const de = Number(document.getElementById('pagamento-de').value);
  const para = Number(document.getElementById('pagamento-para').value);
  const valor = Number(document.getElementById('pagamento-valor').value);
  const data_pagamento = document.getElementById('pagamento-data').value;
  if (de === para) { erroEl.textContent = 'Pagador e recebedor não podem ser a mesma pessoa.'; return; }
  const { ok, data } = await api.registrarPagamento(E.eventoAtivoId, { de_participante:de, para_participante:para, valor, data_pagamento });
  if (!ok) { erroEl.textContent = data.erro || 'Erro ao registrar.'; return; }
  document.getElementById('form-pagamento').reset();
  document.getElementById('pagamento-data').value = new Date().toISOString().slice(0,10);
  await carregarRelatorio();
});

// ─────────────────────────────────────────────────────────────────────────────
// Gerar imagem PNG
// ─────────────────────────────────────────────────────────────────────────────
document.getElementById('btn-gerar-imagem').addEventListener('click', async () => {
  const btn = document.getElementById('btn-gerar-imagem');
  btn.textContent = 'Gerando...'; btn.disabled = true;
  const rel = await api.relatorio(E.eventoAtivoId);
  const moeda = rel.evento.moeda;

  const linhasGrupos = rel.grupos?.length ? `
    <div style="font-size:13px;font-weight:600;color:#9498A1;text-transform:uppercase;letter-spacing:0.04em;margin-bottom:8px">ACORDOS INTERNOS DE GRUPO</div>
    <div style="margin-bottom:20px">${rel.grupos.map(g => `
      <div style="background:#2B2F36;border:1px solid #4FB286;border-radius:8px;padding:12px 14px;margin-bottom:10px">
        <div style="display:flex;justify-content:space-between;font-size:13.5px;font-weight:600;margin-bottom:6px">
          <span>${esc(g.nome_grupo)}</span>
          <span style="font-family:'JetBrains Mono',monospace;color:#4FB286">líquido: ${g.saldo_liquido>=0?'+':'−'}${fmt(Math.abs(g.saldo_liquido),moeda)}</span>
        </div>
        ${g.membros.map(m=>`<div style="display:flex;justify-content:space-between;font-size:12.5px;color:#9498A1;padding:2px 0"><span>${esc(m.nome)}${m.participante_id===g.representante_id?' ★':''}</span><span style="font-family:'JetBrains Mono',monospace">${m.saldo_antes_grupo>=0?'+':'−'}${fmt(Math.abs(m.saldo_antes_grupo),moeda)}</span></div>`).join('')}
      </div>`).join('')}
    </div>` : '';

  const linhasSaldos = rel.saldos.map(s => {
    const cor = s.status==='credor'?'#4FB286':s.status==='devedor'?'#E0764F':'#9498A1';
    const sinal = s.status==='credor'?'+':s.status==='devedor'?'−':'';
    return `<div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid #383C44;font-size:14px">
      <span>${esc(s.nome)}</span>
      <span style="font-family:'JetBrains Mono',monospace;font-weight:600;color:${cor}">${sinal}${fmt(Math.abs(s.saldo),moeda)}</span>
    </div>`;
  }).join('');

  const linhasTransacoes = !rel.transacoes_sugeridas.length
    ? `<div style="text-align:center;padding:16px 0;color:#9498A1">✓ Tudo quitado</div>`
    : rel.transacoes_sugeridas.map(t => `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 14px;margin-bottom:8px;background:#2B2F36;border-radius:8px;font-size:14px">
        <span style="color:#E0764F;font-weight:600">${esc(t.de)}</span>
        <span style="font-family:'JetBrains Mono',monospace;font-weight:600;background:#24272D;padding:4px 10px;border-radius:999px;white-space:nowrap">→ ${fmt(t.valor,moeda)} →</span>
        <span style="color:#4FB286;font-weight:600">${esc(t.para)}</span>
      </div>`).join('');

  const wrapper = document.createElement('div');
  wrapper.style.cssText = 'position:fixed;left:-9999px;top:0;width:480px;font-family:Inter,sans-serif;background:#1C1E22;color:#EDEEF0;padding:28px;border-radius:14px';
  wrapper.innerHTML = `
    <div style="font-family:'Fraunces',serif;font-size:22px;font-weight:600;margin-bottom:2px">${esc(rel.evento.titulo)}</div>
    <div style="font-size:12.5px;color:#9498A1;margin-bottom:18px">Total gasto: ${fmt(rel.total_gasto,moeda)} · ${rel.numero_despesas} despesa(s)</div>
    ${linhasGrupos}
    <div style="font-size:13px;font-weight:600;color:#9498A1;text-transform:uppercase;letter-spacing:0.04em;margin-bottom:8px">SALDO DE CADA UM</div>
    <div style="margin-bottom:20px">${linhasSaldos}</div>
    <div style="font-size:13px;font-weight:600;color:#9498A1;text-transform:uppercase;letter-spacing:0.04em;margin-bottom:10px">QUEM PAGA QUEM</div>
    <div>${linhasTransacoes}</div>
    <div style="text-align:center;font-size:11px;color:#6B7280;margin-top:18px">Gerado pelo SharePay</div>`;
  document.body.appendChild(wrapper);
  try {
    const canvas = await html2canvas(wrapper, { backgroundColor:'#1C1E22', scale:2 });
    const link = document.createElement('a');
    link.download = `sharepay-${(rel.evento.titulo||'evento').toLowerCase().replace(/[^a-z0-9]+/g,'-')}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  } catch(err) { alert('Erro ao gerar imagem.'); console.error(err); }
  finally { document.body.removeChild(wrapper); btn.textContent='Gerar imagem para compartilhar'; btn.disabled=false; }
});

// ─────────────────────────────────────────────────────────────────────────────
// Listeners globais
// ─────────────────────────────────────────────────────────────────────────────
function configurarListeners() {

  // tabs
  document.querySelectorAll('.tab').forEach(t => t.addEventListener('click', () => ativarTab(t.dataset.tab)));

  // editar título
  document.getElementById('btn-editar-titulo').addEventListener('click', () => {
    document.getElementById('input-editar-titulo').value = E.eventoAtivo.titulo;
    document.getElementById('evento-titulo-linha').classList.add('oculto');
    document.getElementById('evento-titulo-edicao').classList.remove('oculto');
    document.getElementById('input-editar-titulo').focus();
  });
  document.getElementById('btn-cancelar-titulo').addEventListener('click', () => {
    document.getElementById('evento-titulo-linha').classList.remove('oculto');
    document.getElementById('evento-titulo-edicao').classList.add('oculto');
  });
  document.getElementById('btn-salvar-titulo').addEventListener('click', async () => {
    const titulo = document.getElementById('input-editar-titulo').value.trim();
    if (!titulo) return;
    const { ok, data } = await api.editarEvento(E.eventoAtivoId, { titulo });
    if (!ok) { alert(data.erro); return; }
    E.eventoAtivo = await api.obterEvento(E.eventoAtivoId);
    renderizarHeader();
    await carregarEventos();
    document.getElementById('evento-titulo-linha').classList.remove('oculto');
    document.getElementById('evento-titulo-edicao').classList.add('oculto');
  });

  // status (fechar / reabrir / arquivar)
  document.getElementById('btn-toggle-status').addEventListener('click', async () => {
    const atual = E.eventoAtivo.status;
    let novo;
    if (atual === 'aberto') novo = 'fechado';
    else if (atual === 'fechado') novo = 'aberto';
    else if (atual === 'quitado') novo = 'aberto';
    else if (atual === 'arquivado') novo = 'quitado';

    if (novo === 'fechado' && !confirm('Fechar lançamentos? Não será possível adicionar/editar despesas até reabrir.')) return;

    const { ok, data } = await api.alterarStatus(E.eventoAtivoId, novo);
    if (!ok) { alert(data.erro); return; }
    E.eventoAtivo = await api.obterEvento(E.eventoAtivoId);
    renderizarHeader();
    renderizarParticipantes();
    renderizarGrupos();
    renderizarDespesas();
    await carregarEventos();
  });

  document.getElementById('btn-arquivar').addEventListener('click', async () => {
    if (!confirm('Arquivar este evento? Ele sairá da lista principal e ficará nos arquivados.')) return;
    const { ok, data } = await api.alterarStatus(E.eventoAtivoId, 'arquivado');
    if (!ok) { alert(data.erro); return; }
    E.eventoAtivo = await api.obterEvento(E.eventoAtivoId);
    renderizarHeader();
    await carregarEventos();
  });

  // excluir evento
  document.getElementById('btn-excluir-evento').addEventListener('click', async () => {
    if (!confirm(`Excluir "${E.eventoAtivo.titulo}"? Não pode desfazer.`)) return;
    await api.excluirEvento(E.eventoAtivoId);
    E.eventoAtivoId = null; E.eventoAtivo = null;
    document.getElementById('evento-ativo').classList.add('oculto');
    document.getElementById('estado-vazio').classList.remove('oculto');
    await carregarEventos();
  });

  // adicionar participante
  document.getElementById('form-add-participante').addEventListener('submit', async e => {
    e.preventDefault();
    const input = document.getElementById('input-novo-participante');
    const nome = input.value.trim();
    if (!nome) return;
    const { ok, data } = await api.adicionarParticipante(E.eventoAtivoId, nome);
    if (!ok) { alert(data.erro); return; }
    E.eventoAtivo = await api.obterEvento(E.eventoAtivoId);
    renderizarHeader();
    renderizarParticipantes();
    renderizarGrupos();
    prepararFormDespesa();
    prepararFormPagamento();
    input.value = '';
  });

  // criar grupo
  document.getElementById('form-add-grupo').addEventListener('submit', async e => {
    e.preventDefault();
    const input = document.getElementById('input-novo-grupo');
    const nome = input.value.trim();
    if (!nome) return;
    const { ok, data } = await api.criarGrupo(E.eventoAtivoId, nome);
    if (!ok) { alert(data.erro); return; }
    E.eventoAtivo = await api.obterEvento(E.eventoAtivoId);
    renderizarGrupos();
    renderizarParticipantes();
    input.value = '';
  });

  // modal novo evento
  const modal = document.getElementById('modal-novo-evento');
  document.getElementById('btn-novo-evento').addEventListener('click', () => {
    document.getElementById('form-novo-evento').reset();
    document.getElementById('erro-novo-evento').textContent = '';
    document.getElementById('lista-novos-participantes').innerHTML =
      '<input type="text" class="input-participante-novo" placeholder="Nome do participante">';
    modal.classList.remove('oculto');
  });
  document.getElementById('btn-cancelar-evento').addEventListener('click', () => modal.classList.add('oculto'));
  document.getElementById('btn-add-campo-participante').addEventListener('click', () => {
    const inp = document.createElement('input');
    inp.type='text'; inp.className='input-participante-novo'; inp.placeholder='Nome do participante';
    document.getElementById('lista-novos-participantes').appendChild(inp);
    inp.focus();
  });
  document.getElementById('form-novo-evento').addEventListener('submit', async e => {
    e.preventDefault();
    const erroEl = document.getElementById('erro-novo-evento');
    erroEl.textContent = '';
    const titulo = document.getElementById('novo-evento-titulo').value.trim();
    const moeda = document.getElementById('novo-evento-moeda').value;
    const participantes = Array.from(document.querySelectorAll('.input-participante-novo'))
      .map(el => el.value.trim()).filter(Boolean);
    if (!participantes.length) { erroEl.textContent = 'Informe ao menos um participante.'; return; }
    const { ok, data } = await api.criarEvento({ titulo, moeda, participantes });
    if (!ok) { erroEl.textContent = data.erro || 'Erro.'; return; }
    modal.classList.add('oculto');
    await carregarEventos();
    await selecionarEvento(data.id);
  });
}
