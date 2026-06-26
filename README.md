# SharePay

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
   número possível de pagamentos entre as pessoas. Use o botão
   "Gerar imagem para compartilhar" para baixar um PNG pronto para
   mandar no WhatsApp.
4. **Encerrar lançamentos**: quando todas as despesas do evento já foram
   lançadas, clique em "Encerrar lançamentos" no topo. Isso bloqueia
   novas despesas e edição de participantes, mas você ainda pode
   registrar pagamentos (baixas). Clique em "Reabrir lançamentos" para
   desfazer.
5. **Registrar pagamentos (baixas)**: na aba "Relatório", registre quando
   alguém pagar (total ou parcialmente) o que deve. O saldo é atualizado
   automaticamente, e o pagamento pode ser excluído depois caso tenha
   sido lançado por engano.
6. **Grupos**: na aba "Participantes", crie um grupo (ex: "Família Silva")
   e atribua os participantes a ele pelo seletor ao lado de cada nome.
   No relatório final, dívidas entre membros do mesmo grupo são abatidas
   automaticamente entre si antes de entrar no cálculo com o resto dos
   participantes — útil para casais ou para pais que cobrem a parte dos
   filhos. O relatório mostra esse abatimento em destaque, tanto na tela
   quanto na imagem PNG gerada.

## Estrutura do projeto

```
divide-contas/
├── iniciar.bat           # atalho para Windows: ativa o venv e abre o app
├── backend/
│   ├── app.py            # API Flask (rotas /api/...)
│   ├── database.py       # conexão, inicialização e migração do SQLite
│   ├── divisao.py        # lógica pura de divisão, pagamentos, grupos e simplificação
│   ├── schema.sql        # schema do banco de dados
│   ├── test_divisao.py   # testes da lógica de divisão
│   └── requirements.txt
└── frontend/
    ├── index.html
    ├── styles.css
    ├── app.js
    └── html2canvas.min.js   # biblioteca local para gerar a imagem do relatório
```

## Detalhes técnicos relevantes

- Todos os valores monetários são convertidos para **centavos (inteiros)**
  internamente antes de qualquer cálculo de divisão, evitando os erros de
  arredondamento típicos de aritmética de ponto flutuante com dinheiro.
- O algoritmo de simplificação de dívidas usa uma estratégia *greedy*:
  a cada passo, casa o maior credor com o maior devedor. Isso minimiza
  o número de transações necessárias para zerar todos os saldos.
- **Grupos**: antes da simplificação geral, saldos de membros do mesmo
  grupo são somados entre si. O participante com maior saldo em módulo
  (antes do abatimento) "representa" o grupo nas transações com o
  restante dos participantes; os demais membros do grupo ficam com
  saldo zero perante o resto do evento.
- O banco de dados migra automaticamente colunas/tabelas novas em
  versões anteriores do `divide_contas.db` sem apagar dados existentes
  (ver `_aplicar_migracoes` em `database.py`).
- Pode rodar os testes da lógica de divisão a qualquer momento com:
  ```
  cd backend && python3 test_divisao.py
  ```
