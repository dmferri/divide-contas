import sqlite3
import os

DB_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'sharepay.db')
SCHEMA_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'schema.sql')


def get_connection():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init_db():
    conn = get_connection()
    with open(SCHEMA_PATH, 'r', encoding='utf-8') as f:
        conn.executescript(f.read())
    conn.commit()
    _migrar(conn)
    conn.close()


def _migrar(conn):
    """Adiciona colunas/tabelas ausentes em bancos criados por versões anteriores."""
    tabelas = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}

    # tabela grupos
    if 'grupos' in tabelas:
        cols_grupos = {r['name'] for r in conn.execute("PRAGMA table_info(grupos)")}
        if 'representante_id' not in cols_grupos:
            conn.execute("ALTER TABLE grupos ADD COLUMN representante_id INTEGER REFERENCES participantes(id) ON DELETE SET NULL")

    # tabela participantes
    if 'participantes' in tabelas:
        cols_part = {r['name'] for r in conn.execute("PRAGMA table_info(participantes)")}
        if 'grupo_id' not in cols_part:
            conn.execute("ALTER TABLE participantes ADD COLUMN grupo_id INTEGER REFERENCES grupos(id) ON DELETE SET NULL")

    # tabela eventos — status e novos valores válidos
    if 'eventos' in tabelas:
        cols_ev = {r['name'] for r in conn.execute("PRAGMA table_info(eventos)")}
        if 'status' not in cols_ev:
            conn.execute("ALTER TABLE eventos ADD COLUMN status TEXT NOT NULL DEFAULT 'aberto'")
        # migrar 'encerrado' (nome antigo) para 'fechado'
        conn.execute("UPDATE eventos SET status = 'fechado' WHERE status = 'encerrado'")

    conn.commit()


def row_to_dict(row):
    return dict(row) if row else None


def rows_to_list(rows):
    return [dict(r) for r in rows]
