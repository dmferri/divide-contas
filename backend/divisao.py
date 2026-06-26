"""
Lógica de negócio pura (sem banco de dados, sem Flask):
- Cálculo de divisão de despesas nos 3 modos: igual, cotas, manual
- Algoritmo de simplificação de dívidas (minimizar número de transações)

Todos os valores monetários são tratados em CENTAVOS (inteiros) internamente
para evitar problemas de arredondamento de float. A conversão para reais
(ou a moeda do evento) acontece apenas na borda (API/apresentação).
"""

from typing import List, Dict, Tuple


class DivisaoInvalidaError(Exception):
    """Levantada quando a divisão informada é inconsistente com o valor total."""
    pass


def reais_para_centavos(valor: float) -> int:
    return round(valor * 100)


def centavos_para_reais(valor_centavos: int) -> float:
    return round(valor_centavos / 100, 2)


def dividir_igualmente(valor_total_centavos: int, participante_ids: List[int]) -> Dict[int, int]:
    """
    Divide o valor total igualmente entre os participantes.
    Como centavos são inteiros, o resto da divisão é distribuído
    um centavo a mais para os primeiros participantes (ordem estável),
    garantindo que a soma seja exatamente igual ao total.
    """
    n = len(participante_ids)
    if n == 0:
        raise DivisaoInvalidaError("É necessário ao menos um participante para dividir a despesa.")

    base = valor_total_centavos // n
    resto = valor_total_centavos % n

    divisao = {}
    for i, pid in enumerate(participante_ids):
        divisao[pid] = base + (1 if i < resto else 0)
    return divisao


def dividir_por_cotas(valor_total_centavos: int, cotas_por_participante: Dict[int, int],
                       total_cotas: int) -> Dict[int, int]:
    """
    Divide o valor total proporcionalmente ao número de cotas de cada participante.
    Ex: conta dividida em 10 cotas, participante com 3 cotas paga 3/10 do total.

    cotas_por_participante: {participante_id: numero_de_cotas}
    total_cotas: soma de cotas declarada para a despesa (pode ser maior que a
                 soma das cotas atribuídas, caso nem todas tenham sido distribuídas
                 - mas a validação de fechamento exige que a soma das cotas
                 atribuídas seja igual ao total_cotas).
    """
    soma_cotas_atribuidas = sum(cotas_por_participante.values())
    if soma_cotas_atribuidas != total_cotas:
        raise DivisaoInvalidaError(
            f"A soma das cotas atribuídas ({soma_cotas_atribuidas}) "
            f"precisa ser igual ao total de cotas da despesa ({total_cotas})."
        )
    if total_cotas <= 0:
        raise DivisaoInvalidaError("O total de cotas deve ser maior que zero.")

    # Calcula o valor de cada cota em centavos, distribuindo o resto
    # de forma determinística para que a soma final seja exata.
    participante_ids = list(cotas_por_participante.keys())

    # Valor "ideal" (fracionário) de cada participante, e depois arredondamos
    # mantendo o controle do acumulado para fechar exatamente no total.
    divisao = {}
    acumulado = 0
    cotas_acumuladas = 0
    for i, pid in enumerate(participante_ids):
        cotas_acumuladas += cotas_por_participante[pid]
        valor_acumulado_ideal = round(valor_total_centavos * cotas_acumuladas / total_cotas)
        divisao[pid] = valor_acumulado_ideal - acumulado
        acumulado = valor_acumulado_ideal

    return divisao


def validar_divisao_manual(valor_total_centavos: int, valores_centavos: Dict[int, int]) -> None:
    """
    Valida que a soma da divisão manual é exatamente igual ao valor total.
    Não há cálculo a fazer aqui (os valores já vêm definidos pelo usuário),
    apenas a validação de fechamento.
    """
    soma = sum(valores_centavos.values())
    if soma != valor_total_centavos:
        diferenca = centavos_para_reais(valor_total_centavos - soma)
        raise DivisaoInvalidaError(
            f"A soma da divisão manual ({centavos_para_reais(soma)}) "
            f"não corresponde ao valor total da despesa ({centavos_para_reais(valor_total_centavos)}). "
            f"Diferença: {diferenca}."
        )


def aplicar_pagamentos(saldos_despesas: Dict[int, int], pagamentos: List[Dict]) -> Dict[int, int]:
    """
    Aplica pagamentos (baixas, possivelmente parciais) sobre os saldos
    calculados a partir das despesas, retornando o saldo restante de cada
    participante.

    Quando A paga a B um valor X (de A para B):
    - O saldo de A (que era negativo, devedor) AUMENTA em X (fica menos negativo)
    - O saldo de B (que era positivo, credor) DIMINUI em X (fica menos positivo)

    pagamentos: lista de dicts no formato:
        {"de": participante_id, "para": participante_id, "valor_centavos": int}
    """
    saldos_restantes = dict(saldos_despesas)

    for pagamento in pagamentos:
        de_id = pagamento["de"]
        para_id = pagamento["para"]
        valor = pagamento["valor_centavos"]

        saldos_restantes[de_id] = saldos_restantes.get(de_id, 0) + valor
        saldos_restantes[para_id] = saldos_restantes.get(para_id, 0) - valor

    return saldos_restantes


def calcular_saldos(participantes: List[int],
                     despesas: List[Dict]) -> Dict[int, int]:
    """
    Calcula o saldo de cada participante (em centavos) ao longo de todas as despesas.

    saldo positivo  -> participante é credor (pagou mais do que devia)
    saldo negativo  -> participante é devedor (deve mais do que pagou)

    despesas: lista de dicts no formato:
        {
            "pago_por": participante_id,
            "valor_total_centavos": int,
            "divisao": {participante_id: valor_centavos_devido, ...}
        }
    """
    saldos = {pid: 0 for pid in participantes}

    for despesa in despesas:
        pagador = despesa["pago_por"]
        valor_pago = despesa["valor_total_centavos"]
        divisao = despesa["divisao"]

        # quem pagou, recebe crédito pelo valor total que adiantou
        saldos[pagador] = saldos.get(pagador, 0) + valor_pago

        # cada participante da divisão "consome" sua parte (débito)
        for pid, valor_devido in divisao.items():
            saldos[pid] = saldos.get(pid, 0) - valor_devido

    return saldos


def aplicar_abatimento_grupos(saldos: Dict[int, int],
                               grupo_por_participante: Dict[int, int]) -> Tuple[Dict[int, int], List[Dict]]:
    """
    Abate saldos entre membros do mesmo grupo antes da simplificação geral
    de dívidas. Ex: em uma família onde um membro tem +20 a receber e outro
    tem -10 a pagar, o saldo líquido do grupo passa a ser +10, e esse valor
    fica todo concentrado em UM participante "representante" do grupo
    (o que tinha o maior saldo em módulo antes do abatimento) -- assim,
    nas transações sugeridas com o restante dos participantes, só esse
    representante aparece, já refletindo o abatimento interno.

    saldos: {participante_id: saldo_centavos} (já líquido de despesas e pagamentos)
    grupo_por_participante: {participante_id: grupo_id} -- participantes
        sem grupo não devem aparecer neste dict.

    Retorna:
        saldos_ajustados: {participante_id: saldo_centavos} com o abatimento
            interno já aplicado (participantes "absorvidos" ficam com 0,
            o representante do grupo concentra o saldo líquido)
        detalhes_grupos: lista de dicts com o detalhamento de cada grupo,
            para exibição no relatório:
            [{
                "grupo_id": int,
                "membros": [{"participante_id": int, "saldo_original": int}, ...],
                "saldo_liquido": int,
                "representante_id": int
            }, ...]
    """
    saldos_ajustados = dict(saldos)
    detalhes_grupos = []

    # agrupa participantes por grupo_id
    membros_por_grupo: Dict[int, List[int]] = {}
    for pid, grupo_id in grupo_por_participante.items():
        membros_por_grupo.setdefault(grupo_id, []).append(pid)

    for grupo_id, membros in membros_por_grupo.items():
        if len(membros) < 2:
            continue  # grupo com 1 membro não tem o que abater internamente

        saldo_liquido = sum(saldos.get(pid, 0) for pid in membros)

        # representante: quem tinha o maior saldo em módulo antes do abatimento
        representante_id = max(membros, key=lambda pid: abs(saldos.get(pid, 0)))

        for pid in membros:
            saldos_ajustados[pid] = saldo_liquido if pid == representante_id else 0

        detalhes_grupos.append({
            "grupo_id": grupo_id,
            "membros": [{"participante_id": pid, "saldo_original": saldos.get(pid, 0)} for pid in membros],
            "saldo_liquido": saldo_liquido,
            "representante_id": representante_id
        })

    return saldos_ajustados, detalhes_grupos


def simplificar_dividas(saldos: Dict[int, int]) -> List[Tuple[int, int, int]]:
    """
    Algoritmo greedy para minimizar o número de transações necessárias
    para zerar todos os saldos.

    Estratégia: a cada passo, pega o maior credor e o maior devedor,
    e faz a maior transferência possível entre eles. Repete até que
    todos os saldos estejam zerados (ou dentro da tolerância de 1 centavo
    por arredondamento acumulado).

    Retorna lista de tuplas: (devedor_id, credor_id, valor_centavos)
    """
    # Filtra apenas saldos não-zero, criando listas mutáveis de [id, saldo]
    credores = [[pid, saldo] for pid, saldo in saldos.items() if saldo > 0]
    devedores = [[pid, -saldo] for pid, saldo in saldos.items() if saldo < 0]

    transacoes = []

    i, j = 0, 0
    while i < len(devedores) and j < len(credores):
        devedor_id, valor_devido = devedores[i]
        credor_id, valor_a_receber = credores[j]

        valor_transacao = min(valor_devido, valor_a_receber)

        if valor_transacao > 0:
            transacoes.append((devedor_id, credor_id, valor_transacao))

        devedores[i][1] -= valor_transacao
        credores[j][1] -= valor_transacao

        if devedores[i][1] == 0:
            i += 1
        if credores[j][1] == 0:
            j += 1

    return transacoes
