# Divide Contas

Aplicação local para criar eventos em grupo, lançar despesas e descobrir,
no final, quem deve pagar o quê para quem — com o menor número possível
de transferências.

## Como rodar

Pré-requisito: Python 3.9 ou mais novo instalado no seu computador.

1. Abra um terminal na pasta `backend/`.
2. (Recomendado) Crie um ambiente virtual:
   ```
   python3 -m venv venv
   source venv/bin/activate        # Windows: venv\Scripts\activate
   ```
3. Instale as dependências:
   ```
   pip install -r requirements.txt
   ```
4. Inicie o servidor:
   ```
   python3 app.py
   ```
5. Abra o navegador em **http://localhost:5000**

Os dados ficam salvos em `backend/divide_contas.db` (SQLite). Esse arquivo
é criado automaticamente na primeira execução e persiste entre sessões —
você pode fechar o app e abrir de novo depois que os eventos continuam lá.
Para "zerar tudo", basta apagar esse arquivo (o app recria na próxima vez
que rodar).

## Como usar

1. **Criar um evento**: clique em "Novo evento", dê um título, escolha a
   moeda e cadastre os participantes que vão fazer parte desse evento.
2. **Lançar despesas**: na aba "Despesas", informe título, valor, quem
   pagou, a data, e quem participa da divisão. Escolha o modo:
   - **Igualmente**: divide o valor em partes iguais entre os marcados.
   - **Por cotas**: você define quantas cotas totais a conta tem e quantas
     cotas cada pessoa fica responsável. Ex: conta em 10 cotas, uma pessoa
     com 3 cotas paga 3/10 do valor.
   - **Manual**: você digita o valor exato de cada participante. A soma
     precisa fechar com o valor total da despesa (o app valida isso e
     avisa se não fechar).
3. **Relatório**: na aba "Relatório", veja o total gasto, o saldo de cada
   participante (quem está no positivo ou no negativo) e a lista de
   transferências sugeridas para zerar todas as dívidas com o menor
   número possível de pagamentos entre as pessoas.

## Estrutura do projeto

```
divide-contas/
├── backend/
│   ├── app.py            # API Flask (rotas /api/...)
│   ├── database.py       # conexão e inicialização do SQLite
│   ├── divisao.py        # lógica pura de divisão e simplificação de dívidas
│   ├── schema.sql        # schema do banco de dados
│   ├── test_divisao.py   # testes da lógica de divisão
│   └── requirements.txt
└── frontend/
    ├── index.html
    ├── styles.css
    └── app.js
```

## Detalhes técnicos relevantes

- Todos os valores monetários são convertidos para **centavos (inteiros)**
  internamente antes de qualquer cálculo de divisão, evitando os erros de
  arredondamento típicos de aritmética de ponto flutuante com dinheiro.
- O algoritmo de simplificação de dívidas usa uma estratégia *greedy*:
  a cada passo, casa o maior credor com o maior devedor. Isso minimiza
  o número de transações necessárias para zerar todos os saldos.
- Pode rodar os testes da lógica de divisão a qualquer momento com:
  ```
  cd backend && python3 test_divisao.py
  ```
