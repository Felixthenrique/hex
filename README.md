# Hex — Beta v0.1.0

<p align="center">
  <img src="frontend/public/brand/hex-logo-dark.svg" alt="Hex" width="180"/>
</p>

A Hex monitora disponibilidade, respostas HTTPS e incidentes de aplicações web. É um projeto **self-hosted** de código aberto: você pode rodá-lo no seu próprio computador, sem conta na Cloudflare, banco externo ou serviços pagos.

**Demonstração real:** [hex.tfelix.dev](https://hex.tfelix.dev) · [Status público](https://hex.tfelix.dev/#/status). O painel desse deploy é privado. Para criar seus monitores, instale uma instância própria.

## Instalação local

Pré-requisitos: [Node.js 24 LTS](https://nodejs.org/) (inclui npm e SQLite) e Git. Abra um terminal no Windows, macOS ou Linux:

```bash
git clone https://github.com/Felixthenrique/hex.git
cd hex
npm ci
npm --prefix frontend ci
npm run build
npm run local -- --hosts meusite.dev,api.meusite.dev
```

Substitua `meusite.dev,api.meusite.dev` por domínios HTTPS que você tem autorização para monitorar. Use somente os nomes dos domínios, sem `https://`, porta ou caminho. Essa lista não cadastra os monitores: ela autoriza os endereços que poderão ser adicionados na interface.

1. Abra **http://127.0.0.1:15221**.
2. Entre em **Monitores → Novo monitor**. Escolha um nome, o endereço HTTPS autorizado, o intervalo e o limite de latência.
3. Opcionalmente marque **Exibir na página de status**. O monitor começará a ser checado automaticamente.
4. Deixe o processo aberto. Para encerrar, use Ctrl+C. Na próxima vez, basta `npm run local`.

O SQLite é criado automaticamente na pasta `.hex-local/`, que começa vazia (nenhum site do autor é cadastrado), e guarda os dados no arquivo `hex.sqlite`. Não precisa instalar SQLite separadamente, Docker, PostgreSQL ou Wrangler, nem criar uma conta Cloudflare. Os domínios e a porta ficam registrados localmente na pasta, ignorada pelo Git. Caso precise mudar a porta ou autorizar novos domínios:

```bash
npm run local -- --hosts meusite.dev,api.meusite.dev --port 15225
```

Use `--data-dir caminho` para uma instância com banco separado. O servidor local escuta exclusivamente em loopback; não o exponha por túnel ou proxy à internet. Quando o computador ou processo desliga, as checagens param. Para monitoramento externo contínuo, hospede a Hex em uma infraestrutura independente dos serviços monitorados.

## O que a Hex faz

- Verifica endpoints HTTPS em intervalos configuráveis de 5 a 60 minutos.
- Registra latência, disponibilidade, histórico de checagens e incidentes.
- Confirma incidentes após duas observações anormais consecutivas e registra a recuperação.
- Respeita backoff quando a fonte limita as requisições. Não segue redirecionamentos.
- Compartilha somente os monitores escolhidos, sem expor URLs privadas, IDs ou latência individual na página de status pública.
- Tem alertas opcionais de incidentes e recuperação via webhook Discord.

A disponibilidade é calculada com medições reais; não trata checagens ausentes como sucesso. Após três intervalos sem observação recente, o estado passa a pendente.

## Arquitetura

| Camada | Local | Deploy do autor |
| --- | --- | --- |
| Interface | React, TypeScript, Vite, Lucide | Mesma interface |
| API e monitoramento | Node.js 24 + núcleo TypeScript compartilhado | Cloudflare Workers |
| Dados | SQLite nativo (`node:sqlite`) | Cloudflare D1 |
| Agendamento | Timer local; reserva atômica dos monitores | Cron Trigger `*/5 * * * *` |

```text
Timer local / Cron Trigger
          ↓
   Monitoramento TypeScript → HEAD HTTPS do endpoint autorizado
          ↓
  SQLite local / Cloudflare D1
          ↓
  API → interface / página de status
```

Os adaptadores usam o mesmo SQL e a mesma lógica de transações. O scheduler reserva monitores devidos atomicamente, descarta respostas obsoletas e mantém snapshots para reduzir consultas repetidas. O histórico local e o deploy do autor são separados.

## Hospedagem própria na Cloudflare (opcional)

O modo local é independente da Cloudflare. Se quiser manter o monitoramento ativo mesmo com seu computador desligado, você também pode hospedar a instância em sua própria conta de Workers e D1. Leia os [limites do Workers](https://developers.cloudflare.com/workers/platform/limits/) e os [limites e preços do D1](https://developers.cloudflare.com/d1/platform/pricing/) antes de decidir.

1. Autentique o Wrangler: `npx wrangler login`.
2. Crie um D1 dedicado: `npx wrangler d1 create hex-db --update-config=false`.
3. Copie `wrangler.jsonc` para `wrangler.production.jsonc`, ignorado pelo Git. Substitua o ID placeholder pelo ID do D1 criado. Mude `HEX_ALLOWED_HOSTS` para **seus** domínios; altere `HEX_ORIGIN` para seu endereço HTTPS. Configure o domínio personalizado conforme [a documentação de Workers](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/).
4. Aplique as migrações: `npx wrangler d1 migrations apply hex-db --remote --config wrangler.production.jsonc`. A primeira migration histórica contém os dois monitores de exemplo da instância do autor. **Somente no banco novo e vazio da sua própria instância**, remova esses registros antes do primeiro deploy:
   ```bash
   npx wrangler d1 execute hex-db --remote --config wrangler.production.jsonc --command "DELETE FROM monitors WHERE id IN ('8c8c3342-11b0-4a39-b4e2-000000000001','8c8c3342-11b0-4a39-b4e2-000000000002');"
   ```
   Nunca faça isso em um banco que já contém dados de produção.
5. Configure uma credencial de proprietário forte (32 caracteres ou mais) como secret do Worker, nunca no código. `npx wrangler deploy --config wrangler.production.jsonc`, depois `npx wrangler secret put HEX_OWNER_TOKEN --config wrangler.production.jsonc`. Sem a credencial, a API privada fica bloqueada.
6. Valide o HTTPS, a resposta 401 da API privada sem autenticação e uma execução do cron. Não adicione o domínio aos sites monitorados sem autorização.

## Alertas Discord (opcional)

Configure apenas um webhook de um canal autorizado. Para a instância local, defina a variável de ambiente `HEX_DISCORD_WEBHOOK` antes de iniciar o processo (não a publique no Git ou screenshots). Para sua instância Worker, use:

```bash
npx wrangler secret put HEX_DISCORD_WEBHOOK --config wrangler.production.jsonc
```

Informe a URL canônica HTTPS do Discord quando solicitado (`https://discord.com/api/webhooks/<id>/<token>`, sem parâmetros). Sem esse segredo, não são enfileirados nem enviados novos alertas.

- As mensagens são enfileiradas na mesma transação do incidente: abertura confirmada e recuperação. Pausar não gera recuperação, e eventos antigos não são reenviados.
- A fila tem reserva atômica, chave única por transição e destinatário, backoff para HTTP 429, até quatro envios por ciclo, até 200 pendentes e expiração de 24h. Uma falha ambígua de rede ou 5xx não é repetida automaticamente, evitando mensagens duplicadas quando não é possível confirmar a entrega.
- Só são enviados nome, estado e horários; não há URL, credencial ou menções automáticas. A fila não é pública.

## Testes e desenvolvimento

```bash
npm test
npm run build
npm run deploy:check
```

Testes cobrem o servidor local e SQLite, o scheduler compartilhado, acesso privado, validação de domínios, incidente/recuperação e alertas Discord com fetch simulado. O teste D1 isolado usa a porta 15222 e nunca deve rodar contra dados reais. Os scripts de desenvolvimento anteriores no diretório `scripts/` são destinados à instância local emulada do autor, não são necessários para a instalação normal.

## Escopo atual

Beta de um único proprietário, com até dez monitores por instância. Não há cadastro multiusuário na demonstração. A interface possui identidade vetorial original com a mascote Hex, navegação responsiva e suporte a movimento reduzido. Código, migrações e testes estão neste repositório; credenciais, dados de monitoramento e configurações específicas de produção permanecem privados.

Código da Hex sob a [licença MIT](LICENSE). Fontes distribuídas sob suas respectivas licenças OFL na pasta `frontend/public/fonts/`.
