# MyInvoices

Webapp pessoal para registrar trabalhos, faturar em GBP e acompanhar recebimentos.

- Registre trabalhos por cliente, local, data e tarifa.
- Gere e edite rascunhos por cliente e mês. Confirme os dados de contato e a data ou o intervalo do serviço ao emitir.
- Faturas emitidas ficam bloqueadas. Use **Create replacement** para corrigir uma fatura sem pagamento ativo. A substituta ganha outro número e referência à original. O PDF original continua disponível no histórico.
- Registre pagamentos e estornos com histórico. Filtre faturas por status e período do serviço. O total recebido no **Overview** usa a data do pagamento.
- Exporte os recebimentos em CSV e confira o resumo do backup JSON antes de restaurar em **Settings**.

## Acesso no navegador
Published with GitHub Pages

[Abra o MyInvoices no GitHub Pages](https://web-uk.github.io/MyInvoices/).

## Execução local

Na raiz do projeto, execute `python3 -m http.server 8000 --bind 127.0.0.1 --directory dist` e abra `http://127.0.0.1:8000`. O aplicativo usa arquivos estáticos e roda sem instalação de dependências. Em hospedagem, sirva a pasta `dist` por HTTPS.

Os registros ficam no armazenamento local do navegador e não sincronizam entre aparelhos. Use **Download backup** para transferir os dados. O aplicativo bloqueia a restauração que alteraria faturas emitidas ou eventos de pagamento já registrados nesse navegador. Backups e PDFs individuais são arquivos do usuário e não devem ser enviados ao repositório.

## Testes antes da publicação

O GitHub Actions testa o MyInvoices no WebKit antes de publicar no GitHub Pages. A publicação só ocorre se a suíte passar. Os testes usam registros fictícios e cobrem backups anteriores, emissão, substituição, pagamentos, layout em tela estreita e preservação dos bytes de um PDF histórico.

Para executar a mesma suíte localmente, use Node.js 24 e Python 3. Rode `npm ci`, `npx playwright install webkit` e `npm test`.
