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
    return fetch(`/api/despesas/${id}`, { method: 'DELETE' });
  },
  async obterRelatorio(eventoId) {
    const r = await fetch(`/api/eventos/${eventoId}/relatorio`);
    return r.json();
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
  prepararFormularioDespesa();
  renderizarDespesas();
  ativarTab('participantes');
}

function renderizarCabecalhoEvento() {
  const ev = estado.eventoAtivo;
  document.getElementById('evento-titulo').textContent = ev.titulo;
  document.getElementById('evento-meta').textContent =
    `${ev.participantes.length} participante(s) · moeda ${ev.moeda}`;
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
  lista.innerHTML = '';
  for (const p of estado.eventoAtivo.participantes) {
    const li = document.createElement('li');
    li.innerHTML = `
      <span class="avatar-inicial">${iniciais(p.nome)}</span>
      <span>${escapeHtml(p.nome)}</span>
    `;
    lista.appendChild(li);
  }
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
          <button class="btn-excluir-despesa" data-id="${d.id}">excluir</button>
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
      await api.excluirDespesa(Number(btn.dataset.id));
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
  `;

  // saldos
  document.getElementById('lista-saldos').innerHTML = relatorio.saldos.map(s => `
    <div class="linha-saldo">
      <span class="linha-saldo-nome">${escapeHtml(s.nome)}</span>
      <span class="linha-saldo-valor ${s.status}">
        ${s.status === 'credor' ? '+' : (s.status === 'devedor' ? '−' : '')}${formatarValor(Math.abs(s.saldo), moeda)}
      </span>
    </div>
  `).join('');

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
    prepararFormularioDespesa();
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
