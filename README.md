# MyInvoices

Webapp pessoal para registrar trabalhos, faturar em GBP e acompanhar recebimentos.

- Registre trabalhos por cliente, local, data e tarifa.
- Gere e edite rascunhos por cliente e mês. Baixe cada invoice em PDF.
- Registre pagamentos e filtre por status. Veja o saldo por cliente e prazo.
- Exporte ou importe um backup em **Settings**.

## Acesso no navegador
Published with GitHub Pages

[Abra o MyInvoices no GitHub Pages](https://web-uk.github.io/MyInvoices/).

## Execução local

Na raiz do projeto, execute `python3 -m http.server 8000 --bind 127.0.0.1 --directory dist` e abra `http://127.0.0.1:8000`. O aplicativo usa arquivos estáticos e roda sem instalação de dependências. Em hospedagem, sirva a pasta `dist` por HTTPS.

Os registros ficam no armazenamento local do navegador e não sincronizam entre aparelhos. Backups e PDFs individuais são arquivos do usuário e não devem ser enviados ao repositório.
