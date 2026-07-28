PRAGMA foreign_keys = ON;

-- status do evento:
--   aberto    → lançamentos em andamento, pode adicionar/editar despesas
--   fechado   → lançamentos encerrados manualmente (não aceita mais despesas)
--   quitado   → todos os saldos do "Quem paga quem" chegaram a zero (automático)
--   arquivado → quitado e arquivado manualmente, some da lista principal
CREATE TABLE IF NOT EXISTS eventos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    titulo TEXT NOT NULL,
    moeda TEXT NOT NULL DEFAULT 'BRL',
    status TEXT NOT NULL DEFAULT 'aberto'
        CHECK (status IN ('aberto', 'fechado', 'quitado', 'arquivado')),
    criado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- Grupos: agrupam participantes (ex: "Família Silva").
-- representante_id: fixado quando o evento é fechado. Enquanto aberto,
-- é calculado dinamicamente. Quando fechado, é travado aqui para
-- que os pagamentos subsequentes não mudem quem aparece no relatório.
CREATE TABLE IF NOT EXISTS grupos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    evento_id INTEGER NOT NULL,
    nome TEXT NOT NULL,
    representante_id INTEGER,  -- fixado ao fechar o evento
    criado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (evento_id) REFERENCES eventos(id) ON DELETE CASCADE,
    FOREIGN KEY (representante_id) REFERENCES participantes(id) ON DELETE SET NULL,
    UNIQUE (evento_id, nome)
);

CREATE TABLE IF NOT EXISTS participantes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    evento_id INTEGER NOT NULL,
    nome TEXT NOT NULL,
    grupo_id INTEGER,
    FOREIGN KEY (evento_id) REFERENCES eventos(id) ON DELETE CASCADE,
    FOREIGN KEY (grupo_id) REFERENCES grupos(id) ON DELETE SET NULL,
    UNIQUE (evento_id, nome)
);

CREATE TABLE IF NOT EXISTS despesas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    evento_id INTEGER NOT NULL,
    titulo TEXT NOT NULL,
    valor_total REAL NOT NULL,
    pago_por INTEGER NOT NULL,
    data_pagamento TEXT NOT NULL,
    modo_divisao TEXT NOT NULL CHECK (modo_divisao IN ('igual', 'cotas', 'manual')),
    total_cotas INTEGER,
    criado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (evento_id) REFERENCES eventos(id) ON DELETE CASCADE,
    FOREIGN KEY (pago_por) REFERENCES participantes(id) ON DELETE RESTRICT
);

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

CREATE INDEX IF NOT EXISTS idx_grupos_evento ON grupos(evento_id);
CREATE INDEX IF NOT EXISTS idx_participantes_evento ON participantes(evento_id);
CREATE INDEX IF NOT EXISTS idx_despesas_evento ON despesas(evento_id);
CREATE INDEX IF NOT EXISTS idx_divisoes_despesa ON divisoes(despesa_id);
CREATE INDEX IF NOT EXISTS idx_pagamentos_evento ON pagamentos(evento_id);
