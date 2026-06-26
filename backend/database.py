"""
Módulo de acesso ao banco de dados SQLite.
Centraliza conexão, inicialização do schema e helpers de query.
"""
import sqlite3
import os

DB_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'divide_contas.db')
SCHEMA_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'schema.sql')


def get_connection():
    """Retorna uma conexão SQLite com row_factory configurado para dict-like access."""
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init_db():
    """Cria as tabelas do banco caso não existam ainda, e aplica migrações
    leves em bancos de dados já existentes (ex: adicionar colunas novas
    em versões anteriores do schema)."""
    conn = get_connection()
    with open(SCHEMA_PATH, 'r', encoding='utf-8') as f:
        schema = f.read()
    conn.executescript(schema)
    conn.commit()
    _aplicar_migracoes(conn)
    conn.close()


def _aplicar_migracoes(conn):
    """Adiciona colunas/tabelas que podem faltar em bancos criados por
    versões anteriores do app, sem apagar dados existentes."""
    colunas_participantes = [r['name'] for r in conn.execute("PRAGMA table_info(participantes)").fetchall()]
    if 'grupo_id' not in colunas_participantes:
        conn.execute("ALTER TABLE participantes ADD COLUMN grupo_id INTEGER REFERENCES grupos(id)")
        conn.commit()

    colunas_eventos = [r['name'] for r in conn.execute("PRAGMA table_info(eventos)").fetchall()]
    if 'status' not in colunas_eventos:
        conn.execute("ALTER TABLE eventos ADD COLUMN status TEXT NOT NULL DEFAULT 'aberto'")
        conn.commit()


def row_to_dict(row):
    """Converte sqlite3.Row em dict comum."""
    return dict(row) if row else None


def rows_to_list(rows):
    """Converte lista de sqlite3.Row em lista de dicts."""
    return [dict(r) for r in rows]
