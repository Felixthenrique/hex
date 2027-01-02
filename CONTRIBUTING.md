# Contribuindo com a Hex

1. Faça um fork do repositório e crie um branch que descreva a mudança, como `feature/notification-settings` ou `fix/monitor-timeline`.
2. Instale e valide localmente com Node.js 24 LTS:

   ```bash
   npm ci
   npm --prefix frontend ci
   npm run format:check
   npm test
   npm run build
   ```

3. Use `npm run format` antes de enviar alterações de código. Faça commits focados em uma alteração coerente, com mensagens descritivas. Inclua testes para comportamentos novos ou corrigidos.
4. Abra um pull request para `main`, descreva o problema, a solução e os testes realizados. Aguarde a revisão e a aprovação dos três checks de CI exigidos no GitHub antes do merge.

Não publique tokens, URLs de webhooks, credenciais, dados de monitoramento, bancos SQLite, configurações pessoais de produção ou anotações privadas. Use destinos fictícios e transportes simulados nos testes; não execute testes contra serviços reais sem autorização.
