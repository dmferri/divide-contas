import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from divisao import *

erros = []

def teste(nome):
    def dec(fn):
        try:
            fn()
            print(f"OK   {nome}")
        except Exception as e:
            print(f"FAIL {nome}: {e}")
            erros.append(nome)
    return dec

@teste("divisão igual sem resto")
def _(): assert dividir_igualmente(10000, [1,2,3,4]) == {1:2500,2:2500,3:2500,4:2500}

@teste("divisão igual com resto — soma fecha")
def _():
    r = dividir_igualmente(10000, [1,2,3])
    assert sum(r.values()) == 10000
    assert max(r.values()) - min(r.values()) <= 1

@teste("divisão por cotas proporcional")
def _():
    r = dividir_por_cotas(20000, {1:4,2:2,3:2,4:1,5:1}, 10)
    assert sum(r.values()) == 20000
    assert r[1] == 8000

@teste("divisão por cotas — soma errada levanta erro")
def _():
    try: dividir_por_cotas(10000, {1:3,2:2}, 10); assert False
    except DivisaoInvalidaError: pass

@teste("divisão por cotas — resto de centavos fecha")
def _():
    r = dividir_por_cotas(10000, {1:1,2:1,3:1}, 3)
    assert sum(r.values()) == 10000

@teste("divisão manual válida")
def _(): validar_divisao_manual(10000, {1:3000,2:5000,3:2000})

@teste("divisão manual inválida levanta erro")
def _():
    try: validar_divisao_manual(10000, {1:3000,2:5000,3:1000}); assert False
    except DivisaoInvalidaError: pass

@teste("saldos simples")
def _():
    s = calcular_saldos([1,2,3], [{"pago_por":1,"valor_total_centavos":10000,"divisao":{1:3334,2:3333,3:3333}}])
    assert s[1] == 6666; assert s[2] == -3333; assert sum(s.values()) == 0

@teste("aplicar pagamentos — parcial")
def _():
    r = aplicar_pagamentos({1:10000,2:-10000}, [{"de":2,"para":1,"valor_centavos":4000}])
    assert r[1] == 6000; assert r[2] == -6000

@teste("simplificação — caso clássico")
def _():
    t = simplificar_dividas({1:6666,2:-3333,3:-3333})
    assert len(t) == 2
    assert sum(v for _,c,v in t if c == 1) == 6666

@teste("simplificação — minimiza transações")
def _():
    t = simplificar_dividas({"A":-100,"B":0,"C":100,"D":0})
    assert len(t) == 1 and t[0] == ("A","C",100)

@teste("abatimento de grupo — casal")
def _():
    s, d = aplicar_abatimento_grupos({1:-1000,2:2000,3:-1000}, {1:100,2:100})
    assert s[2] == 1000; assert s[1] == 0; assert s[3] == -1000
    assert d[0]["saldo_liquido"] == 1000

@teste("abatimento de grupo — representante fixo não muda após pagamento")
def _():
    # Antes: Leonardo(2) tem maior saldo, é representante
    saldos_antes = {1:1000, 2:3000, 3:-4000}  # 1 e 2 no grupo 99
    _, d1 = aplicar_abatimento_grupos(saldos_antes, {1:99,2:99})
    rep_original = d1[0]["representante_id"]
    assert rep_original == 2  # 2 tem maior saldo em módulo

    # Após pagamento parcial: saldo do 2 cai, agora 1 teria maior módulo
    saldos_depois = {1:3500, 2:500, 3:-4000}
    # Sem fixar representante: mudaria
    _, d_sem_fix = aplicar_abatimento_grupos(saldos_depois, {1:99,2:99})
    assert d_sem_fix[0]["representante_id"] == 1  # mudou — isso é o bug

    # Com representante fixo: não muda
    _, d_com_fix = aplicar_abatimento_grupos(saldos_depois, {1:99,2:99},
                                              representante_fixo={99: rep_original})
    assert d_com_fix[0]["representante_id"] == 2  # manteve

@teste("pais e filhos — filho não aparece nas transações externas")
def _():
    saldos = {1:5000, 2:-2000, 3:-2000, 4:-1000}  # 1=pai(+50), 2=mae(-20), 3=filho(-20), 4=amigo(-10)
    grupo = {1:1, 2:1, 3:1}
    adj, _ = aplicar_abatimento_grupos(saldos, grupo)
    t = simplificar_dividas(adj)
    ids = {pid for par in t for pid in par[:2]}
    assert 2 not in ids and 3 not in ids, "Mãe e Filho não devem aparecer"

@teste("todos_quitados")
def _():
    assert todos_quitados({1:0,2:0,3:2}) == False  # 2 centavos ainda pendentes
    assert todos_quitados({1:0,2:0,3:0}) == True
    assert todos_quitados({1:1,2:-1,3:0}) == True  # dentro da tolerância de 1 centavo

print(f"\n{'OK' if not erros else 'FALHA'} — {len(erros)} erro(s) em {16} testes")
