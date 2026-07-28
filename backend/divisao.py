"""
Lógica de negócio pura (sem banco, sem Flask):
- Divisão de despesas nos 3 modos: igual, cotas, manual
- Cálculo de saldos e aplicação de pagamentos
- Abatimento interno de grupos (com representante fixável)
- Simplificação de dívidas (greedy, minimiza transações)

Valores em CENTAVOS internamente para evitar arredondamento de float.
"""
from typing import List, Dict, Tuple, Optional


class DivisaoInvalidaError(Exception):
    pass


def reais_para_centavos(valor: float) -> int:
    return round(valor * 100)


def centavos_para_reais(valor: int) -> float:
    return round(valor / 100, 2)


# ---------------------------------------------------------------------------
# Modos de divisão
# ---------------------------------------------------------------------------

def dividir_igualmente(total_centavos: int, participante_ids: List[int]) -> Dict[int, int]:
    n = len(participante_ids)
    if n == 0:
        raise DivisaoInvalidaError("Selecione ao menos um participante.")
    base, resto = divmod(total_centavos, n)
    return {pid: base + (1 if i < resto else 0) for i, pid in enumerate(participante_ids)}


def dividir_por_cotas(total_centavos: int, cotas_por_participante: Dict[int, int],
                      total_cotas: int) -> Dict[int, int]:
    soma = sum(cotas_por_participante.values())
    if soma != total_cotas:
        raise DivisaoInvalidaError(
            f"Soma das cotas ({soma}) ≠ total de cotas ({total_cotas}).")
    if total_cotas <= 0:
        raise DivisaoInvalidaError("Total de cotas deve ser > 0.")
    result, acum_cotas, acum_valor = {}, 0, 0
    for pid, cotas in cotas_por_participante.items():
        acum_cotas += cotas
        novo_acum = round(total_centavos * acum_cotas / total_cotas)
        result[pid] = novo_acum - acum_valor
        acum_valor = novo_acum
    return result


def validar_divisao_manual(total_centavos: int, valores: Dict[int, int]) -> None:
    soma = sum(valores.values())
    if soma != total_centavos:
        diff = centavos_para_reais(total_centavos - soma)
        raise DivisaoInvalidaError(
            f"Soma da divisão manual ({centavos_para_reais(soma)}) ≠ "
            f"valor total ({centavos_para_reais(total_centavos)}). Diferença: {diff}.")


# ---------------------------------------------------------------------------
# Saldos e pagamentos
# ---------------------------------------------------------------------------

def calcular_saldos(participantes: List[int], despesas: List[Dict]) -> Dict[int, int]:
    """
    despesas: [{"pago_por": id, "valor_total_centavos": int,
                "divisao": {pid: centavos}}]
    Retorna saldo de cada participante (positivo = credor, negativo = devedor).
    """
    saldos = {pid: 0 for pid in participantes}
    for d in despesas:
        saldos[d["pago_por"]] = saldos.get(d["pago_por"], 0) + d["valor_total_centavos"]
        for pid, valor in d["divisao"].items():
            saldos[pid] = saldos.get(pid, 0) - valor
    return saldos


def aplicar_pagamentos(saldos: Dict[int, int], pagamentos: List[Dict]) -> Dict[int, int]:
    """
    pagamentos: [{"de": pid, "para": pid, "valor_centavos": int}]
    """
    result = dict(saldos)
    for p in pagamentos:
        result[p["de"]] = result.get(p["de"], 0) + p["valor_centavos"]
        result[p["para"]] = result.get(p["para"], 0) - p["valor_centavos"]
    return result


# ---------------------------------------------------------------------------
# Grupos com representante fixável
# ---------------------------------------------------------------------------

def calcular_representante(membros: List[int], saldos: Dict[int, int]) -> int:
    """Retorna o membro com maior saldo em módulo (quem mais tem a receber ou pagar)."""
    return max(membros, key=lambda pid: abs(saldos.get(pid, 0)))


def aplicar_abatimento_grupos(
    saldos: Dict[int, int],
    grupo_por_participante: Dict[int, int],
    representante_fixo: Optional[Dict[int, int]] = None
) -> Tuple[Dict[int, int], List[Dict]]:
    """
    Abate saldos dentro de cada grupo antes da simplificação geral.

    grupo_por_participante: {participante_id: grupo_id}
    representante_fixo: {grupo_id: participante_id} — quando fornecido,
        usa esse participante como representante em vez de calcular dinamicamente.
        Isso mantém o relatório estável após pagamentos parciais.

    Retorna (saldos_ajustados, detalhes_grupos).
    """
    saldos_adj = dict(saldos)
    detalhes = []

    membros_por_grupo: Dict[int, List[int]] = {}
    for pid, gid in grupo_por_participante.items():
        membros_por_grupo.setdefault(gid, []).append(pid)

    for gid, membros in membros_por_grupo.items():
        if len(membros) < 2:
            continue

        saldo_liquido = sum(saldos.get(pid, 0) for pid in membros)

        if representante_fixo and gid in representante_fixo:
            rep_id = representante_fixo[gid]
        else:
            rep_id = calcular_representante(membros, saldos)

        for pid in membros:
            saldos_adj[pid] = saldo_liquido if pid == rep_id else 0

        detalhes.append({
            "grupo_id": gid,
            "membros": [{"participante_id": pid, "saldo_original": saldos.get(pid, 0)}
                        for pid in membros],
            "saldo_liquido": saldo_liquido,
            "representante_id": rep_id,
        })

    return saldos_adj, detalhes


# ---------------------------------------------------------------------------
# Simplificação de dívidas (greedy)
# ---------------------------------------------------------------------------

def simplificar_dividas(saldos: Dict[int, int]) -> List[Tuple[int, int, int]]:
    credores = [[pid, s] for pid, s in saldos.items() if s > 0]
    devedores = [[pid, -s] for pid, s in saldos.items() if s < 0]
    transacoes, i, j = [], 0, 0
    while i < len(devedores) and j < len(credores):
        dev_id, dev_val = devedores[i]
        cred_id, cred_val = credores[j]
        valor = min(dev_val, cred_val)
        if valor > 0:
            transacoes.append((dev_id, cred_id, valor))
        devedores[i][1] -= valor
        credores[j][1] -= valor
        if devedores[i][1] == 0:
            i += 1
        if credores[j][1] == 0:
            j += 1
    return transacoes


def todos_quitados(saldos: Dict[int, int]) -> bool:
    return all(abs(s) < 2 for s in saldos.values())  # tolerância de 1 centavo
