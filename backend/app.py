"""SharePay — API Flask + frontend estático."""
from flask import Flask, jsonify, request, send_from_directory
import os

from database import get_connection, init_db, row_to_dict, rows_to_list
from divisao import (
    dividir_igualmente, dividir_por_cotas, validar_divisao_manual,
    calcular_saldos, aplicar_pagamentos, aplicar_abatimento_grupos,
    simplificar_dividas, calcular_representante, todos_quitados,
    DivisaoInvalidaError, reais_para_centavos, centavos_para_reais
)

FRONTEND_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'frontend')
app = Flask(__name__, static_folder=FRONTEND_DIR, static_url_path='')


# ── helpers ─────────────────────────────────────────────────────────────────

def _status_evento(conn, evento_id):
    row = conn.execute("SELECT status FROM eventos WHERE id=?", (evento_id,)).fetchone()
    return row['status'] if row else None

def _pode_editar(conn, evento_id):
    return _status_evento(conn, evento_id) == 'aberto'

def _pode_registrar_pagamento(conn, evento_id):
    return _status_evento(conn, evento_id) in ('fechado', 'quitado')

def _verificar_quitado(conn, evento_id):
    """
    Recalcula saldos e, se tudo estiver zerado, marca o evento como 'quitado'.
    Também fixa os representantes de grupo se ainda não estiverem fixados.
    """
    status = _status_evento(conn, evento_id)
    if status not in ('fechado', 'quitado'):
        return

    participantes = rows_to_list(conn.execute(
        "SELECT id, grupo_id FROM participantes WHERE evento_id=?", (evento_id,)).fetchall())
    pids = [p['id'] for p in participantes]
    grupo_por_p = {p['id']: p['grupo_id'] for p in participantes if p['grupo_id']}

    despesas_rows = rows_to_list(conn.execute(
        "SELECT id, pago_por, valor_total FROM despesas WHERE evento_id=?", (evento_id,)).fetchall())
    despesas = []
    for d in despesas_rows:
        divs = rows_to_list(conn.execute(
            "SELECT participante_id, valor FROM divisoes WHERE despesa_id=?", (d['id'],)).fetchall())
        despesas.append({
            "pago_por": d['pago_por'],
            "valor_total_centavos": reais_para_centavos(d['valor_total']),
            "divisao": {dv['participante_id']: reais_para_centavos(dv['valor']) for dv in divs}
        })

    pagamentos_rows = rows_to_list(conn.execute(
        "SELECT de_participante, para_participante, valor FROM pagamentos WHERE evento_id=?",
        (evento_id,)).fetchall())
    pagamentos = [{"de": p['de_participante'], "para": p['para_participante'],
                   "valor_centavos": reais_para_centavos(p['valor'])} for p in pagamentos_rows]

    saldos_despesas = calcular_saldos(pids, despesas)
    saldos_pos_pag = aplicar_pagamentos(saldos_despesas, pagamentos)

    # representantes fixados no banco
    grupos_rows = rows_to_list(conn.execute(
        "SELECT id, representante_id FROM grupos WHERE evento_id=?", (evento_id,)).fetchall())
    rep_fixo = {g['id']: g['representante_id'] for g in grupos_rows if g['representante_id']}

    saldos_adj, _ = aplicar_abatimento_grupos(saldos_pos_pag, grupo_por_p, rep_fixo or None)

    if todos_quitados(saldos_adj):
        conn.execute("UPDATE eventos SET status='quitado' WHERE id=? AND status='fechado'",
                     (evento_id,))
        conn.commit()


# ── frontend ─────────────────────────────────────────────────────────────────

@app.route('/')
def index():
    return send_from_directory(FRONTEND_DIR, 'index.html')


# ── eventos ──────────────────────────────────────────────────────────────────

@app.route('/api/eventos', methods=['GET'])
def listar_eventos():
    conn = get_connection()
    # retorna ativos (aberto/fechado/quitado) e arquivados separados
    ativos = rows_to_list(conn.execute(
        "SELECT * FROM eventos WHERE status != 'arquivado' ORDER BY criado_em DESC").fetchall())
    arquivados = rows_to_list(conn.execute(
        "SELECT * FROM eventos WHERE status = 'arquivado' ORDER BY criado_em DESC").fetchall())
    conn.close()
    return jsonify({"ativos": ativos, "arquivados": arquivados})


@app.route('/api/eventos', methods=['POST'])
def criar_evento():
    data = request.get_json()
    titulo = (data.get('titulo') or '').strip()
    moeda = (data.get('moeda') or 'BRL').strip()
    participantes = [p.strip() for p in (data.get('participantes') or []) if str(p).strip()]

    if not titulo:
        return jsonify({"erro": "Título obrigatório."}), 400
    if not participantes:
        return jsonify({"erro": "Informe ao menos um participante."}), 400
    if len(participantes) != len(set(participantes)):
        return jsonify({"erro": "Nomes de participantes devem ser únicos."}), 400

    conn = get_connection()
    cur = conn.execute("INSERT INTO eventos (titulo, moeda) VALUES (?,?)", (titulo, moeda))
    eid = cur.lastrowid
    for nome in participantes:
        conn.execute("INSERT INTO participantes (evento_id, nome) VALUES (?,?)", (eid, nome))
    conn.commit()
    evento = row_to_dict(conn.execute("SELECT * FROM eventos WHERE id=?", (eid,)).fetchone())
    conn.close()
    return jsonify(evento), 201


@app.route('/api/eventos/<int:eid>', methods=['GET'])
def obter_evento(eid):
    conn = get_connection()
    evento = row_to_dict(conn.execute("SELECT * FROM eventos WHERE id=?", (eid,)).fetchone())
    if not evento:
        conn.close()
        return jsonify({"erro": "Evento não encontrado."}), 404
    evento['participantes'] = rows_to_list(conn.execute(
        "SELECT * FROM participantes WHERE evento_id=? ORDER BY id", (eid,)).fetchall())
    evento['grupos'] = rows_to_list(conn.execute(
        "SELECT * FROM grupos WHERE evento_id=? ORDER BY id", (eid,)).fetchall())
    conn.close()
    return jsonify(evento)


@app.route('/api/eventos/<int:eid>', methods=['PUT'])
def editar_evento(eid):
    data = request.get_json()
    conn = get_connection()
    ev = row_to_dict(conn.execute("SELECT * FROM eventos WHERE id=?", (eid,)).fetchone())
    if not ev:
        conn.close()
        return jsonify({"erro": "Evento não encontrado."}), 404
    titulo = (data.get('titulo') or ev['titulo']).strip()
    moeda = (data.get('moeda') or ev['moeda']).strip()
    if not titulo:
        conn.close()
        return jsonify({"erro": "Título não pode ficar em branco."}), 400
    conn.execute("UPDATE eventos SET titulo=?, moeda=? WHERE id=?", (titulo, moeda, eid))
    conn.commit()
    resultado = row_to_dict(conn.execute("SELECT * FROM eventos WHERE id=?", (eid,)).fetchone())
    conn.close()
    return jsonify(resultado)


@app.route('/api/eventos/<int:eid>/status', methods=['PUT'])
def alterar_status(eid):
    """
    Transições permitidas:
      aberto   → fechado  (encerrar lançamentos manualmente)
      fechado  → aberto   (reabrir)
      quitado  → aberto   (reabrir para corrigir algo)
      quitado  → arquivado
      arquivado → quitado (desarquivar)
    """
    data = request.get_json()
    novo = data.get('status')
    validos = ('aberto', 'fechado', 'quitado', 'arquivado')
    if novo not in validos:
        return jsonify({"erro": f"Status inválido. Use: {validos}"}), 400

    conn = get_connection()
    ev = row_to_dict(conn.execute("SELECT * FROM eventos WHERE id=?", (eid,)).fetchone())
    if not ev:
        conn.close()
        return jsonify({"erro": "Evento não encontrado."}), 404

    atual = ev['status']
    transicoes_validas = {
        'aberto': ['fechado'],
        'fechado': ['aberto', 'quitado'],
        'quitado': ['aberto', 'arquivado'],
        'arquivado': ['quitado'],
    }
    if novo not in transicoes_validas.get(atual, []):
        conn.close()
        return jsonify({"erro": f"Não é possível mudar de '{atual}' para '{novo}'."}), 400

    # Ao fechar: fixa representantes de grupo
    if novo == 'fechado':
        _fixar_representantes(conn, eid)

    conn.execute("UPDATE eventos SET status=? WHERE id=?", (novo, eid))
    conn.commit()
    resultado = row_to_dict(conn.execute("SELECT * FROM eventos WHERE id=?", (eid,)).fetchone())
    conn.close()
    return jsonify(resultado)


def _fixar_representantes(conn, evento_id):
    """Calcula e salva o representante de cada grupo no momento do fechamento."""
    participantes = rows_to_list(conn.execute(
        "SELECT id, grupo_id FROM participantes WHERE evento_id=?", (evento_id,)).fetchall())
    pids = [p['id'] for p in participantes]
    grupo_por_p = {p['id']: p['grupo_id'] for p in participantes if p['grupo_id']}

    despesas_rows = rows_to_list(conn.execute(
        "SELECT id, pago_por, valor_total FROM despesas WHERE evento_id=?", (evento_id,)).fetchall())
    despesas = []
    for d in despesas_rows:
        divs = rows_to_list(conn.execute(
            "SELECT participante_id, valor FROM divisoes WHERE despesa_id=?", (d['id'],)).fetchall())
        despesas.append({
            "pago_por": d['pago_por'],
            "valor_total_centavos": reais_para_centavos(d['valor_total']),
            "divisao": {dv['participante_id']: reais_para_centavos(dv['valor']) for dv in divs}
        })

    saldos = calcular_saldos(pids, despesas)

    membros_por_grupo = {}
    for pid, gid in grupo_por_p.items():
        membros_por_grupo.setdefault(gid, []).append(pid)

    for gid, membros in membros_por_grupo.items():
        if len(membros) >= 2:
            rep = calcular_representante(membros, saldos)
            conn.execute("UPDATE grupos SET representante_id=? WHERE id=?", (rep, gid))

    conn.commit()


@app.route('/api/eventos/<int:eid>', methods=['DELETE'])
def excluir_evento(eid):
    conn = get_connection()
    conn.execute("DELETE FROM eventos WHERE id=?", (eid,))
    conn.commit()
    conn.close()
    return '', 204


# ── participantes ────────────────────────────────────────────────────────────

@app.route('/api/eventos/<int:eid>/participantes', methods=['POST'])
def adicionar_participante(eid):
    data = request.get_json()
    nome = (data.get('nome') or '').strip()
    if not nome:
        return jsonify({"erro": "Nome obrigatório."}), 400
    conn = get_connection()
    if not _pode_editar(conn, eid):
        conn.close()
        return jsonify({"erro": "Evento não está aberto para edições."}), 400
    try:
        cur = conn.execute("INSERT INTO participantes (evento_id, nome) VALUES (?,?)", (eid, nome))
        conn.commit()
        p = row_to_dict(conn.execute("SELECT * FROM participantes WHERE id=?", (cur.lastrowid,)).fetchone())
        conn.close()
        return jsonify(p), 201
    except Exception:
        conn.close()
        return jsonify({"erro": "Já existe um participante com esse nome."}), 400


@app.route('/api/participantes/<int:pid>', methods=['PUT'])
def editar_participante(pid):
    data = request.get_json()
    nome = (data.get('nome') or '').strip()
    if not nome:
        return jsonify({"erro": "Nome obrigatório."}), 400
    conn = get_connection()
    p = row_to_dict(conn.execute("SELECT * FROM participantes WHERE id=?", (pid,)).fetchone())
    if not p:
        conn.close()
        return jsonify({"erro": "Participante não encontrado."}), 404
    if not _pode_editar(conn, p['evento_id']):
        conn.close()
        return jsonify({"erro": "Evento não está aberto para edições."}), 400
    try:
        conn.execute("UPDATE participantes SET nome=? WHERE id=?", (nome, pid))
        conn.commit()
        resultado = row_to_dict(conn.execute("SELECT * FROM participantes WHERE id=?", (pid,)).fetchone())
        conn.close()
        return jsonify(resultado)
    except Exception:
        conn.close()
        return jsonify({"erro": "Já existe um participante com esse nome."}), 400


@app.route('/api/participantes/<int:pid>', methods=['DELETE'])
def excluir_participante(pid):
    conn = get_connection()
    p = row_to_dict(conn.execute("SELECT * FROM participantes WHERE id=?", (pid,)).fetchone())
    if not p:
        conn.close()
        return jsonify({"erro": "Participante não encontrado."}), 404
    if not _pode_editar(conn, p['evento_id']):
        conn.close()
        return jsonify({"erro": "Evento não está aberto para edições."}), 400
    tem = (
        conn.execute("SELECT 1 FROM despesas WHERE pago_por=? LIMIT 1", (pid,)).fetchone() or
        conn.execute("SELECT 1 FROM divisoes WHERE participante_id=? LIMIT 1", (pid,)).fetchone() or
        conn.execute("SELECT 1 FROM pagamentos WHERE de_participante=? OR para_participante=? LIMIT 1", (pid, pid)).fetchone()
    )
    if tem:
        conn.close()
        return jsonify({"erro": f"Não é possível remover '{p['nome']}': há despesas/pagamentos vinculados."}), 400
    conn.execute("DELETE FROM participantes WHERE id=?", (pid,))
    conn.commit()
    conn.close()
    return '', 204


@app.route('/api/participantes/<int:pid>/grupo', methods=['PUT'])
def atribuir_grupo(pid):
    data = request.get_json()
    grupo_id = data.get('grupo_id')
    conn = get_connection()
    p = row_to_dict(conn.execute("SELECT * FROM participantes WHERE id=?", (pid,)).fetchone())
    if not p:
        conn.close()
        return jsonify({"erro": "Participante não encontrado."}), 404
    if not _pode_editar(conn, p['evento_id']):
        conn.close()
        return jsonify({"erro": "Evento não está aberto para edições."}), 400
    if grupo_id is not None:
        g = conn.execute("SELECT id FROM grupos WHERE id=? AND evento_id=?", (grupo_id, p['evento_id'])).fetchone()
        if not g:
            conn.close()
            return jsonify({"erro": "Grupo não encontrado neste evento."}), 404
    conn.execute("UPDATE participantes SET grupo_id=? WHERE id=?", (grupo_id, pid))
    conn.commit()
    resultado = row_to_dict(conn.execute("SELECT * FROM participantes WHERE id=?", (pid,)).fetchone())
    conn.close()
    return jsonify(resultado)


# ── grupos ───────────────────────────────────────────────────────────────────

@app.route('/api/eventos/<int:eid>/grupos', methods=['POST'])
def criar_grupo(eid):
    data = request.get_json()
    nome = (data.get('nome') or '').strip()
    if not nome:
        return jsonify({"erro": "Nome do grupo obrigatório."}), 400
    conn = get_connection()
    if not _pode_editar(conn, eid):
        conn.close()
        return jsonify({"erro": "Evento não está aberto para edições."}), 400
    try:
        cur = conn.execute("INSERT INTO grupos (evento_id, nome) VALUES (?,?)", (eid, nome))
        conn.commit()
        g = row_to_dict(conn.execute("SELECT * FROM grupos WHERE id=?", (cur.lastrowid,)).fetchone())
        conn.close()
        return jsonify(g), 201
    except Exception:
        conn.close()
        return jsonify({"erro": "Já existe um grupo com esse nome."}), 400


@app.route('/api/grupos/<int:gid>', methods=['PUT'])
def editar_grupo(gid):
    data = request.get_json()
    nome = (data.get('nome') or '').strip()
    if not nome:
        return jsonify({"erro": "Nome obrigatório."}), 400
    conn = get_connection()
    g = row_to_dict(conn.execute("SELECT * FROM grupos WHERE id=?", (gid,)).fetchone())
    if not g:
        conn.close()
        return jsonify({"erro": "Grupo não encontrado."}), 404
    if not _pode_editar(conn, g['evento_id']):
        conn.close()
        return jsonify({"erro": "Evento não está aberto para edições."}), 400
    try:
        conn.execute("UPDATE grupos SET nome=? WHERE id=?", (nome, gid))
        conn.commit()
        resultado = row_to_dict(conn.execute("SELECT * FROM grupos WHERE id=?", (gid,)).fetchone())
        conn.close()
        return jsonify(resultado)
    except Exception:
        conn.close()
        return jsonify({"erro": "Já existe um grupo com esse nome."}), 400


@app.route('/api/grupos/<int:gid>', methods=['DELETE'])
def excluir_grupo(gid):
    conn = get_connection()
    g = row_to_dict(conn.execute("SELECT * FROM grupos WHERE id=?", (gid,)).fetchone())
    if not g:
        conn.close()
        return jsonify({"erro": "Grupo não encontrado."}), 404
    if not _pode_editar(conn, g['evento_id']):
        conn.close()
        return jsonify({"erro": "Evento não está aberto para edições."}), 400
    conn.execute("DELETE FROM grupos WHERE id=?", (gid,))
    conn.commit()
    conn.close()
    return '', 204


# ── despesas ─────────────────────────────────────────────────────────────────

def _calcular_divisao(data, valor_total_centavos):
    """Lógica comum de cálculo de divisão usada em criar e editar despesas."""
    modo = data.get('modo_divisao')
    selecionados = data.get('participantes_selecionados') or []
    if not selecionados:
        raise DivisaoInvalidaError("Selecione ao menos um participante.")

    if modo == 'igual':
        return dividir_igualmente(valor_total_centavos, selecionados), None, {}
    elif modo == 'cotas':
        total_cotas = data.get('total_cotas')
        cotas_raw = data.get('cotas_por_participante') or {}
        cotas = {int(k): int(v) for k, v in cotas_raw.items()}
        if not total_cotas or total_cotas <= 0:
            raise DivisaoInvalidaError("Informe o total de cotas.")
        return dividir_por_cotas(valor_total_centavos, cotas, total_cotas), total_cotas, cotas
    elif modo == 'manual':
        vals_raw = data.get('valores_manuais') or {}
        vals = {int(k): reais_para_centavos(float(v)) for k, v in vals_raw.items()}
        validar_divisao_manual(valor_total_centavos, vals)
        return vals, None, {}
    else:
        raise DivisaoInvalidaError("Modo de divisão inválido.")


@app.route('/api/eventos/<int:eid>/despesas', methods=['GET'])
def listar_despesas(eid):
    conn = get_connection()
    despesas = rows_to_list(conn.execute(
        "SELECT * FROM despesas WHERE evento_id=? ORDER BY data_pagamento DESC, id DESC",
        (eid,)).fetchall())
    for d in despesas:
        d['divisoes'] = rows_to_list(conn.execute(
            """SELECT dv.*, p.nome as participante_nome
               FROM divisoes dv JOIN participantes p ON p.id=dv.participante_id
               WHERE dv.despesa_id=?""", (d['id'],)).fetchall())
        pagador = conn.execute("SELECT nome FROM participantes WHERE id=?", (d['pago_por'],)).fetchone()
        d['pago_por_nome'] = pagador['nome'] if pagador else None
    conn.close()
    return jsonify(despesas)


@app.route('/api/eventos/<int:eid>/despesas', methods=['POST'])
def criar_despesa(eid):
    data = request.get_json()
    titulo = (data.get('titulo') or '').strip()
    valor_total = data.get('valor_total')
    pago_por = data.get('pago_por')
    data_pag = (data.get('data_pagamento') or '').strip()
    modo = data.get('modo_divisao')

    if not titulo: return jsonify({"erro": "Título obrigatório."}), 400
    if not valor_total or valor_total <= 0: return jsonify({"erro": "Valor deve ser > 0."}), 400
    if not pago_por: return jsonify({"erro": "Informe quem pagou."}), 400
    if not data_pag: return jsonify({"erro": "Data obrigatória."}), 400
    if modo not in ('igual', 'cotas', 'manual'): return jsonify({"erro": "Modo inválido."}), 400

    conn = get_connection()
    if not _pode_editar(conn, eid):
        conn.close()
        return jsonify({"erro": "Evento não está aberto para lançamento de despesas."}), 400

    try:
        vtc = reais_para_centavos(valor_total)
        divisao, total_cotas, cotas_por_p = _calcular_divisao(data, vtc)
    except DivisaoInvalidaError as e:
        conn.close()
        return jsonify({"erro": str(e)}), 400

    cur = conn.execute(
        "INSERT INTO despesas (evento_id, titulo, valor_total, pago_por, data_pagamento, modo_divisao, total_cotas) VALUES (?,?,?,?,?,?,?)",
        (eid, titulo, valor_total, pago_por, data_pag, modo, total_cotas))
    did = cur.lastrowid
    for pid, val in divisao.items():
        cotas = cotas_por_p.get(pid) if modo == 'cotas' else None
        conn.execute("INSERT INTO divisoes (despesa_id, participante_id, valor, cotas) VALUES (?,?,?,?)",
                     (did, pid, centavos_para_reais(val), cotas))
    conn.commit()
    d = row_to_dict(conn.execute("SELECT * FROM despesas WHERE id=?", (did,)).fetchone())
    conn.close()
    return jsonify(d), 201


@app.route('/api/despesas/<int:did>', methods=['PUT'])
def editar_despesa(did):
    """Edita uma despesa completa (título, valor, pagador, data, divisão)."""
    data = request.get_json()
    conn = get_connection()
    despesa = row_to_dict(conn.execute("SELECT * FROM despesas WHERE id=?", (did,)).fetchone())
    if not despesa:
        conn.close()
        return jsonify({"erro": "Despesa não encontrada."}), 404
    if not _pode_editar(conn, despesa['evento_id']):
        conn.close()
        return jsonify({"erro": "Evento não está aberto para edições."}), 400

    titulo = (data.get('titulo') or '').strip()
    valor_total = data.get('valor_total')
    pago_por = data.get('pago_por')
    data_pag = (data.get('data_pagamento') or '').strip()
    modo = data.get('modo_divisao')

    if not titulo: return jsonify({"erro": "Título obrigatório."}), 400
    if not valor_total or valor_total <= 0: return jsonify({"erro": "Valor deve ser > 0."}), 400
    if not pago_por: return jsonify({"erro": "Informe quem pagou."}), 400
    if not data_pag: return jsonify({"erro": "Data obrigatória."}), 400
    if modo not in ('igual', 'cotas', 'manual'): return jsonify({"erro": "Modo inválido."}), 400

    try:
        vtc = reais_para_centavos(valor_total)
        divisao, total_cotas, cotas_por_p = _calcular_divisao(data, vtc)
    except DivisaoInvalidaError as e:
        conn.close()
        return jsonify({"erro": str(e)}), 400

    conn.execute(
        "UPDATE despesas SET titulo=?, valor_total=?, pago_por=?, data_pagamento=?, modo_divisao=?, total_cotas=? WHERE id=?",
        (titulo, valor_total, pago_por, data_pag, modo, total_cotas, did))
    conn.execute("DELETE FROM divisoes WHERE despesa_id=?", (did,))
    for pid, val in divisao.items():
        cotas = cotas_por_p.get(pid) if modo == 'cotas' else None
        conn.execute("INSERT INTO divisoes (despesa_id, participante_id, valor, cotas) VALUES (?,?,?,?)",
                     (did, pid, centavos_para_reais(val), cotas))
    conn.commit()
    resultado = row_to_dict(conn.execute("SELECT * FROM despesas WHERE id=?", (did,)).fetchone())
    conn.close()
    return jsonify(resultado)


@app.route('/api/despesas/<int:did>', methods=['DELETE'])
def excluir_despesa(did):
    conn = get_connection()
    d = row_to_dict(conn.execute("SELECT * FROM despesas WHERE id=?", (did,)).fetchone())
    if not d:
        conn.close()
        return jsonify({"erro": "Despesa não encontrada."}), 404
    if not _pode_editar(conn, d['evento_id']):
        conn.close()
        return jsonify({"erro": "Evento não está aberto para edições."}), 400
    conn.execute("DELETE FROM despesas WHERE id=?", (did,))
    conn.commit()
    conn.close()
    return '', 204


# ── pagamentos ───────────────────────────────────────────────────────────────

@app.route('/api/eventos/<int:eid>/pagamentos', methods=['GET'])
def listar_pagamentos(eid):
    conn = get_connection()
    rows = rows_to_list(conn.execute(
        """SELECT p.*, d.nome as de_nome, pa.nome as para_nome
           FROM pagamentos p
           JOIN participantes d ON d.id=p.de_participante
           JOIN participantes pa ON pa.id=p.para_participante
           WHERE p.evento_id=? ORDER BY p.data_pagamento DESC, p.id DESC""",
        (eid,)).fetchall())
    conn.close()
    return jsonify(rows)


@app.route('/api/eventos/<int:eid>/pagamentos', methods=['POST'])
def registrar_pagamento(eid):
    data = request.get_json()
    de = data.get('de_participante')
    para = data.get('para_participante')
    valor = data.get('valor')
    data_pag = (data.get('data_pagamento') or '').strip()
    obs = (data.get('observacao') or '').strip() or None

    if not de or not para: return jsonify({"erro": "Informe quem pagou e quem recebeu."}), 400
    if de == para: return jsonify({"erro": "Pagador e recebedor não podem ser a mesma pessoa."}), 400
    if not valor or valor <= 0: return jsonify({"erro": "Valor deve ser > 0."}), 400
    if not data_pag: return jsonify({"erro": "Data obrigatória."}), 400

    conn = get_connection()
    if not _pode_registrar_pagamento(conn, eid):
        conn.close()
        return jsonify({"erro": "Pagamentos só podem ser registrados em eventos fechados ou quitados."}), 400

    cur = conn.execute(
        "INSERT INTO pagamentos (evento_id, de_participante, para_participante, valor, data_pagamento, observacao) VALUES (?,?,?,?,?,?)",
        (eid, de, para, valor, data_pag, obs))
    conn.commit()

    # verificar se ficou quitado após esse pagamento
    _verificar_quitado(conn, eid)

    resultado = row_to_dict(conn.execute("SELECT * FROM pagamentos WHERE id=?", (cur.lastrowid,)).fetchone())
    conn.close()
    return jsonify(resultado), 201


@app.route('/api/pagamentos/<int:pid>', methods=['DELETE'])
def excluir_pagamento(pid):
    conn = get_connection()
    p = row_to_dict(conn.execute("SELECT * FROM pagamentos WHERE id=?", (pid,)).fetchone())
    if not p:
        conn.close()
        return jsonify({"erro": "Pagamento não encontrado."}), 404
    conn.execute("DELETE FROM pagamentos WHERE id=?", (pid,))
    conn.commit()
    # se estava quitado e um pagamento foi removido, volta para fechado
    ev = row_to_dict(conn.execute("SELECT status FROM eventos WHERE id=?", (p['evento_id'],)).fetchone())
    if ev and ev['status'] == 'quitado':
        conn.execute("UPDATE eventos SET status='fechado' WHERE id=?", (p['evento_id'],))
        conn.commit()
    conn.close()
    return '', 204


# ── relatório ─────────────────────────────────────────────────────────────────

@app.route('/api/eventos/<int:eid>/relatorio', methods=['GET'])
def relatorio(eid):
    conn = get_connection()
    evento = row_to_dict(conn.execute("SELECT * FROM eventos WHERE id=?", (eid,)).fetchone())
    if not evento:
        conn.close()
        return jsonify({"erro": "Evento não encontrado."}), 404

    participantes = rows_to_list(conn.execute(
        "SELECT * FROM participantes WHERE evento_id=?", (eid,)).fetchall())
    pids = [p['id'] for p in participantes]
    nomes = {p['id']: p['nome'] for p in participantes}
    grupo_por_p = {p['id']: p['grupo_id'] for p in participantes if p['grupo_id']}

    grupos_rows = rows_to_list(conn.execute(
        "SELECT * FROM grupos WHERE evento_id=?", (eid,)).fetchall())
    nomes_grupo = {g['id']: g['nome'] for g in grupos_rows}
    # representantes fixados no banco (definidos ao fechar o evento)
    rep_fixo = {g['id']: g['representante_id'] for g in grupos_rows if g['representante_id']}

    despesas_rows = rows_to_list(conn.execute(
        "SELECT * FROM despesas WHERE evento_id=?", (eid,)).fetchall())

    total_gasto = 0
    gasto_por_p = {pid: 0 for pid in pids}
    despesas_calc = []
    for d in despesas_rows:
        divs = rows_to_list(conn.execute(
            "SELECT participante_id, valor FROM divisoes WHERE despesa_id=?", (d['id'],)).fetchall())
        vtc = reais_para_centavos(d['valor_total'])
        total_gasto += vtc
        div_centavos = {dv['participante_id']: reais_para_centavos(dv['valor']) for dv in divs}
        for pid, val in div_centavos.items():
            gasto_por_p[pid] = gasto_por_p.get(pid, 0) + val
        despesas_calc.append({"pago_por": d['pago_por'], "valor_total_centavos": vtc, "divisao": div_centavos})

    pagamentos_rows = rows_to_list(conn.execute(
        "SELECT de_participante, para_participante, valor FROM pagamentos WHERE evento_id=?", (eid,)).fetchall())
    pagamentos_calc = [{"de": p['de_participante'], "para": p['para_participante'],
                        "valor_centavos": reais_para_centavos(p['valor'])} for p in pagamentos_rows]
    total_baixas = sum(p['valor_centavos'] for p in pagamentos_calc)

    conn.close()

    saldos_despesas = calcular_saldos(pids, despesas_calc)
    saldos_pos_pag = aplicar_pagamentos(saldos_despesas, pagamentos_calc)
    saldos_adj, detalhes_grupos = aplicar_abatimento_grupos(
        saldos_pos_pag, grupo_por_p, rep_fixo if rep_fixo else None)
    transacoes = simplificar_dividas(saldos_adj)

    saldos_fmt = sorted([{
        "participante_id": pid,
        "nome": nomes.get(pid, "?"),
        "saldo_original": centavos_para_reais(saldos_despesas.get(pid, 0)),
        "saldo_antes_grupo": centavos_para_reais(saldos_pos_pag.get(pid, 0)),
        "saldo": centavos_para_reais(s),
        "status": "credor" if s > 0 else ("devedor" if s < 0 else "quitado"),
        "grupo_id": grupo_por_p.get(pid),
    } for pid, s in saldos_adj.items()], key=lambda x: x['saldo'], reverse=True)

    grupos_fmt = [{
        "grupo_id": d['grupo_id'],
        "nome_grupo": nomes_grupo.get(d['grupo_id'], "?"),
        "saldo_liquido": centavos_para_reais(d['saldo_liquido']),
        "representante_id": d['representante_id'],
        "representante_nome": nomes.get(d['representante_id'], "?"),
        "membros": [{"participante_id": m['participante_id'],
                     "nome": nomes.get(m['participante_id'], "?"),
                     "saldo_antes_grupo": centavos_para_reais(m['saldo_original'])}
                    for m in d['membros']],
    } for d in detalhes_grupos]

    transacoes_fmt = [{"de": nomes.get(dev, "?"), "de_id": dev,
                       "para": nomes.get(cred, "?"), "para_id": cred,
                       "valor": centavos_para_reais(val)}
                      for dev, cred, val in transacoes]

    return jsonify({
        "evento": {"id": evento['id'], "titulo": evento['titulo'],
                   "moeda": evento['moeda'], "status": evento['status']},
        "total_gasto": centavos_para_reais(total_gasto),
        "total_ja_pago_em_baixas": centavos_para_reais(total_baixas),
        "numero_despesas": len(despesas_rows),
        "gasto_por_participante": [{"nome": nomes.get(pid, "?"),
                                    "valor": centavos_para_reais(v)}
                                   for pid, v in gasto_por_p.items()],
        "saldos": saldos_fmt,
        "grupos": grupos_fmt,
        "transacoes_sugeridas": transacoes_fmt,
    })


# ── boot ─────────────────────────────────────────────────────────────────────

if __name__ == '__main__':
    init_db()
    print("SharePay rodando em http://localhost:5000")
    app.run(host='0.0.0.0', port=5000, debug=True)
