# MyInvoices para sole traders no Reino Unido

## Estrutura

**Invoices** acompanha a emissão e a cobrança. **Accounting** reúne a data fiscal, as entradas e saídas e a conferência com o banco. Os dois usam os mesmos recebimentos registrados. A nota de crédito, o reembolso e o histórico de envio têm registros próprios. Uma mudança no livro-caixa não edita o documento emitido.

## Como usar e conferir

| Recomendação | Entrega e critério de aceite |
| --- | --- |
| **Livro-caixa e ano fiscal** | Em **Accounting → Transactions**, registre despesas, receitas avulsas e transferências. As baixas de faturas aparecem automaticamente na data do recebimento. O seletor usa 6 de abril a 5 de abril. Teste £400 em 5/4 e £600 em 6/4 e confira os dois anos separadamente. |
| **Categorias, atividades e comprovantes** | Escolha a categoria conforme o tipo de transação. Receitas e despesas usam categorias de atividade autônoma do HMRC. Transferências e valores pendentes de alocação usam categorias internas. Informe o nome da atividade quando precisar filtrar seus registros. Use **Set activity** para classificar os recebimentos de uma fatura. Anexe JPG, PNG ou PDF até 500 KB. Transferências pessoais e recebimentos ainda não alocados ficam fora dos totais de receita e despesa. |
| **Conciliação** | Em **Bank review**, baixe o modelo, organize o CSV nas colunas Date, Description, Amount e ID opcional. Use o mesmo rótulo da conta nas importações. Depósitos são positivos e saídas, negativas. Revise a prévia. Selecione um ou mais lançamentos que somem a linha, ou registre a explicação. A conferência é manual e reimportar o mesmo arquivo não duplica linhas. Prefira o ID do banco quando houver extratos com períodos sobrepostos e lançamentos idênticos. |
| **Fechamento e contador** | Em **Year-end**, salve uma versão do CSV do período e exporte o ZIP com livro-caixa, conferência bancária, faturas, créditos, comprovantes e versões salvas disponíveis no recorte. Uma correção posterior permite comparar a versão anterior. O resultado exibido é operacional, com base no caixa registrado. |
| **Recuperação fora do dispositivo** | Exporte o backup completo em JSON e guarde uma cópia segura fora do navegador. A prévia mostra o volume de dados e a restauração protege registros já emitidos e históricos contábeis do perfil. Teste a restauração em perfil vazio. O ZIP para o contador é um pacote de trabalho e o JSON é o formato de restauração. |
| **Dados e entrega da fatura** | Em Settings, use **Name or company** para o nome legal e os novos campos para nome comercial e endereço de notificações. Abra a fatura para registrar a entrega ou preparar um lembrete. O envio continua sob controle do usuário. Novos dados do emissor são incorporados aos próximos rascunhos. |
| **Créditos, cancelamento e reembolso** | Um crédito parcial ou integral reduz o saldo e gera nota separada em GBP para operações sem VAT. Depois que o dinheiro sair da conta, registre o reembolso separadamente. Use reversão para corrigir uma baixa errada. Confira que o PDF original continua idêntico. |
| **Excedentes** | Registre o depósito excedente em **Unallocated receipt**. Aloque a um saldo de fatura quando identificado. Se alocar só parte, o restante continua não alocado. Revise a classificação fiscal de adiantamentos com o contador. |
| **CIS** | Se aplicável ao contrato, use **Record payment** e informe o líquido recebido e o CIS retido separadamente. O saldo considera o bruto e a conciliação considera o líquido bancário. Guarde os demonstrativos do contratante. |

## Escopo do piloto

O app funciona no mesmo navegador com armazenamento local. O limite de espaço do navegador pode ser menor que o limite de importação. Backup automático, sincronização autenticada e acesso compartilhado para o contador dependem de hospedagem com controle de acesso, retenção e restauração verificadas.

O pacote é para conferência contábil. VAT, regime por competência e submissão de Making Tax Digital exigem fluxos próprios. Valide o mapeamento e a importação do CSV com o contador ou com o software escolhido antes de usar os dados numa entrega ao HMRC.

- [GOV.UK · Registros de autônomos, cash basis e ano fiscal](https://www.gov.uk/self-employed-records)
- [HMRC · Registros digitais e transferência para Making Tax Digital](https://www.gov.uk/guidance/use-making-tax-digital-for-income-tax/create-digital-records)
- [HMRC · Registro de retenções CIS](https://www.gov.uk/what-you-must-do-as-a-cis-subcontractor/pay-tax-and-claim-back-deductions)
- [GOV.UK · Dados da fatura para sole traders](https://www.gov.uk/invoicing-and-taking-payment-from-customers/invoices-what-they-must-include)

- [HMRC · Categorias de atividade autônoma para atualizações trimestrais](https://www.gov.uk/government/publications/update-notice-for-making-tax-digital-for-income-tax/making-tax-digital-for-income-tax-update-notice)
