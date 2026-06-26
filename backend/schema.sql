-- Schema do banco de dados para a aplicação de divisão de contas

PRAGMA foreign_keys = ON;

-- Eventos: cada evento tem título, moeda e está associado a participantes
-- status: 'aberto' permite lançar/editar despesas; 'encerrado' bloqueia despesas
--         mas ainda permite registrar pagamentos (baixas) nos reembolsos.
CREATE TABLE IF NOT EXISTS eventos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    titulo TEXT NOT NULL,
    moeda TEXT NOT NULL DEFAULT 'BRL',
    status TEXT NOT NULL DEFAULT 'aberto' CHECK (status IN ('aberto', 'encerrado')),
    criado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- Grupos: agrupam participantes dentro de um evento (ex: "Família Silva").
-- Cada participante pertence a no máximo 1 grupo. No relatório final,
-- saldos de membros do mesmo grupo são abatidos entre si antes de entrar
-- na simplificação de dívidas com o restante dos participantes.
CREATE TABLE IF NOT EXISTS grupos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    evento_id INTEGER NOT NULL,
    nome TEXT NOT NULL,
    criado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (evento_id) REFERENCES eventos(id) ON DELETE CASCADE,
    UNIQUE (evento_id, nome)
);

CREATE INDEX IF NOT EXISTS idx_grupos_evento ON grupos(evento_id);

-- Participantes de um evento (nomes simples, escopados ao evento)
CREATE TABLE IF NOT EXISTS participantes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    evento_id INTEGER NOT NULL,
    nome TEXT NOT NULL,
    grupo_id INTEGER,
    FOREIGN KEY (evento_id) REFERENCES eventos(id) ON DELETE CASCADE,
    FOREIGN KEY (grupo_id) REFERENCES grupos(id) ON DELETE SET NULL,
    UNIQUE (evento_id, nome)
);

-- Despesas lançadas dentro de um evento
CREATE TABLE IF NOT EXISTS despesas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    evento_id INTEGER NOT NULL,
    titulo TEXT NOT NULL,
    valor_total REAL NOT NULL,
    pago_por INTEGER NOT NULL,           -- participante_id que pagou
    data_pagamento TEXT NOT NULL,        -- data informada pelo usuário (ISO yyyy-mm-dd)
    modo_divisao TEXT NOT NULL CHECK (modo_divisao IN ('igual', 'cotas', 'manual')),
    total_cotas INTEGER,                 -- usado apenas quando modo_divisao = 'cotas'
    criado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (evento_id) REFERENCES eventos(id) ON DELETE CASCADE,
    FOREIGN KEY (pago_por) REFERENCES participantes(id) ON DELETE RESTRICT
);

-- Divisão da despesa entre os participantes selecionados
-- valor: quanto aquele participante deve daquela despesa específica
-- cotas: número de cotas atribuídas (apenas relevante no modo 'cotas', informativo)
CREATE TABLE IF NOT EXISTS divisoes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    despesa_id INTEGER NOT NULL,
    participante_id INTEGER NOT NULL,
    valor REAL NOT NULL,
    cotas INTEGER,
    FOREIGN KEY (despesa_id) REFERENCES despesas(id) ON DELETE CASCADE,
    FOREIGN KEY (participante_id) REFERENCES participantes(id) ON DELETE CASCADE,
    UNIQUE (despesa_id, participante_id)
);

CREATE INDEX IF NOT EXISTS idx_participantes_evento ON participantes(evento_id);
CREATE INDEX IF NOT EXISTS idx_despesas_evento ON despesas(evento_id);
CREATE INDEX IF NOT EXISTS idx_divisoes_despesa ON divisoes(despesa_id);

-- Pagamentos: registra baixas (parciais ou totais) de reembolsos entre participantes.
-- Cada linha representa "de_participante pagou X para_participante em uma data".
-- Esses valores são abatidos do saldo calculado a partir das despesas.
CREATE TABLE IF NOT EXISTS pagamentos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    evento_id INTEGER NOT NULL,
    de_participante INTEGER NOT NULL,
    para_participante INTEGER NOT NULL,
    valor REAL NOT NULL,
    data_pagamento TEXT NOT NULL,
    observacao TEXT,
    criado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (evento_id) REFERENCES eventos(id) ON DELETE CASCADE,
    FOREIGN KEY (de_participante) REFERENCES participantes(id) ON DELETE RESTRICT,
    FOREIGN KEY (para_participante) REFERENCES participantes(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_pagamentos_evento ON pagamentos(evento_id);
