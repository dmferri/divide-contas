"""
API Flask para a aplicação de divisão de contas.
Serve tanto o frontend estático quanto os endpoints JSON da API.
"""
from flask import Flask, jsonify, request, send_from_directory
import os

from database import get_connection, init_db, row_to_dict, rows_to_list
from divisao import (
    dividir_igualmente, dividir_por_cotas, validar_divisao_manual,
    calcular_saldos, simplificar_dividas, aplicar_pagamentos, aplicar_abatimento_grupos,
    DivisaoInvalidaError, reais_para_centavos, centavos_para_reais
)

FRONTEND_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'frontend')

app = Flask(__name__, static_folder=FRONTEND_DIR, static_url_path='')


# ---------------------------------------------------------------------------
# Servir o frontend
# ---------------------------------------------------------------------------

@app.route('/')
def index():
    return send_from_directory(FRONTEND_DIR, 'index.html')


# ---------------------------------------------------------------------------
# Eventos
# ---------------------------------------------------------------------------

@app.route('/api/eventos', methods=['GET'])
def listar_eventos():
    conn = get_connection()
    eventos = rows_to_list(conn.execute(
        "SELECT * FROM eventos ORDER BY criado_em DESC"
    ).fetchall())
    conn.close()
    return jsonify(eventos)


@app.route('/api/eventos', methods=['POST'])
def criar_evento():
    data = request.get_json()
    titulo = (data.get('titulo') or '').strip()
    moeda = (data.get('moeda') or 'BRL').strip()
    participantes = data.get('participantes') or []

    if not titulo:
        return jsonify({"erro": "O título do evento é obrigatório."}), 400
    if not participantes or len(participantes) < 1:
        return jsonify({"erro": "É necessário informar ao menos um participante."}), 400

    nomes_limpos = [p.strip() for p in participantes if p.strip()]
    if len(nomes_limpos) != len(set(nomes_limpos)):
        return jsonify({"erro": "Os nomes dos participantes devem ser únicos."}), 400

    conn = get_connection()
    cursor = conn.execute(
        "INSERT INTO eventos (titulo, moeda) VALUES (?, ?)", (titulo, moeda)
    )
    evento_id = cursor.lastrowid

    for nome in nomes_limpos:
        conn.execute(
            "INSERT INTO participantes (evento_id, nome) VALUES (?, ?)",
            (evento_id, nome)
        )

    conn.commit()
    evento = row_to_dict(conn.execute(
        "SELECT * FROM eventos WHERE id = ?", (evento_id,)
    ).fetchone())
    conn.close()
    return jsonify(evento), 201


@app.route('/api/eventos/<int:evento_id>', methods=['GET'])
def obter_evento(evento_id):
    conn = get_connection()
    evento = row_to_dict(conn.execute(
        "SELECT * FROM eventos WHERE id = ?", (evento_id,)
    ).fetchone())
    if not evento:
        conn.close()
        return jsonify({"erro": "Evento não encontrado."}), 404

    participantes = rows_to_list(conn.execute(
        "SELECT * FROM participantes WHERE evento_id = ? ORDER BY id", (evento_id,)
    ).fetchall())
    grupos = rows_to_list(conn.execute(
        "SELECT * FROM grupos WHERE evento_id = ? ORDER BY id", (evento_id,)
    ).fetchall())
    conn.close()

    evento['participantes'] = participantes
    evento['grupos'] = grupos
    return jsonify(evento)


@app.route('/api/eventos/<int:evento_id>', methods=['PUT'])
def editar_evento(evento_id):
    """Edita o título e/ou a moeda de um evento."""
    data = request.get_json()
    conn = get_connection()

    evento = row_to_dict(conn.execute("SELECT * FROM eventos WHERE id = ?", (evento_id,)).fetchone())
    if not evento:
        conn.close()
        return jsonify({"erro": "Evento não encontrado."}), 404

    titulo = data.get('titulo')
    moeda = data.get('moeda')

    novo_titulo = (titulo.strip() if titulo is not None else evento['titulo'])
    nova_moeda = (moeda.strip() if moeda is not None else evento['moeda'])

    if not novo_titulo:
        conn.close()
        return jsonify({"erro": "O título do evento não pode ficar em branco."}), 400

    conn.execute(
        "UPDATE eventos SET titulo = ?, moeda = ? WHERE id = ?",
        (novo_titulo, nova_moeda, evento_id)
    )
    conn.commit()
    evento_atualizado = row_to_dict(conn.execute("SELECT * FROM eventos WHERE id = ?", (evento_id,)).fetchone())
    conn.close()
    return jsonify(evento_atualizado)


@app.route('/api/eventos/<int:evento_id>/status', methods=['PUT'])
def alterar_status_evento(evento_id):
    """Encerra ou reabre os lançamentos de um evento.

    Quando 'encerrado': bloqueia criar/editar/excluir despesas e participantes.
    Pagamentos (baixas de reembolso) continuam permitidos em ambos os status.
    """
    data = request.get_json()
    novo_status = data.get('status')

    if novo_status not in ('aberto', 'encerrado'):
        return jsonify({"erro": "Status inválido. Use 'aberto' ou 'encerrado'."}), 400

    conn = get_connection()
    evento = conn.execute("SELECT id FROM eventos WHERE id = ?", (evento_id,)).fetchone()
    if not evento:
        conn.close()
        return jsonify({"erro": "Evento não encontrado."}), 404

    conn.execute("UPDATE eventos SET status = ? WHERE id = ?", (novo_status, evento_id))
    conn.commit()
    evento_atualizado = row_to_dict(conn.execute("SELECT * FROM eventos WHERE id = ?", (evento_id,)).fetchone())
    conn.close()
    return jsonify(evento_atualizado)


@app.route('/api/eventos/<int:evento_id>', methods=['DELETE'])
def excluir_evento(evento_id):
    conn = get_connection()
    conn.execute("DELETE FROM eventos WHERE id = ?", (evento_id,))
    conn.commit()
    conn.close()
    return '', 204


def _evento_esta_encerrado(conn, evento_id):
    """Helper: retorna True se o evento estiver com status 'encerrado'."""
    row = conn.execute("SELECT status FROM eventos WHERE id = ?", (evento_id,)).fetchone()
    return row is not None and row['status'] == 'encerrado'


@app.route('/api/eventos/<int:evento_id>/participantes', methods=['POST'])
def adicionar_participante(evento_id):
    data = request.get_json()
    nome = (data.get('nome') or '').strip()
    if not nome:
        return jsonify({"erro": "O nome do participante é obrigatório."}), 400

    conn = get_connection()
    evento = conn.execute("SELECT id FROM eventos WHERE id = ?", (evento_id,)).fetchone()
    if not evento:
        conn.close()
        return jsonify({"erro": "Evento não encontrado."}), 404

    if _evento_esta_encerrado(conn, evento_id):
        conn.close()
        return jsonify({"erro": "Este evento está encerrado. Reabra o evento para editar participantes."}), 400

    try:
        cursor = conn.execute(
            "INSERT INTO participantes (evento_id, nome) VALUES (?, ?)",
            (evento_id, nome)
        )
        conn.commit()
    except Exception:
        conn.close()
        return jsonify({"erro": "Já existe um participante com esse nome neste evento."}), 400

    participante = row_to_dict(conn.execute(
        "SELECT * FROM participantes WHERE id = ?", (cursor.lastrowid,)
    ).fetchone())
    conn.close()
    return jsonify(participante), 201


@app.route('/api/participantes/<int:participante_id>', methods=['PUT'])
def editar_participante(participante_id):
    """Edita o nome de um participante."""
    data = request.get_json()
    novo_nome = (data.get('nome') or '').strip()
    if not novo_nome:
        return jsonify({"erro": "O nome do participante é obrigatório."}), 400

    conn = get_connection()
    participante = row_to_dict(conn.execute(
        "SELECT * FROM participantes WHERE id = ?", (participante_id,)
    ).fetchone())
    if not participante:
        conn.close()
        return jsonify({"erro": "Participante não encontrado."}), 404

    if _evento_esta_encerrado(conn, participante['evento_id']):
        conn.close()
        return jsonify({"erro": "Este evento está encerrado. Reabra o evento para editar participantes."}), 400

    try:
        conn.execute("UPDATE participantes SET nome = ? WHERE id = ?", (novo_nome, participante_id))
        conn.commit()
    except Exception:
        conn.close()
        return jsonify({"erro": "Já existe um participante com esse nome neste evento."}), 400

    participante_atualizado = row_to_dict(conn.execute(
        "SELECT * FROM participantes WHERE id = ?", (participante_id,)
    ).fetchone())
    conn.close()
    return jsonify(participante_atualizado)


@app.route('/api/participantes/<int:participante_id>', methods=['DELETE'])
def excluir_participante(participante_id):
    """
    Remove um participante do evento. Só é permitido se o participante
    não tiver nenhuma despesa paga, divisão associada ou pagamento registrado
    -- removê-lo nesses casos quebraria o histórico de cálculos.
    """
    conn = get_connection()
    participante = row_to_dict(conn.execute(
        "SELECT * FROM participantes WHERE id = ?", (participante_id,)
    ).fetchone())
    if not participante:
        conn.close()
        return jsonify({"erro": "Participante não encontrado."}), 404

    if _evento_esta_encerrado(conn, participante['evento_id']):
        conn.close()
        return jsonify({"erro": "Este evento está encerrado. Reabra o evento para editar participantes."}), 400

    tem_despesa_paga = conn.execute(
        "SELECT 1 FROM despesas WHERE pago_por = ? LIMIT 1", (participante_id,)
    ).fetchone()
    tem_divisao = conn.execute(
        "SELECT 1 FROM divisoes WHERE participante_id = ? LIMIT 1", (participante_id,)
    ).fetchone()
    tem_pagamento = conn.execute(
        "SELECT 1 FROM pagamentos WHERE de_participante = ? OR para_participante = ? LIMIT 1",
        (participante_id, participante_id)
    ).fetchone()

    if tem_despesa_paga or tem_divisao or tem_pagamento:
        conn.close()
        return jsonify({
            "erro": f"Não é possível remover {participante['nome']}: "
                    f"já existem despesas ou pagamentos vinculados a essa pessoa neste evento."
        }), 400

    conn.execute("DELETE FROM participantes WHERE id = ?", (participante_id,))
    conn.commit()
    conn.close()
    return '', 204


# ---------------------------------------------------------------------------
# Grupos (ex: "Família Silva") -- usados para abater saldos internamente
# antes da simplificação de dívidas com o restante dos participantes.
# ---------------------------------------------------------------------------

@app.route('/api/eventos/<int:evento_id>/grupos', methods=['GET'])
def listar_grupos(evento_id):
    conn = get_connection()
    grupos = rows_to_list(conn.execute(
        "SELECT * FROM grupos WHERE evento_id = ? ORDER BY id", (evento_id,)
    ).fetchall())
    conn.close()
    return jsonify(grupos)


@app.route('/api/eventos/<int:evento_id>/grupos', methods=['POST'])
def criar_grupo(evento_id):
    data = request.get_json()
    nome = (data.get('nome') or '').strip()
    if not nome:
        return jsonify({"erro": "O nome do grupo é obrigatório."}), 400

    conn = get_connection()
    evento = conn.execute("SELECT id FROM eventos WHERE id = ?", (evento_id,)).fetchone()
    if not evento:
        conn.close()
        return jsonify({"erro": "Evento não encontrado."}), 404

    if _evento_esta_encerrado(conn, evento_id):
        conn.close()
        return jsonify({"erro": "Este evento está encerrado. Reabra o evento para editar grupos."}), 400

    try:
        cursor = conn.execute(
            "INSERT INTO grupos (evento_id, nome) VALUES (?, ?)", (evento_id, nome)
        )
        conn.commit()
    except Exception:
        conn.close()
        return jsonify({"erro": "Já existe um grupo com esse nome neste evento."}), 400

    grupo = row_to_dict(conn.execute("SELECT * FROM grupos WHERE id = ?", (cursor.lastrowid,)).fetchone())
    conn.close()
    return jsonify(grupo), 201


@app.route('/api/grupos/<int:grupo_id>', methods=['PUT'])
def editar_grupo(grupo_id):
    data = request.get_json()
    novo_nome = (data.get('nome') or '').strip()
    if not novo_nome:
        return jsonify({"erro": "O nome do grupo é obrigatório."}), 400

    conn = get_connection()
    grupo = row_to_dict(conn.execute("SELECT * FROM grupos WHERE id = ?", (grupo_id,)).fetchone())
    if not grupo:
        conn.close()
        return jsonify({"erro": "Grupo não encontrado."}), 404

    if _evento_esta_encerrado(conn, grupo['evento_id']):
        conn.close()
        return jsonify({"erro": "Este evento está encerrado. Reabra o evento para editar grupos."}), 400

    try:
        conn.execute("UPDATE grupos SET nome = ? WHERE id = ?", (novo_nome, grupo_id))
        conn.commit()
    except Exception:
        conn.close()
        return jsonify({"erro": "Já existe um grupo com esse nome neste evento."}), 400

    grupo_atualizado = row_to_dict(conn.execute("SELECT * FROM grupos WHERE id = ?", (grupo_id,)).fetchone())
    conn.close()
    return jsonify(grupo_atualizado)


@app.route('/api/grupos/<int:grupo_id>', methods=['DELETE'])
def excluir_grupo(grupo_id):
    """Remove o grupo. Os participantes que pertenciam a ele voltam a ficar sem grupo."""
    conn = get_connection()
    grupo = row_to_dict(conn.execute("SELECT * FROM grupos WHERE id = ?", (grupo_id,)).fetchone())
    if not grupo:
        conn.close()
        return jsonify({"erro": "Grupo não encontrado."}), 404

    if _evento_esta_encerrado(conn, grupo['evento_id']):
        conn.close()
        return jsonify({"erro": "Este evento está encerrado. Reabra o evento para editar grupos."}), 400

    conn.execute("DELETE FROM grupos WHERE id = ?", (grupo_id,))
    conn.commit()
    conn.close()
    return '', 204


@app.route('/api/participantes/<int:participante_id>/grupo', methods=['PUT'])
def atribuir_grupo_participante(participante_id):
    """Atribui (ou remove, se grupo_id vier null) o grupo de um participante."""
    data = request.get_json()
    grupo_id = data.get('grupo_id')  # pode ser None para remover do grupo

    conn = get_connection()
    participante = row_to_dict(conn.execute(
        "SELECT * FROM participantes WHERE id = ?", (participante_id,)
    ).fetchone())
    if not participante:
        conn.close()
        return jsonify({"erro": "Participante não encontrado."}), 404

    if _evento_esta_encerrado(conn, participante['evento_id']):
        conn.close()
        return jsonify({"erro": "Este evento está encerrado. Reabra o evento para editar grupos."}), 400

    if grupo_id is not None:
        grupo = conn.execute(
            "SELECT id FROM grupos WHERE id = ? AND evento_id = ?",
            (grupo_id, participante['evento_id'])
        ).fetchone()
        if not grupo:
            conn.close()
            return jsonify({"erro": "Grupo não encontrado neste evento."}), 404

    conn.execute("UPDATE participantes SET grupo_id = ? WHERE id = ?", (grupo_id, participante_id))
    conn.commit()
    participante_atualizado = row_to_dict(conn.execute(
        "SELECT * FROM participantes WHERE id = ?", (participante_id,)
    ).fetchone())
    conn.close()
    return jsonify(participante_atualizado)


# ---------------------------------------------------------------------------
# Despesas
# ---------------------------------------------------------------------------

@app.route('/api/eventos/<int:evento_id>/despesas', methods=['GET'])
def listar_despesas(evento_id):
    conn = get_connection()
    despesas = rows_to_list(conn.execute(
        "SELECT * FROM despesas WHERE evento_id = ? ORDER BY data_pagamento DESC, id DESC",
        (evento_id,)
    ).fetchall())

    for despesa in despesas:
        divisoes = rows_to_list(conn.execute(
            """SELECT d.*, p.nome as participante_nome
               FROM divisoes d JOIN participantes p ON p.id = d.participante_id
               WHERE despesa_id = ?""",
            (despesa['id'],)
        ).fetchall())
        despesa['divisoes'] = divisoes
        pagador = row_to_dict(conn.execute(
            "SELECT nome FROM participantes WHERE id = ?", (despesa['pago_por'],)
        ).fetchone())
        despesa['pago_por_nome'] = pagador['nome'] if pagador else None

    conn.close()
    return jsonify(despesas)


@app.route('/api/eventos/<int:evento_id>/despesas', methods=['POST'])
def criar_despesa(evento_id):
    data = request.get_json()

    titulo = (data.get('titulo') or '').strip()
    valor_total = data.get('valor_total')
    pago_por = data.get('pago_por')
    data_pagamento = (data.get('data_pagamento') or '').strip()
    modo_divisao = data.get('modo_divisao')
    participantes_selecionados = data.get('participantes_selecionados') or []

    # Validações básicas de presença
    if not titulo:
        return jsonify({"erro": "O título da despesa é obrigatório."}), 400
    if valor_total is None or valor_total <= 0:
        return jsonify({"erro": "O valor total deve ser maior que zero."}), 400
    if not pago_por:
        return jsonify({"erro": "É necessário informar quem pagou a despesa."}), 400
    if not data_pagamento:
        return jsonify({"erro": "A data do pagamento é obrigatória."}), 400
    if modo_divisao not in ('igual', 'cotas', 'manual'):
        return jsonify({"erro": "Modo de divisão inválido."}), 400
    if not participantes_selecionados:
        return jsonify({"erro": "Selecione ao menos um participante para a divisão."}), 400

    valor_total_centavos = reais_para_centavos(valor_total)

    conn = get_connection()

    evento = conn.execute("SELECT id FROM eventos WHERE id = ?", (evento_id,)).fetchone()
    if not evento:
        conn.close()
        return jsonify({"erro": "Evento não encontrado."}), 404

    if _evento_esta_encerrado(conn, evento_id):
        conn.close()
        return jsonify({"erro": "Este evento está encerrado. Reabra o evento para lançar novas despesas."}), 400

    try:
        if modo_divisao == 'igual':
            divisao_centavos = dividir_igualmente(valor_total_centavos, participantes_selecionados)
            total_cotas = None
            cotas_por_participante = {}

        elif modo_divisao == 'cotas':
            cotas_input = data.get('cotas_por_participante') or {}
            total_cotas = data.get('total_cotas')
            if not total_cotas or total_cotas <= 0:
                conn.close()
                return jsonify({"erro": "Informe o número total de cotas da despesa."}), 400

            # normaliza chaves para int (vêm como string do JSON)
            cotas_por_participante = {int(k): int(v) for k, v in cotas_input.items()}
            divisao_centavos = dividir_por_cotas(valor_total_centavos, cotas_por_participante, total_cotas)

        elif modo_divisao == 'manual':
            valores_input = data.get('valores_manuais') or {}
            valores_centavos = {int(k): reais_para_centavos(float(v)) for k, v in valores_input.items()}
            validar_divisao_manual(valor_total_centavos, valores_centavos)
            divisao_centavos = valores_centavos
            total_cotas = None
            cotas_por_participante = {}

    except DivisaoInvalidaError as e:
        conn.close()
        return jsonify({"erro": str(e)}), 400
    except (ValueError, TypeError) as e:
        conn.close()
        return jsonify({"erro": f"Dados de divisão inválidos: {e}"}), 400

    # Persiste a despesa
    cursor = conn.execute(
        """INSERT INTO despesas
           (evento_id, titulo, valor_total, pago_por, data_pagamento, modo_divisao, total_cotas)
           VALUES (?, ?, ?, ?, ?, ?, ?)""",
        (evento_id, titulo, valor_total, pago_por, data_pagamento, modo_divisao, total_cotas)
    )
    despesa_id = cursor.lastrowid

    for participante_id, valor_centavos in divisao_centavos.items():
        cotas = cotas_por_participante.get(participante_id) if modo_divisao == 'cotas' else None
        conn.execute(
            "INSERT INTO divisoes (despesa_id, participante_id, valor, cotas) VALUES (?, ?, ?, ?)",
            (despesa_id, participante_id, centavos_para_reais(valor_centavos), cotas)
        )

    conn.commit()
    despesa = row_to_dict(conn.execute("SELECT * FROM despesas WHERE id = ?", (despesa_id,)).fetchone())
    conn.close()
    return jsonify(despesa), 201


@app.route('/api/despesas/<int:despesa_id>', methods=['DELETE'])
def excluir_despesa(despesa_id):
    conn = get_connection()
    despesa = row_to_dict(conn.execute("SELECT * FROM despesas WHERE id = ?", (despesa_id,)).fetchone())
    if not despesa:
        conn.close()
        return jsonify({"erro": "Despesa não encontrada."}), 404

    if _evento_esta_encerrado(conn, despesa['evento_id']):
        conn.close()
        return jsonify({"erro": "Este evento está encerrado. Reabra o evento para excluir despesas."}), 400

    conn.execute("DELETE FROM despesas WHERE id = ?", (despesa_id,))
    conn.commit()
    conn.close()
    return '', 204


# ---------------------------------------------------------------------------
# Pagamentos (baixas de reembolso entre participantes)
# ---------------------------------------------------------------------------

@app.route('/api/eventos/<int:evento_id>/pagamentos', methods=['GET'])
def listar_pagamentos(evento_id):
    conn = get_connection()
    pagamentos = rows_to_list(conn.execute(
        """SELECT p.*, d.nome as de_nome, pa.nome as para_nome
           FROM pagamentos p
           JOIN participantes d ON d.id = p.de_participante
           JOIN participantes pa ON pa.id = p.para_participante
           WHERE p.evento_id = ?
           ORDER BY p.data_pagamento DESC, p.id DESC""",
        (evento_id,)
    ).fetchall())
    conn.close()
    return jsonify(pagamentos)


@app.route('/api/eventos/<int:evento_id>/pagamentos', methods=['POST'])
def registrar_pagamento(evento_id):
    """
    Registra uma baixa (total ou parcial) de reembolso entre dois participantes.
    Não força que o valor seja exatamente igual ao saldo devedor calculado,
    permitindo pagamentos parciais -- a validação de "não pagar mais do que deve"
    é feita de forma leve (aviso), não bloqueante, pois adiantamentos podem
    ser legítimos em alguns casos de uso.
    """
    data = request.get_json()

    de_participante = data.get('de_participante')
    para_participante = data.get('para_participante')
    valor = data.get('valor')
    data_pagamento = (data.get('data_pagamento') or '').strip()
    observacao = (data.get('observacao') or '').strip() or None

    if not de_participante or not para_participante:
        return jsonify({"erro": "Informe quem pagou e quem recebeu."}), 400
    if de_participante == para_participante:
        return jsonify({"erro": "Quem paga e quem recebe não podem ser a mesma pessoa."}), 400
    if valor is None or valor <= 0:
        return jsonify({"erro": "O valor do pagamento deve ser maior que zero."}), 400
    if not data_pagamento:
        return jsonify({"erro": "A data do pagamento é obrigatória."}), 400

    conn = get_connection()
    evento = conn.execute("SELECT id FROM eventos WHERE id = ?", (evento_id,)).fetchone()
    if not evento:
        conn.close()
        return jsonify({"erro": "Evento não encontrado."}), 404

    cursor = conn.execute(
        """INSERT INTO pagamentos
           (evento_id, de_participante, para_participante, valor, data_pagamento, observacao)
           VALUES (?, ?, ?, ?, ?, ?)""",
        (evento_id, de_participante, para_participante, valor, data_pagamento, observacao)
    )
    conn.commit()
    pagamento = row_to_dict(conn.execute(
        "SELECT * FROM pagamentos WHERE id = ?", (cursor.lastrowid,)
    ).fetchone())
    conn.close()
    return jsonify(pagamento), 201


@app.route('/api/pagamentos/<int:pagamento_id>', methods=['DELETE'])
def excluir_pagamento(pagamento_id):
    """Remove o registro de uma baixa (ex: foi lançada por engano)."""
    conn = get_connection()
    conn.execute("DELETE FROM pagamentos WHERE id = ?", (pagamento_id,))
    conn.commit()
    conn.close()
    return '', 204


# ---------------------------------------------------------------------------
# Relatório final
# ---------------------------------------------------------------------------

@app.route('/api/eventos/<int:evento_id>/relatorio', methods=['GET'])
def gerar_relatorio(evento_id):
    conn = get_connection()

    evento = row_to_dict(conn.execute("SELECT * FROM eventos WHERE id = ?", (evento_id,)).fetchone())
    if not evento:
        conn.close()
        return jsonify({"erro": "Evento não encontrado."}), 404

    participantes = rows_to_list(conn.execute(
        "SELECT * FROM participantes WHERE evento_id = ?", (evento_id,)
    ).fetchall())
    participante_ids = [p['id'] for p in participantes]
    nomes_por_id = {p['id']: p['nome'] for p in participantes}
    grupo_por_participante = {p['id']: p['grupo_id'] for p in participantes if p['grupo_id'] is not None}

    grupos_rows = rows_to_list(conn.execute(
        "SELECT * FROM grupos WHERE evento_id = ?", (evento_id,)
    ).fetchall())
    nomes_grupo_por_id = {g['id']: g['nome'] for g in grupos_rows}

    despesas_rows = rows_to_list(conn.execute(
        "SELECT * FROM despesas WHERE evento_id = ?", (evento_id,)
    ).fetchall())

    despesas_para_calculo = []
    total_gasto_centavos = 0
    gasto_por_participante_centavos = {pid: 0 for pid in participante_ids}

    for despesa in despesas_rows:
        divisoes = rows_to_list(conn.execute(
            "SELECT participante_id, valor FROM divisoes WHERE despesa_id = ?", (despesa['id'],)
        ).fetchall())
        divisao_centavos = {d['participante_id']: reais_para_centavos(d['valor']) for d in divisoes}

        valor_total_centavos = reais_para_centavos(despesa['valor_total'])
        total_gasto_centavos += valor_total_centavos

        for pid, valor in divisao_centavos.items():
            gasto_por_participante_centavos[pid] = gasto_por_participante_centavos.get(pid, 0) + valor

        despesas_para_calculo.append({
            "pago_por": despesa['pago_por'],
            "valor_total_centavos": valor_total_centavos,
            "divisao": divisao_centavos
        })

    pagamentos_rows = rows_to_list(conn.execute(
        "SELECT de_participante, para_participante, valor FROM pagamentos WHERE evento_id = ?",
        (evento_id,)
    ).fetchall())

    conn.close()

    saldos_apos_despesas = calcular_saldos(participante_ids, despesas_para_calculo)

    pagamentos_para_calculo = [
        {
            "de": p['de_participante'],
            "para": p['para_participante'],
            "valor_centavos": reais_para_centavos(p['valor'])
        }
        for p in pagamentos_rows
    ]
    total_pago_em_baixas_centavos = sum(p['valor_centavos'] for p in pagamentos_para_calculo)

    saldos_apos_pagamentos = aplicar_pagamentos(saldos_apos_despesas, pagamentos_para_calculo)

    # Abatimento interno de grupos: saldos de membros do mesmo grupo se
    # compensam entre si antes de entrar na simplificação geral.
    saldos_centavos, detalhes_grupos_raw = aplicar_abatimento_grupos(
        saldos_apos_pagamentos, grupo_por_participante
    )
    transacoes = simplificar_dividas(saldos_centavos)

    saldos_formatados = [
        {
            "participante_id": pid,
            "nome": nomes_por_id.get(pid, "?"),
            "saldo_original": centavos_para_reais(saldos_apos_despesas.get(pid, 0)),
            "saldo_antes_do_grupo": centavos_para_reais(saldos_apos_pagamentos.get(pid, 0)),
            "saldo": centavos_para_reais(saldo),
            "status": "credor" if saldo > 0 else ("devedor" if saldo < 0 else "quitado"),
            "grupo_id": grupo_por_participante.get(pid)
        }
        for pid, saldo in saldos_centavos.items()
    ]
    saldos_formatados.sort(key=lambda x: x['saldo'], reverse=True)

    detalhes_grupos_formatados = [
        {
            "grupo_id": d["grupo_id"],
            "nome_grupo": nomes_grupo_por_id.get(d["grupo_id"], "?"),
            "saldo_liquido": centavos_para_reais(d["saldo_liquido"]),
            "representante_id": d["representante_id"],
            "representante_nome": nomes_por_id.get(d["representante_id"], "?"),
            "membros": [
                {
                    "participante_id": m["participante_id"],
                    "nome": nomes_por_id.get(m["participante_id"], "?"),
                    "saldo_antes_do_grupo": centavos_para_reais(m["saldo_original"])
                }
                for m in d["membros"]
            ]
        }
        for d in detalhes_grupos_raw
    ]

    transacoes_formatadas = [
        {
            "de": nomes_por_id.get(devedor, "?"),
            "de_id": devedor,
            "para": nomes_por_id.get(credor, "?"),
            "para_id": credor,
            "valor": centavos_para_reais(valor)
        }
        for devedor, credor, valor in transacoes
    ]

    return jsonify({
        "evento": {"id": evento['id'], "titulo": evento['titulo'], "moeda": evento['moeda'], "status": evento['status']},
        "total_gasto": centavos_para_reais(total_gasto_centavos),
        "total_ja_pago_em_baixas": centavos_para_reais(total_pago_em_baixas_centavos),
        "numero_despesas": len(despesas_rows),
        "gasto_por_participante": [
            {"nome": nomes_por_id.get(pid, "?"), "valor": centavos_para_reais(v)}
            for pid, v in gasto_por_participante_centavos.items()
        ],
        "saldos": saldos_formatados,
        "grupos": detalhes_grupos_formatados,
        "transacoes_sugeridas": transacoes_formatadas
    })


# ---------------------------------------------------------------------------

if __name__ == '__main__':
    init_db()
    print("Banco de dados inicializado.")
    print("Servidor rodando em http://localhost:5000")
    app.run(host='0.0.0.0', port=5000, debug=True)
