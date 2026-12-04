# MyInvoices

Webapp pessoal para registrar trabalhos, faturar em GBP e acompanhar recebimentos.

- Registre trabalhos por cliente, local, data e tarifa.
- Gere e edite rascunhos por cliente e mês. Em invoices já emitidas, use **Edit PDF** para corrigir os dados do documento, adicionar ou retirar trabalhos e baixar a versão corrigida. Trabalhos retirados ficam disponíveis novamente em **Jobs**.
- Registre pagamentos e filtre por status. Veja o saldo por cliente e prazo.
- Exporte ou importe um backup em **Settings**.

## Acesso no navegador
Published with GitHub Pages

[Abra o MyInvoices no GitHub Pages](https://web-uk.github.io/MyInvoices/).

## Execução local

Na raiz do projeto, execute `python3 -m http.server 8000 --bind 127.0.0.1 --directory dist` e abra `http://127.0.0.1:8000`. O aplicativo usa arquivos estáticos e roda sem instalação de dependências. Em hospedagem, sirva a pasta `dist` por HTTPS.

Os registros ficam no armazenamento local do navegador e não sincronizam entre aparelhos. Backups e PDFs individuais são arquivos do usuário e não devem ser enviados ao repositório.

## Testes antes da publicação

O GitHub Actions testa o MyInvoices no WebKit antes de publicar no GitHub Pages. A publicação só ocorre se a suíte passar. Os testes usam registros fictícios e cobrem a leitura de backups anteriores, o fluxo de trabalho e emissão, o layout em tela estreita e a revisão de um PDF com pagamento registrado.

Para executar a mesma suíte localmente, use Node.js 24 e Python 3. Rode `npm ci`, `npx playwright install webkit` e `npm test`.
