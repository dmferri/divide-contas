// =====================================================================
// Estado global da aplicação (em memória, sincronizado com a API)
// =====================================================================
const estado = {
  eventos: [],
  eventoAtivoId: null,
  eventoAtivo: null,       // detalhe completo (com participantes)
  despesas: [],
  modoDivisaoAtual: 'igual',
  camposNovoEventoCount: 1,
};

const SIMBOLOS_MOEDA = { BRL: 'R$', USD: '$', EUR: '€' };

function simboloMoeda(moeda) {
  return SIMBOLOS_MOEDA[moeda] || moeda + ' ';
}

function formatarValor(valor, moeda) {
  return `${simboloMoeda(moeda)} ${Number(valor).toFixed(2).replace('.', ',')}`;
}

function iniciais(nome) {
  return nome.trim().slice(0, 2).toUpperCase();
}

// =====================================================================
// Camada de API
// =====================================================================
const api = {
  async listarEventos() {
    const r = await fetch('/api/eventos');
    return r.json();
  },
  async criarEvento(payload) {
    const r = await fetch('/api/eventos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    return { ok: r.ok, data: await r.json() };
  },
  async obterEvento(id) {
    const r = await fetch(`/api/eventos/${id}`);
    return r.json();
  },
  async editarEvento(id, payload) {
    const r = await fetch(`/api/eventos/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    return { ok: r.ok, data: await r.json() };
  },
  async alterarStatusEvento(id, status) {
    const r = await fetch(`/api/eventos/${id}/status`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status })
    });
    return { ok: r.ok, data: await r.json() };
  },
  async excluirEvento(id) {
    return fetch(`/api/eventos/${id}`, { method: 'DELETE' });
  },
  async adicionarParticipante(eventoId, nome) {
    const r = await fetch(`/api/eventos/${eventoId}/participantes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nome })
    });
    return { ok: r.ok, data: await r.json() };
  },
  async editarParticipante(participanteId, nome) {
    const r = await fetch(`/api/participantes/${participanteId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nome })
    });
    return { ok: r.ok, data: await r.json() };
  },
  async excluirParticipante(participanteId) {
    const r = await fetch(`/api/participantes/${participanteId}`, { method: 'DELETE' });
    if (r.status === 204) return { ok: true, data: null };
    return { ok: r.ok, data: await r.json() };
  },
  async listarDespesas(eventoId) {
    const r = await fetch(`/api/eventos/${eventoId}/despesas`);
    return r.json();
  },
  async criarDespesa(eventoId, payload) {
    const r = await fetch(`/api/eventos/${eventoId}/despesas`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    return { ok: r.ok, data: await r.json() };
  },
  async excluirDespesa(id) {
    const r = await fetch(`/api/despesas/${id}`, { method: 'DELETE' });
    if (r.status === 204) return { ok: true, data: null };
    return { ok: r.ok, data: await r.json() };
  },
  async obterRelatorio(eventoId) {
    const r = await fetch(`/api/eventos/${eventoId}/relatorio`);
    return r.json();
  },
  async listarPagamentos(eventoId) {
    const r = await fetch(`/api/eventos/${eventoId}/pagamentos`);
    return r.json();
  },
  async registrarPagamento(eventoId, payload) {
    const r = await fetch(`/api/eventos/${eventoId}/pagamentos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    return { ok: r.ok, data: await r.json() };
  },
  async excluirPagamento(id) {
    const r = await fetch(`/api/pagamentos/${id}`, { method: 'DELETE' });
    if (r.status === 204) return { ok: true, data: null };
    return { ok: r.ok, data: await r.json() };
  },
  async listarGrupos(eventoId) {
    const r = await fetch(`/api/eventos/${eventoId}/grupos`);
    return r.json();
  },
  async criarGrupo(eventoId, nome) {
    const r = await fetch(`/api/eventos/${eventoId}/grupos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nome })
    });
    return { ok: r.ok, data: await r.json() };
  },
  async editarGrupo(grupoId, nome) {
    const r = await fetch(`/api/grupos/${grupoId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nome })
    });
    return { ok: r.ok, data: await r.json() };
  },
  async excluirGrupo(grupoId) {
    const r = await fetch(`/api/grupos/${grupoId}`, { method: 'DELETE' });
    if (r.status === 204) return { ok: true, data: null };
    return { ok: r.ok, data: await r.json() };
  },
  async atribuirGrupoParticipante(participanteId, grupoId) {
    const r = await fetch(`/api/participantes/${participanteId}/grupo`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ grupo_id: grupoId })
    });
    return { ok: r.ok, data: await r.json() };
  }
};

// =====================================================================
// Inicialização
// =====================================================================
document.addEventListener('DOMContentLoaded', () => {
  carregarEventos();
  configurarListenersGlobais();
});

async function carregarEventos() {
  estado.eventos = await api.listarEventos();
  renderizarListaEventos();
}

// =====================================================================
// Sidebar: lista de eventos
// =====================================================================
function renderizarListaEventos() {
  const container = document.getElementById('lista-eventos');
  container.innerHTML = '';

  if (estado.eventos.length === 0) {
    container.innerHTML = '<p class="vazio-mensagem">Nenhum evento criado ainda.</p>';
    return;
  }

  for (const evento of estado.eventos) {
    const div = document.createElement('div');
    div.className = 'item-evento' + (evento.id === estado.eventoAtivoId ? ' ativo' : '');
    div.innerHTML = `
      <span class="item-evento-titulo">${escapeHtml(evento.titulo)}</span>
      <span class="item-evento-meta">${simboloMoeda(evento.moeda)} · ${formatarData(evento.criado_em)}</span>
    `;
    div.addEventListener('click', () => selecionarEvento(evento.id));
    container.appendChild(div);
  }
}

function formatarData(isoString) {
  if (!isoString) return '';
  const [data] = isoString.split(' ');
  const [ano, mes, dia] = data.split('-');
  return `${dia}/${mes}/${ano}`;
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// =====================================================================
// Seleção de evento
// =====================================================================
async function selecionarEvento(eventoId) {
  estado.eventoAtivoId = eventoId;
  estado.eventoAtivo = await api.obterEvento(eventoId);
  estado.despesas = await api.listarDespesas(eventoId);

  document.getElementById('estado-vazio').classList.add('oculto');
  document.getElementById('evento-ativo').classList.remove('oculto');

  renderizarListaEventos();
  renderizarCabecalhoEvento();
  renderizarParticipantes();
  renderizarGrupos();
  prepararFormularioDespesa();
  prepararFormularioPagamento();
  renderizarDespesas();
  ativarTab('participantes');
}

function renderizarCabecalhoEvento() {
  const ev = estado.eventoAtivo;
  document.getElementById('evento-titulo').textContent = ev.titulo;
  document.getElementById('evento-meta').textContent =
    `${ev.participantes.length} participante(s) · moeda ${ev.moeda}`;

  const encerrado = ev.status === 'encerrado';

  const badge = document.getElementById('badge-status');
  badge.textContent = encerrado ? 'encerrado' : 'aberto';
  badge.classList.toggle('encerrado', encerrado);

  const btnToggle = document.getElementById('btn-toggle-status');
  btnToggle.textContent = encerrado ? 'Reabrir lançamentos' : 'Encerrar lançamentos';

  // bloqueios visuais: esconde formulário de despesa e ações de edição de participantes
  document.getElementById('card-form-despesa').classList.toggle('oculto', encerrado);
  document.getElementById('aviso-evento-encerrado-despesas').classList.toggle('oculto', !encerrado);
  document.getElementById('form-add-participante').classList.toggle('oculto', encerrado);
  document.getElementById('aviso-evento-encerrado-participantes').classList.toggle('oculto', !encerrado);
}

// =====================================================================
// Tabs
// =====================================================================
function ativarTab(nomeTab) {
  document.querySelectorAll('.tab').forEach(t => {
    t.classList.toggle('ativa', t.dataset.tab === nomeTab);
  });
  document.querySelectorAll('.tab-conteudo').forEach(c => {
    c.classList.toggle('oculto', c.id !== `tab-${nomeTab}`);
  });

  if (nomeTab === 'relatorio') {
    carregarRelatorio();
  }
}

// =====================================================================
// Participantes
// =====================================================================
function renderizarParticipantes() {
  const lista = document.getElementById('lista-participantes');
  const encerrado = estado.eventoAtivo.status === 'encerrado';
  const grupos = estado.eventoAtivo.grupos || [];
  lista.innerHTML = '';
  for (const p of estado.eventoAtivo.participantes) {
    const li = document.createElement('li');
    li.dataset.pid = p.id;

    const opcoesGrupo = `<option value="">sem grupo</option>` + grupos.map(g =>
      `<option value="${g.id}" ${g.id === p.grupo_id ? 'selected' : ''}>${escapeHtml(g.nome)}</option>`
    ).join('');

    li.innerHTML = `
      <span class="avatar-inicial">${iniciais(p.nome)}</span>
      <span class="participante-nome-exibicao">${escapeHtml(p.nome)}</span>
      <span class="participante-nome-edicao">
        <input type="text" class="input-editar-participante" value="${escapeHtml(p.nome)}">
        <button class="btn-secundario btn-pequeno btn-salvar-participante">Salvar</button>
        <button class="btn-secundario btn-pequeno btn-cancelar-participante">Cancelar</button>
      </span>
      ${grupos.length > 0 ? `
      <select class="select-grupo-participante ${p.grupo_id ? 'com-grupo' : ''}" ${encerrado ? 'disabled' : ''}>
        ${opcoesGrupo}
      </select>` : ''}
      ${encerrado ? '' : `
      <span class="participante-acoes">
        <button class="btn-editar-participante" title="Editar nome">editar</button>
        <button class="btn-remover-participante" title="Remover participante">remover</button>
      </span>`}
    `;
    lista.appendChild(li);
  }

  lista.querySelectorAll('.select-grupo-participante').forEach(select => {
    select.addEventListener('change', async () => {
      const li = select.closest('li');
      const pid = Number(li.dataset.pid);
      const grupoId = select.value ? Number(select.value) : null;

      const { ok, data } = await api.atribuirGrupoParticipante(pid, grupoId);
      if (!ok) {
        alert(data.erro || 'Erro ao atribuir grupo.');
        return;
      }
      estado.eventoAtivo = await api.obterEvento(estado.eventoAtivoId);
      renderizarParticipantes();
      renderizarGrupos();
    });
  });

  if (encerrado) return; // sem ações de edição quando o evento está encerrado

  lista.querySelectorAll('.btn-editar-participante').forEach(btn => {
    btn.addEventListener('click', () => {
      const li = btn.closest('li');
      li.querySelector('.participante-nome-exibicao').style.display = 'none';
      li.querySelector('.participante-acoes').style.display = 'none';
      li.querySelector('.participante-nome-edicao').style.display = 'flex';
    });
  });

  lista.querySelectorAll('.btn-cancelar-participante').forEach(btn => {
    btn.addEventListener('click', () => {
      const li = btn.closest('li');
      li.querySelector('.participante-nome-exibicao').style.display = '';
      li.querySelector('.participante-acoes').style.display = '';
      li.querySelector('.participante-nome-edicao').style.display = 'none';
    });
  });

  lista.querySelectorAll('.btn-salvar-participante').forEach(btn => {
    btn.addEventListener('click', async () => {
      const li = btn.closest('li');
      const pid = Number(li.dataset.pid);
      const novoNome = li.querySelector('.input-editar-participante').value.trim();
      if (!novoNome) return;

      const { ok, data } = await api.editarParticipante(pid, novoNome);
      if (!ok) {
        alert(data.erro || 'Erro ao editar participante.');
        return;
      }
      estado.eventoAtivo = await api.obterEvento(estado.eventoAtivoId);
      renderizarCabecalhoEvento();
      renderizarParticipantes();
      prepararFormularioDespesa();
    });
  });

  lista.querySelectorAll('.btn-remover-participante').forEach(btn => {
    btn.addEventListener('click', async () => {
      const li = btn.closest('li');
      const pid = Number(li.dataset.pid);
      const nome = li.querySelector('.participante-nome-exibicao').textContent;
      if (!confirm(`Remover ${nome} deste evento?`)) return;

      const { ok, data } = await api.excluirParticipante(pid);
      if (!ok) {
        alert(data.erro || 'Erro ao remover participante.');
        return;
      }
      estado.eventoAtivo = await api.obterEvento(estado.eventoAtivoId);
      renderizarCabecalhoEvento();
      renderizarParticipantes();
      prepararFormularioDespesa();
    });
  });
}

// =====================================================================
// Grupos
// =====================================================================
function renderizarGrupos() {
  const lista = document.getElementById('lista-grupos');
  const encerrado = estado.eventoAtivo.status === 'encerrado';
  const grupos = estado.eventoAtivo.grupos || [];
  const participantes = estado.eventoAtivo.participantes;

  document.getElementById('form-add-grupo').classList.toggle('oculto', encerrado);
  document.getElementById('aviso-evento-encerrado-grupos').classList.toggle('oculto', !encerrado);

  if (grupos.length === 0) {
    lista.innerHTML = '<p class="vazio-mensagem">Nenhum grupo criado. Grupos são opcionais — use quando quiser que membros (ex: um casal, ou pais e filhos) abatam dívidas entre si automaticamente.</p>';
    return;
  }

  lista.innerHTML = grupos.map(g => {
    const membros = participantes.filter(p => p.grupo_id === g.id).map(p => p.nome);
    return `
      <li data-gid="${g.id}">
        <span class="item-grupo-icone">G</span>
        <span class="item-grupo-nome">${escapeHtml(g.nome)}</span>
        <span class="item-grupo-membros">${membros.length > 0 ? membros.map(escapeHtml).join(', ') : 'sem membros ainda'}</span>
        ${encerrado ? '' : `
        <span class="participante-acoes">
          <button class="btn-renomear-grupo" title="Renomear grupo">renomear</button>
          <button class="btn-remover-grupo" title="Remover grupo">remover</button>
        </span>`}
      </li>
    `;
  }).join('');

  if (encerrado) return;

  lista.querySelectorAll('.btn-renomear-grupo').forEach(btn => {
    btn.addEventListener('click', async () => {
      const li = btn.closest('li');
      const gid = Number(li.dataset.gid);
      const nomeAtual = li.querySelector('.item-grupo-nome').textContent;
      const novoNome = prompt('Novo nome do grupo:', nomeAtual);
      if (!novoNome || !novoNome.trim()) return;

      const { ok, data } = await api.editarGrupo(gid, novoNome.trim());
      if (!ok) {
        alert(data.erro || 'Erro ao renomear grupo.');
        return;
      }
      estado.eventoAtivo = await api.obterEvento(estado.eventoAtivoId);
      renderizarGrupos();
      renderizarParticipantes();
    });
  });

  lista.querySelectorAll('.btn-remover-grupo').forEach(btn => {
    btn.addEventListener('click', async () => {
      const li = btn.closest('li');
      const gid = Number(li.dataset.gid);
      const nome = li.querySelector('.item-grupo-nome').textContent;
      if (!confirm(`Remover o grupo "${nome}"? Os participantes deste grupo ficarão sem grupo (não serão excluídos).`)) return;

      const { ok, data } = await api.excluirGrupo(gid);
      if (!ok) {
        alert(data.erro || 'Erro ao remover grupo.');
        return;
      }
      estado.eventoAtivo = await api.obterEvento(estado.eventoAtivoId);
      renderizarGrupos();
      renderizarParticipantes();
    });
  });
}

// =====================================================================
// Formulário de nova despesa: preparação dinâmica
// =====================================================================
function prepararFormularioDespesa() {
  const participantes = estado.eventoAtivo.participantes;

  // select de pagador
  const selectPagador = document.getElementById('despesa-pagador');
  selectPagador.innerHTML = participantes
    .map(p => `<option value="${p.id}">${escapeHtml(p.nome)}</option>`)
    .join('');

  // data padrão = hoje
  document.getElementById('despesa-data').valueAsDate = new Date();

  // checkboxes de participantes na divisão (todos marcados por padrão)
  const checkContainer = document.getElementById('checkbox-participantes-despesa');
  checkContainer.innerHTML = participantes.map(p => `
    <label class="chip-checkbox marcado" data-pid="${p.id}">
      <input type="checkbox" value="${p.id}" checked>
      ${escapeHtml(p.nome)}
    </label>
  `).join('');

  checkContainer.querySelectorAll('.chip-checkbox').forEach(chip => {
    const checkbox = chip.querySelector('input');
    checkbox.addEventListener('change', () => {
      chip.classList.toggle('marcado', checkbox.checked);
      renderizarPainelModoAtual();
    });
  });

  resetarFormularioDespesa();
}

function participantesSelecionadosIds() {
  return Array.from(document.querySelectorAll('#checkbox-participantes-despesa input:checked'))
    .map(el => Number(el.value));
}

function resetarFormularioDespesa() {
  document.getElementById('form-despesa').reset();
  document.getElementById('despesa-data').valueAsDate = new Date();
  document.querySelectorAll('#checkbox-participantes-despesa input').forEach(el => {
    el.checked = true;
    el.closest('.chip-checkbox').classList.add('marcado');
  });
  estado.modoDivisaoAtual = 'igual';
  document.querySelectorAll('.modo-tab').forEach(t => t.classList.toggle('ativa', t.dataset.modo === 'igual'));
  document.getElementById('erro-despesa').textContent = '';
  renderizarPainelModoAtual();
}

// --- Alternância entre modos de divisão -------------------------------
document.addEventListener('click', (e) => {
  const modoTab = e.target.closest('.modo-tab');
  if (modoTab) {
    estado.modoDivisaoAtual = modoTab.dataset.modo;
    document.querySelectorAll('.modo-tab').forEach(t => t.classList.toggle('ativa', t === modoTab));
    renderizarPainelModoAtual();
  }
});

function renderizarPainelModoAtual() {
  document.getElementById('painel-igual').classList.toggle('oculto', estado.modoDivisaoAtual !== 'igual');
  document.getElementById('painel-cotas').classList.toggle('oculto', estado.modoDivisaoAtual !== 'cotas');
  document.getElementById('painel-manual').classList.toggle('oculto', estado.modoDivisaoAtual !== 'manual');

  if (estado.modoDivisaoAtual === 'cotas') renderizarPainelCotas();
  if (estado.modoDivisaoAtual === 'manual') renderizarPainelManual();
}

// --- Painel: divisão por cotas -----------------------------------------
function renderizarPainelCotas() {
  const selecionados = participantesSelecionadosIds();
  const participantes = estado.eventoAtivo.participantes.filter(p => selecionados.includes(p.id));
  const container = document.getElementById('lista-cotas');

  container.innerHTML = participantes.map(p => `
    <div class="linha-cota" data-pid="${p.id}">
      <span class="linha-cota-nome">${escapeHtml(p.nome)}</span>
      <input type="number" class="input-cota" min="0" step="1" value="0" data-pid="${p.id}">
    </div>
  `).join('');

  // soma de controle
  let resumo = container.querySelector('.contador-soma');
  if (!resumo) {
    resumo = document.createElement('div');
    resumo.className = 'contador-soma';
    container.after(resumo);
  }

  container.querySelectorAll('.input-cota').forEach(inp => {
    inp.addEventListener('input', atualizarResumoCotas);
  });
  document.getElementById('input-total-cotas').oninput = atualizarResumoCotas;

  atualizarResumoCotas();
}

function atualizarResumoCotas() {
  const totalDeclarado = Number(document.getElementById('input-total-cotas').value || 0);
  const inputs = document.querySelectorAll('.input-cota');
  const somaAtribuida = Array.from(inputs).reduce((acc, el) => acc + Number(el.value || 0), 0);

  let resumo = document.querySelector('#lista-cotas + .contador-soma');
  if (!resumo) return;

  const ok = totalDeclarado > 0 && somaAtribuida === totalDeclarado;
  resumo.className = 'contador-soma ' + (totalDeclarado === 0 ? '' : (ok ? 'ok' : 'erro'));
  resumo.textContent = `Cotas atribuídas: ${somaAtribuida} / ${totalDeclarado || '—'}`;
}

// --- Painel: divisão manual ---------------------------------------------
function renderizarPainelManual() {
  const selecionados = participantesSelecionadosIds();
  const participantes = estado.eventoAtivo.participantes.filter(p => selecionados.includes(p.id));
  const container = document.getElementById('lista-manual');
  const valorTotal = Number(document.getElementById('despesa-valor').value || 0);

  container.innerHTML = participantes.map(p => `
    <div class="linha-manual" data-pid="${p.id}">
      <span class="linha-manual-nome">${escapeHtml(p.nome)}</span>
      <input type="number" class="input-manual" min="0" step="0.01" value="0.00" data-pid="${p.id}">
    </div>
  `).join('');

  let resumo = document.querySelector('#lista-manual + .contador-soma');
  if (!resumo) {
    resumo = document.createElement('div');
    resumo.className = 'contador-soma';
    container.after(resumo);
  }

  container.querySelectorAll('.input-manual').forEach(inp => {
    inp.addEventListener('input', atualizarResumoManual);
  });
  document.getElementById('despesa-valor').oninput = () => {
    if (estado.modoDivisaoAtual === 'manual') atualizarResumoManual();
  };

  atualizarResumoManual();
}

function atualizarResumoManual() {
  const valorTotal = Number(document.getElementById('despesa-valor').value || 0);
  const inputs = document.querySelectorAll('.input-manual');
  const soma = Array.from(inputs).reduce((acc, el) => acc + Number(el.value || 0), 0);

  let resumo = document.querySelector('#lista-manual + .contador-soma');
  if (!resumo) return;

  const diferenca = Math.round((valorTotal - soma) * 100) / 100;
  const ok = Math.abs(diferenca) < 0.005;
  resumo.className = 'contador-soma ' + (ok ? 'ok' : 'erro');
  resumo.textContent = ok
    ? `Soma: ${soma.toFixed(2)} — confere com o total ✓`
    : `Soma: ${soma.toFixed(2)} — faltam ${diferenca.toFixed(2)} para fechar`;
}

// =====================================================================
// Submissão do formulário de despesa
// =====================================================================
document.getElementById('form-despesa').addEventListener('submit', async (e) => {
  e.preventDefault();
  const erroEl = document.getElementById('erro-despesa');
  erroEl.textContent = '';

  const titulo = document.getElementById('despesa-titulo').value.trim();
  const valorTotal = Number(document.getElementById('despesa-valor').value);
  const pagoPor = Number(document.getElementById('despesa-pagador').value);
  const dataPagamento = document.getElementById('despesa-data').value;
  const selecionados = participantesSelecionadosIds();

  if (selecionados.length === 0) {
    erroEl.textContent = 'Selecione ao menos um participante para a divisão.';
    return;
  }

  const payload = {
    titulo,
    valor_total: valorTotal,
    pago_por: pagoPor,
    data_pagamento: dataPagamento,
    modo_divisao: estado.modoDivisaoAtual,
    participantes_selecionados: selecionados
  };

  if (estado.modoDivisaoAtual === 'cotas') {
    const totalCotas = Number(document.getElementById('input-total-cotas').value || 0);
    const cotasPorParticipante = {};
    document.querySelectorAll('.input-cota').forEach(inp => {
      cotasPorParticipante[inp.dataset.pid] = Number(inp.value || 0);
    });
    payload.total_cotas = totalCotas;
    payload.cotas_por_participante = cotasPorParticipante;
  }

  if (estado.modoDivisaoAtual === 'manual') {
    const valoresManuais = {};
    document.querySelectorAll('.input-manual').forEach(inp => {
      valoresManuais[inp.dataset.pid] = Number(inp.value || 0);
    });
    payload.valores_manuais = valoresManuais;
  }

  const { ok, data } = await api.criarDespesa(estado.eventoAtivoId, payload);

  if (!ok) {
    erroEl.textContent = data.erro || 'Erro ao lançar despesa.';
    return;
  }

  estado.despesas = await api.listarDespesas(estado.eventoAtivoId);
  renderizarDespesas();
  resetarFormularioDespesa();
});

// =====================================================================
// Lista de despesas lançadas
// =====================================================================
function renderizarDespesas() {
  const container = document.getElementById('lista-despesas');
  const moeda = estado.eventoAtivo.moeda;
  const encerrado = estado.eventoAtivo.status === 'encerrado';

  if (estado.despesas.length === 0) {
    container.innerHTML = '<p class="vazio-mensagem">Nenhuma despesa lançada ainda.</p>';
    return;
  }

  const rotuloModo = { igual: 'Divisão igual', cotas: 'Por cotas', manual: 'Divisão manual' };

  container.innerHTML = estado.despesas.map(d => `
    <div class="item-despesa" data-id="${d.id}">
      <div class="item-despesa-topo">
        <div>
          <div class="item-despesa-titulo">${escapeHtml(d.titulo)}</div>
          <div class="item-despesa-meta">
            Pago por ${escapeHtml(d.pago_por_nome)} em ${formatarDataSimples(d.data_pagamento)} · ${rotuloModo[d.modo_divisao]}
          </div>
        </div>
        <div style="display:flex; align-items:center; gap:14px;">
          <div class="item-despesa-valor">${formatarValor(d.valor_total, moeda)}</div>
          ${encerrado ? '' : `<button class="btn-excluir-despesa" data-id="${d.id}">excluir</button>`}
        </div>
      </div>
      <div class="item-despesa-divisoes">
        ${d.divisoes.map(div => `
          <span class="tag-divisao">${escapeHtml(div.participante_nome)}: ${formatarValor(div.valor, moeda)}</span>
        `).join('')}
      </div>
    </div>
  `).join('');

  container.querySelectorAll('.btn-excluir-despesa').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm('Excluir esta despesa?')) return;
      const { ok, data } = await api.excluirDespesa(Number(btn.dataset.id));
      if (!ok) {
        alert(data.erro || 'Erro ao excluir despesa.');
        return;
      }
      estado.despesas = await api.listarDespesas(estado.eventoAtivoId);
      renderizarDespesas();
    });
  });
}

function formatarDataSimples(iso) {
  const [ano, mes, dia] = iso.split('-');
  return `${dia}/${mes}/${ano}`;
}

// =====================================================================
// Relatório
// =====================================================================
async function carregarRelatorio() {
  const relatorio = await api.obterRelatorio(estado.eventoAtivoId);
  const moeda = relatorio.evento.moeda;

  // resumo
  document.getElementById('resumo-grid').innerHTML = `
    <div class="resumo-item">
      <div class="resumo-item-label">Total gasto no evento</div>
      <div class="resumo-item-valor">${formatarValor(relatorio.total_gasto, moeda)}</div>
    </div>
    <div class="resumo-item">
      <div class="resumo-item-label">Despesas lançadas</div>
      <div class="resumo-item-valor">${relatorio.numero_despesas}</div>
    </div>
    <div class="resumo-item">
      <div class="resumo-item-label">Já pago em baixas</div>
      <div class="resumo-item-valor">${formatarValor(relatorio.total_ja_pago_em_baixas, moeda)}</div>
    </div>
  `;

  // acordos internos de grupo (abatimento automático)
  const cardGrupos = document.getElementById('card-grupos-relatorio');
  if (relatorio.grupos && relatorio.grupos.length > 0) {
    cardGrupos.classList.remove('oculto');
    document.getElementById('lista-grupos-relatorio').innerHTML = relatorio.grupos.map(g => `
      <div class="card-grupo-relatorio">
        <div class="card-grupo-relatorio-titulo">
          <span>${escapeHtml(g.nome_grupo)}</span>
          <span class="card-grupo-relatorio-liquido">
            saldo líquido do grupo: ${g.saldo_liquido >= 0 ? '+' : '−'}${formatarValor(Math.abs(g.saldo_liquido), moeda)}
          </span>
        </div>
        ${g.membros.map(m => `
          <div class="card-grupo-relatorio-membro ${m.participante_id === g.representante_id ? 'representante' : ''}">
            <span>${escapeHtml(m.nome)}${m.participante_id === g.representante_id ? ' (representa o grupo nas transações)' : ''}</span>
            <span class="valor">${m.saldo_antes_do_grupo >= 0 ? '+' : '−'}${formatarValor(Math.abs(m.saldo_antes_do_grupo), moeda)}</span>
          </div>
        `).join('')}
      </div>
    `).join('');
  } else {
    cardGrupos.classList.add('oculto');
  }

  // saldos (mostra saldo restante; se já houve baixa parcial ou abatimento de grupo, mostra o original ao lado)
  document.getElementById('lista-saldos').innerHTML = relatorio.saldos.map(s => {
    const teveAjuste = Math.abs(s.saldo) < Math.abs(s.saldo_original) - 0.001;
    const nomeGrupo = s.grupo_id ? relatorio.grupos.find(g => g.grupo_id === s.grupo_id)?.nome_grupo : null;
    return `
    <div class="linha-saldo">
      <span class="linha-saldo-nome">${escapeHtml(s.nome)}${nomeGrupo ? ` <span class="saldo-residual-original">(${escapeHtml(nomeGrupo)})</span>` : ''}</span>
      <span>
        ${teveAjuste ? `<span class="saldo-residual-original">era ${formatarValor(Math.abs(s.saldo_original), moeda)} →</span>` : ''}
        <span class="linha-saldo-valor ${s.status}">
          ${s.status === 'credor' ? '+' : (s.status === 'devedor' ? '−' : '')}${formatarValor(Math.abs(s.saldo), moeda)}
        </span>
      </span>
    </div>
  `;
  }).join('');

  // transações sugeridas
  const containerTransacoes = document.getElementById('lista-transacoes');
  if (relatorio.transacoes_sugeridas.length === 0) {
    containerTransacoes.innerHTML = `
      <div class="tudo-quitado">
        <div class="tudo-quitado-icone">✓</div>
        <div>Tudo certo — ninguém deve nada a ninguém.</div>
      </div>
    `;
  } else {
    containerTransacoes.innerHTML = relatorio.transacoes_sugeridas.map(t => `
      <div class="transacao-card">
        <span class="transacao-nome origem">${escapeHtml(t.de)}</span>
        <div class="transacao-seta">
          <div class="transacao-linha"></div>
          <span class="transacao-valor">${formatarValor(t.valor, moeda)}</span>
          <div class="transacao-linha"></div>
        </div>
        <span class="transacao-nome destino">${escapeHtml(t.para)}</span>
      </div>
    `).join('');
  }

  await renderizarListaPagamentos();
}

// =====================================================================
// Pagamentos (baixas de reembolso)
// =====================================================================
function prepararFormularioPagamento() {
  const participantes = estado.eventoAtivo.participantes;
  const opcoes = participantes.map(p => `<option value="${p.id}">${escapeHtml(p.nome)}</option>`).join('');

  document.getElementById('pagamento-de').innerHTML = opcoes;
  document.getElementById('pagamento-para').innerHTML = opcoes;
  document.getElementById('pagamento-data').valueAsDate = new Date();
  document.getElementById('erro-pagamento').textContent = '';
}

async function renderizarListaPagamentos() {
  const pagamentos = await api.listarPagamentos(estado.eventoAtivoId);
  const moeda = estado.eventoAtivo.moeda;
  const container = document.getElementById('lista-pagamentos');

  if (pagamentos.length === 0) {
    container.innerHTML = '<p class="vazio-mensagem">Nenhum pagamento registrado ainda.</p>';
    return;
  }

  container.innerHTML = pagamentos.map(p => `
    <div class="item-pagamento" data-id="${p.id}">
      <div class="item-pagamento-desc">
        <div><strong>${escapeHtml(p.de_nome)}</strong> pagou <strong>${escapeHtml(p.para_nome)}</strong></div>
        <div class="item-pagamento-meta">
          ${formatarDataSimples(p.data_pagamento)}${p.observacao ? ' · ' + escapeHtml(p.observacao) : ''}
        </div>
      </div>
      <div style="display:flex; align-items:center; gap:14px;">
        <div class="item-pagamento-valor">${formatarValor(p.valor, moeda)}</div>
        <button class="btn-excluir-pagamento" data-id="${p.id}">excluir</button>
      </div>
    </div>
  `).join('');

  container.querySelectorAll('.btn-excluir-pagamento').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm('Excluir este registro de pagamento?')) return;
      await api.excluirPagamento(Number(btn.dataset.id));
      await carregarRelatorio();
    });
  });
}

// =====================================================================
// Geração de imagem (PNG) do relatório para compartilhar no WhatsApp
// =====================================================================
async function gerarImagemRelatorio() {
  const btn = document.getElementById('btn-gerar-imagem');
  const textoOriginal = btn.textContent;
  btn.textContent = 'Gerando imagem...';
  btn.disabled = true;

  // Monta um container temporário fora da tela, com layout próprio
  // (mais legível como imagem do que os cards do app, que têm
  // elementos de interação como botões que não fazem sentido na imagem).
  const relatorio = await api.obterRelatorio(estado.eventoAtivoId);
  const moeda = relatorio.evento.moeda;

  const wrapper = document.createElement('div');
  wrapper.style.position = 'fixed';
  wrapper.style.left = '-9999px';
  wrapper.style.top = '0';
  wrapper.style.width = '480px';
  wrapper.style.fontFamily = "'Inter', sans-serif";
  wrapper.style.background = '#1C1E22';
  wrapper.style.color = '#EDEEF0';
  wrapper.style.padding = '28px';
  wrapper.style.borderRadius = '14px';

  const linhasSaldos = relatorio.saldos.map(s => {
    const cor = s.status === 'credor' ? '#4FB286' : (s.status === 'devedor' ? '#E0764F' : '#9498A1');
    const sinal = s.status === 'credor' ? '+' : (s.status === 'devedor' ? '−' : '');
    return `
      <div style="display:flex; justify-content:space-between; padding:8px 0; border-bottom:1px solid #383C44; font-size:14px;">
        <span>${escapeHtml(s.nome)}</span>
        <span style="font-family:'JetBrains Mono', monospace; font-weight:600; color:${cor};">
          ${sinal}${formatarValor(Math.abs(s.saldo), moeda)}
        </span>
      </div>`;
  }).join('');

  const linhasTransacoes = relatorio.transacoes_sugeridas.length === 0
    ? `<div style="text-align:center; padding:16px 0; color:#9498A1;">✓ Tudo quitado — ninguém deve nada a ninguém.</div>`
    : relatorio.transacoes_sugeridas.map(t => `
      <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; padding:10px 14px; margin-bottom:8px; background:#2B2F36; border-radius:8px; font-size:14px;">
        <span style="color:#E0764F; font-weight:600;">${escapeHtml(t.de)}</span>
        <span style="font-family:'JetBrains Mono', monospace; font-weight:600; background:#24272D; padding:4px 10px; border-radius:999px; white-space:nowrap;">
          → ${formatarValor(t.valor, moeda)} →
        </span>
        <span style="color:#4FB286; font-weight:600;">${escapeHtml(t.para)}</span>
      </div>`).join('');

  const linhasGrupos = (!relatorio.grupos || relatorio.grupos.length === 0)
    ? ''
    : `
    <div style="font-size:13px; font-weight:600; color:#9498A1; text-transform:uppercase; letter-spacing:0.03em; margin-bottom:8px;">
      Acordos internos de grupo
    </div>
    <div style="margin-bottom:20px;">
      ${relatorio.grupos.map(g => `
        <div style="background:#2B2F36; border:1px solid #4FB286; border-radius:8px; padding:12px 14px; margin-bottom:10px;">
          <div style="display:flex; justify-content:space-between; font-size:13.5px; font-weight:600; margin-bottom:6px;">
            <span>${escapeHtml(g.nome_grupo)}</span>
            <span style="font-family:'JetBrains Mono', monospace; color:#4FB286;">
              líquido: ${g.saldo_liquido >= 0 ? '+' : '−'}${formatarValor(Math.abs(g.saldo_liquido), moeda)}
            </span>
          </div>
          ${g.membros.map(m => `
            <div style="display:flex; justify-content:space-between; font-size:12.5px; color:#9498A1; padding:2px 0;">
              <span>${escapeHtml(m.nome)}${m.participante_id === g.representante_id ? ' ★' : ''}</span>
              <span style="font-family:'JetBrains Mono', monospace;">
                ${m.saldo_antes_do_grupo >= 0 ? '+' : '−'}${formatarValor(Math.abs(m.saldo_antes_do_grupo), moeda)}
              </span>
            </div>
          `).join('')}
        </div>
      `).join('')}
    </div>`;

  wrapper.innerHTML = `
    <div style="font-family:'Fraunces', serif; font-size:22px; font-weight:600; margin-bottom:2px;">
      ${escapeHtml(relatorio.evento.titulo)}
    </div>
    <div style="font-size:12.5px; color:#9498A1; margin-bottom:18px;">
      Total gasto: ${formatarValor(relatorio.total_gasto, moeda)} · ${relatorio.numero_despesas} despesa(s)
    </div>
    ${linhasGrupos}
    <div style="font-size:13px; font-weight:600; color:#9498A1; text-transform:uppercase; letter-spacing:0.03em; margin-bottom:8px;">
      Saldo de cada um
    </div>
    <div style="margin-bottom:20px;">${linhasSaldos}</div>
    <div style="font-size:13px; font-weight:600; color:#9498A1; text-transform:uppercase; letter-spacing:0.03em; margin-bottom:10px;">
      Quem paga quem
    </div>
    <div>${linhasTransacoes}</div>
    <div style="text-align:center; font-size:11px; color:#6B7280; margin-top:18px;">Gerado pelo SharePay</div>
  `;

  document.body.appendChild(wrapper);

  try {
    const canvas = await html2canvas(wrapper, { backgroundColor: '#1C1E22', scale: 2 });
    const link = document.createElement('a');
    const nomeArquivo = relatorio.evento.titulo.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    link.download = `relatorio-${nomeArquivo || 'evento'}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  } catch (err) {
    alert('Não foi possível gerar a imagem. Tente novamente.');
    console.error(err);
  } finally {
    document.body.removeChild(wrapper);
    btn.textContent = textoOriginal;
    btn.disabled = false;
  }
}

// =====================================================================
// Listeners globais (tabs, modal de novo evento, exclusão de evento)
// =====================================================================
function configurarListenersGlobais() {
  // tabs do evento ativo
  document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => ativarTab(tab.dataset.tab));
  });

  // adicionar participante (dentro do evento já criado)
  document.getElementById('form-add-participante').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = document.getElementById('input-novo-participante');
    const nome = input.value.trim();
    if (!nome) return;

    const { ok, data } = await api.adicionarParticipante(estado.eventoAtivoId, nome);
    if (!ok) {
      alert(data.erro || 'Erro ao adicionar participante.');
      return;
    }
    estado.eventoAtivo = await api.obterEvento(estado.eventoAtivoId);
    renderizarCabecalhoEvento();
    renderizarParticipantes();
    renderizarGrupos();
    prepararFormularioDespesa();
    input.value = '';
  });

  // ---- Criar grupo ----
  document.getElementById('form-add-grupo').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = document.getElementById('input-novo-grupo');
    const nome = input.value.trim();
    if (!nome) return;

    const { ok, data } = await api.criarGrupo(estado.eventoAtivoId, nome);
    if (!ok) {
      alert(data.erro || 'Erro ao criar grupo.');
      return;
    }
    estado.eventoAtivo = await api.obterEvento(estado.eventoAtivoId);
    renderizarGrupos();
    renderizarParticipantes();
    input.value = '';
  });

  // excluir evento
  document.getElementById('btn-excluir-evento').addEventListener('click', async () => {
    if (!confirm(`Excluir o evento "${estado.eventoAtivo.titulo}"? Essa ação não pode ser desfeita.`)) return;
    await api.excluirEvento(estado.eventoAtivoId);
    estado.eventoAtivoId = null;
    estado.eventoAtivo = null;
    document.getElementById('evento-ativo').classList.add('oculto');
    document.getElementById('estado-vazio').classList.remove('oculto');
    await carregarEventos();
  });

  // ---- Editar título do evento (inline) ----
  document.getElementById('btn-editar-titulo').addEventListener('click', () => {
    document.getElementById('input-editar-titulo').value = estado.eventoAtivo.titulo;
    document.getElementById('evento-titulo-linha').classList.add('oculto');
    document.getElementById('evento-titulo-edicao').classList.remove('oculto');
    document.getElementById('input-editar-titulo').focus();
  });

  document.getElementById('btn-cancelar-titulo').addEventListener('click', () => {
    document.getElementById('evento-titulo-linha').classList.remove('oculto');
    document.getElementById('evento-titulo-edicao').classList.add('oculto');
  });

  document.getElementById('btn-salvar-titulo').addEventListener('click', async () => {
    const novoTitulo = document.getElementById('input-editar-titulo').value.trim();
    if (!novoTitulo) return;

    const { ok, data } = await api.editarEvento(estado.eventoAtivoId, { titulo: novoTitulo });
    if (!ok) {
      alert(data.erro || 'Erro ao editar evento.');
      return;
    }
    estado.eventoAtivo = await api.obterEvento(estado.eventoAtivoId);
    renderizarCabecalhoEvento();
    await carregarEventos();
    document.getElementById('evento-titulo-linha').classList.remove('oculto');
    document.getElementById('evento-titulo-edicao').classList.add('oculto');
  });

  // ---- Encerrar / reabrir lançamentos ----
  document.getElementById('btn-toggle-status').addEventListener('click', async () => {
    const statusAtual = estado.eventoAtivo.status;
    const novoStatus = statusAtual === 'encerrado' ? 'aberto' : 'encerrado';

    if (novoStatus === 'encerrado') {
      if (!confirm('Encerrar os lançamentos deste evento? Você ainda poderá registrar pagamentos depois, mas não poderá mais lançar ou editar despesas até reabrir.')) return;
    }

    const { ok, data } = await api.alterarStatusEvento(estado.eventoAtivoId, novoStatus);
    if (!ok) {
      alert(data.erro || 'Erro ao alterar status do evento.');
      return;
    }
    estado.eventoAtivo = await api.obterEvento(estado.eventoAtivoId);
    renderizarCabecalhoEvento();
    renderizarParticipantes();
    renderizarGrupos();
    renderizarDespesas();
  });

  // ---- Registrar pagamento (baixa de reembolso) ----
  document.getElementById('form-pagamento').addEventListener('submit', async (e) => {
    e.preventDefault();
    const erroEl = document.getElementById('erro-pagamento');
    erroEl.textContent = '';

    const deParticipante = Number(document.getElementById('pagamento-de').value);
    const paraParticipante = Number(document.getElementById('pagamento-para').value);
    const valor = Number(document.getElementById('pagamento-valor').value);
    const dataPagamento = document.getElementById('pagamento-data').value;

    if (deParticipante === paraParticipante) {
      erroEl.textContent = 'Quem pagou e quem recebeu não podem ser a mesma pessoa.';
      return;
    }

    const { ok, data } = await api.registrarPagamento(estado.eventoAtivoId, {
      de_participante: deParticipante,
      para_participante: paraParticipante,
      valor,
      data_pagamento: dataPagamento
    });

    if (!ok) {
      erroEl.textContent = data.erro || 'Erro ao registrar pagamento.';
      return;
    }

    document.getElementById('form-pagamento').reset();
    document.getElementById('pagamento-data').valueAsDate = new Date();
    await carregarRelatorio();
  });

  // ---- Gerar imagem do relatório (para compartilhar no WhatsApp) ----
  document.getElementById('btn-gerar-imagem').addEventListener('click', gerarImagemRelatorio);

  // ---- Modal: novo evento ----
  const modal = document.getElementById('modal-novo-evento');

  document.getElementById('btn-novo-evento').addEventListener('click', () => {
    resetarModalNovoEvento();
    modal.classList.remove('oculto');
  });

  document.getElementById('btn-cancelar-evento').addEventListener('click', () => {
    modal.classList.add('oculto');
  });

  document.getElementById('btn-add-campo-participante').addEventListener('click', () => {
    const container = document.getElementById('lista-novos-participantes');
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'input-participante-novo';
    input.placeholder = 'Nome do participante';
    container.appendChild(input);
    input.focus();
  });

  document.getElementById('form-novo-evento').addEventListener('submit', async (e) => {
    e.preventDefault();
    const erroEl = document.getElementById('erro-novo-evento');
    erroEl.textContent = '';

    const titulo = document.getElementById('novo-evento-titulo').value.trim();
    const moeda = document.getElementById('novo-evento-moeda').value;
    const participantes = Array.from(document.querySelectorAll('.input-participante-novo'))
      .map(el => el.value.trim())
      .filter(Boolean);

    if (participantes.length === 0) {
      erroEl.textContent = 'Informe ao menos um participante.';
      return;
    }

    const { ok, data } = await api.criarEvento({ titulo, moeda, participantes });
    if (!ok) {
      erroEl.textContent = data.erro || 'Erro ao criar evento.';
      return;
    }

    modal.classList.add('oculto');
    await carregarEventos();
    await selecionarEvento(data.id);
  });
}

function resetarModalNovoEvento() {
  document.getElementById('form-novo-evento').reset();
  document.getElementById('erro-novo-evento').textContent = '';
  const container = document.getElementById('lista-novos-participantes');
  container.innerHTML = '<input type="text" class="input-participante-novo" placeholder="Nome do participante">';
}
