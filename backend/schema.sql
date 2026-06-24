-- Schema do banco de dados para a aplicação de divisão de contas

PRAGMA foreign_keys = ON;

-- Eventos: cada evento tem título, moeda e está associado a participantes
CREATE TABLE IF NOT EXISTS eventos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    titulo TEXT NOT NULL,
    moeda TEXT NOT NULL DEFAULT 'BRL',
    criado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- Participantes de um evento (nomes simples, escopados ao evento)
CREATE TABLE IF NOT EXISTS participantes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    evento_id INTEGER NOT NULL,
    nome TEXT NOT NULL,
    FOREIGN KEY (evento_id) REFERENCES eventos(id) ON DELETE CASCADE,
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
