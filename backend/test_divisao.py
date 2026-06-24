"""
Testes rápidos da lógica de divisão. Roda como script simples (sem pytest)
para validar os cenários críticos antes de integrar com a API.
"""
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from divisao import (
    dividir_igualmente, dividir_por_cotas, validar_divisao_manual,
    calcular_saldos, simplificar_dividas, DivisaoInvalidaError,
    reais_para_centavos, centavos_para_reais
)


def teste(nome):
    def decorator(func):
        try:
            func()
            print(f"OK   - {nome}")
        except AssertionError as e:
            print(f"FAIL - {nome}: {e}")
        except Exception as e:
            print(f"ERRO - {nome}: {e}")
    return decorator


@teste("divisão igual - valor exato (sem resto)")
def _():
    resultado = dividir_igualmente(10000, [1, 2, 3, 4])  # R$100,00 / 4 = 25,00 cada
    assert resultado == {1: 2500, 2: 2500, 3: 2500, 4: 2500}, resultado
    assert sum(resultado.values()) == 10000


@teste("divisão igual - com resto (centavos distribuídos)")
def _():
    resultado = dividir_igualmente(10000, [1, 2, 3])  # R$100,00 / 3 = 33,33...
    assert sum(resultado.values()) == 10000, f"soma deveria ser 10000, foi {sum(resultado.values())}"
    valores = sorted(resultado.values(), reverse=True)
    assert valores[0] - valores[-1] <= 1, "diferença entre maior e menor não deveria passar 1 centavo"


@teste("divisão por cotas - 5 pessoas, 10 cotas, distribuição desigual")
def _():
    # Conta de R$200,00 dividida em 10 cotas
    # pessoa 1: 4 cotas, pessoa 2: 2 cotas, pessoa 3: 2 cotas, pessoa 4: 1 cota, pessoa 5: 1 cota
    cotas = {1: 4, 2: 2, 3: 2, 4: 1, 5: 1}
    resultado = dividir_por_cotas(20000, cotas, total_cotas=10)
    assert sum(resultado.values()) == 20000, resultado
    assert resultado[1] == 8000  # 4/10 de 200 = 80,00
    assert resultado[4] == 2000  # 1/10 de 200 = 20,00


@teste("divisão por cotas - soma de cotas não bate com total declarado")
def _():
    cotas = {1: 3, 2: 2}  # soma = 5
    try:
        dividir_por_cotas(10000, cotas, total_cotas=10)  # declarado 10, mas soma é 5
        assert False, "deveria ter lançado DivisaoInvalidaError"
    except DivisaoInvalidaError:
        pass


@teste("divisão por cotas - valores que não dividem exatamente (resto de centavos)")
def _():
    # R$100,00 em 3 cotas: 1 cota = 33,333...
    cotas = {1: 1, 2: 1, 3: 1}
    resultado = dividir_por_cotas(10000, cotas, total_cotas=3)
    assert sum(resultado.values()) == 10000, resultado


@teste("divisão manual - validação passa quando soma bate")
def _():
    valores = {1: 3000, 2: 5000, 3: 2000}
    validar_divisao_manual(10000, valores)  # não deve lançar erro


@teste("divisão manual - validação falha quando soma não bate")
def _():
    valores = {1: 3000, 2: 5000, 3: 1000}  # soma = 9000, total = 10000
    try:
        validar_divisao_manual(10000, valores)
        assert False, "deveria ter lançado DivisaoInvalidaError"
    except DivisaoInvalidaError:
        pass


@teste("cálculo de saldos - cenário simples com 1 despesa")
def _():
    # Pessoa 1 paga R$100, dividido igualmente entre 1, 2, 3 (33,34/33,33/33,33)
    despesas = [{
        "pago_por": 1,
        "valor_total_centavos": 10000,
        "divisao": {1: 3334, 2: 3333, 3: 3333}
    }]
    saldos = calcular_saldos([1, 2, 3], despesas)
    # pessoa 1: pagou 10000, deve 3334 -> saldo = +6666 (credora)
    # pessoa 2: pagou 0, deve 3333 -> saldo = -3333 (devedora)
    # pessoa 3: pagou 0, deve 3333 -> saldo = -3333 (devedora)
    assert saldos[1] == 6666, saldos
    assert saldos[2] == -3333, saldos
    assert saldos[3] == -3333, saldos
    assert sum(saldos.values()) == 0, "soma dos saldos deve ser sempre zero"


@teste("simplificação de dívidas - caso clássico (3 pessoas)")
def _():
    saldos = {1: 6666, 2: -3333, 3: -3333}
    transacoes = simplificar_dividas(saldos)
    # esperado: pessoa 2 paga 3333 para pessoa 1, pessoa 3 paga 3333 para pessoa 1
    assert len(transacoes) == 2, transacoes
    total_recebido_por_1 = sum(v for (_, credor, v) in transacoes if credor == 1)
    assert total_recebido_por_1 == 6666, transacoes


@teste("simplificação de dívidas - minimiza número de transações (caso 4 pessoas)")
def _():
    # A deve 100 pra B, B deve 100 pra C -> simplifica pra A pagar 100 direto pra C
    saldos = {"A": -100, "B": 0, "C": 100, "D": 0}
    transacoes = simplificar_dividas(saldos)
    assert len(transacoes) == 1, transacoes
    assert transacoes[0] == ("A", "C", 100), transacoes


@teste("simplificação de dívidas - caso complexo com múltiplos credores e devedores")
def _():
    # 5 pessoas, saldos variados, soma deve ser zero
    saldos = {1: 5000, 2: 3000, 3: -2000, 4: -4000, 5: -2000}
    assert sum(saldos.values()) == 0
    transacoes = simplificar_dividas(saldos)
    # verifica que a soma das transações fecha os saldos corretamente
    saldo_resultante = dict(saldos)
    for devedor, credor, valor in transacoes:
        saldo_resultante[devedor] += valor
        saldo_resultante[credor] -= valor
    for pid, saldo in saldo_resultante.items():
        assert saldo == 0, f"saldo de {pid} não zerou: {saldo}"
    # número de transações nunca deve passar (n_credores + n_devedores - 1)
    assert len(transacoes) <= 4, f"muitas transações: {len(transacoes)}"


@teste("conversão reais <-> centavos")
def _():
    assert reais_para_centavos(33.33) == 3333
    assert reais_para_centavos(100.0) == 10000
    assert centavos_para_reais(3333) == 33.33
    assert centavos_para_reais(10000) == 100.0


print("\n--- Testes concluídos ---")
