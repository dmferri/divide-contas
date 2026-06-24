"""
API Flask para a aplicação de divisão de contas.
Serve tanto o frontend estático quanto os endpoints JSON da API.
"""
from flask import Flask, jsonify, request, send_from_directory
import os

from database import get_connection, init_db, row_to_dict, rows_to_list
from divisao import (
    dividir_igualmente, dividir_por_cotas, validar_divisao_manual,
    calcular_saldos, simplificar_dividas, DivisaoInvalidaError,
    reais_para_centavos, centavos_para_reais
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
    conn.close()

    evento['participantes'] = participantes
    return jsonify(evento)


@app.route('/api/eventos/<int:evento_id>', methods=['DELETE'])
def excluir_evento(evento_id):
    conn = get_connection()
    conn.execute("DELETE FROM eventos WHERE id = ?", (evento_id,))
    conn.commit()
    conn.close()
    return '', 204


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
    conn.execute("DELETE FROM despesas WHERE id = ?", (despesa_id,))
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

    conn.close()

    saldos_centavos = calcular_saldos(participante_ids, despesas_para_calculo)
    transacoes = simplificar_dividas(saldos_centavos)

    saldos_formatados = [
        {
            "participante_id": pid,
            "nome": nomes_por_id.get(pid, "?"),
            "saldo": centavos_para_reais(saldo),
            "status": "credor" if saldo > 0 else ("devedor" if saldo < 0 else "quitado")
        }
        for pid, saldo in saldos_centavos.items()
    ]
    saldos_formatados.sort(key=lambda x: x['saldo'], reverse=True)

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
        "evento": {"id": evento['id'], "titulo": evento['titulo'], "moeda": evento['moeda']},
        "total_gasto": centavos_para_reais(total_gasto_centavos),
        "numero_despesas": len(despesas_rows),
        "gasto_por_participante": [
            {"nome": nomes_por_id.get(pid, "?"), "valor": centavos_para_reais(v)}
            for pid, v in gasto_por_participante_centavos.items()
        ],
        "saldos": saldos_formatados,
        "transacoes_sugeridas": transacoes_formatadas
    })


# ---------------------------------------------------------------------------

if __name__ == '__main__':
    init_db()
    print("Banco de dados inicializado.")
    print("Servidor rodando em http://localhost:5000")
    app.run(host='0.0.0.0', port=5000, debug=True)
