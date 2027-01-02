# Hex — Beta v0.1.0

Monitoramento externo de disponibilidade para aplicações web. A Hex verifica endpoints HTTPS em uma rotina independente da infraestrutura monitorada e registra latência, histórico e incidentes. A página de status pode ser aberta sem acesso ao painel privado.

## Stack

- **React + TypeScript + Vite** — interface responsiva, identidade vetorial própria e Lucide.
- **Cloudflare Workers + TypeScript** — API serverless e execução dos probes.
- **Cloudflare D1** — banco SQL baseado em SQLite.
- **Cron Triggers** — rotina de verificação a cada cinco minutos.

### Como funciona

```text
Cron Trigger (*/5 * * * *) → Worker → HEAD HTTPS dos endpoints autorizados
                                ↓
                           D1: checks, incidents, monitors, snapshots, alert_outbox
                                ↓
                         API + frontend / página de status
```

O scheduler reserva cada monitor devido por uma atualização atômica. Cada resultado usa um token de execução e a revisão do monitor para descartar respostas obsoletas. Duas observações anormais consecutivas confirmam um incidente; uma resposta saudável encerra o registro. Redirecionamentos não são seguidos e limitação da fonte é classificada separadamente, respeitando backoff. Os dados recentes são agregados em snapshots para evitar consultas repetidas ao histórico em cada visita. Após três intervalos sem observação recente, o estado deixa de ser exibido como online.

A disponibilidade é calculada somente com checagens efetivamente medidas. Não existe histórico simulado. A página pública omite URLs, IDs internos, latências individuais e monitores privados.

## Desenvolvimento local

Requisitos: Node.js 24 e npm.

```bash
npm ci
npm --prefix frontend ci
npm run build
npm run db:local
npm run dev
```

Acesse `http://127.0.0.1:15221/`. O D1 local é emulado pelo Wrangler; o painel aceita a sessão de desenvolvimento somente em loopback. Para executar o cron local, use o Local Explorer do Wrangler:

```bash
curl -X POST 'http://127.0.0.1:15221/cdn-cgi/local/explorer/api/local/scheduled?worker=hex-monitor' \
  -H 'Content-Type: application/json' \
  -d '{"cron":"*/5 * * * *"}'
```

No macOS, `./scripts/start-local.sh` configura o serviço de desenvolvimento independente do terminal e o cron local; `./scripts/stop-local.sh` encerra somente a Hex.

## Testes

```bash
npm test
npm run build
npm run deploy:check
```

Os testes unitários verificam destinos, redirecionamento, classificação HTTP e cálculo de disponibilidade. O teste de integração `scripts/test-worker-integration.mjs` é restrito a uma instância D1 descartável na porta 15222. Nunca execute em dados reais. O teste de navegador `scripts/test-browser.cjs` usa Playwright.

## Produção

O Worker está preparado para Cloudflare Workers Static Assets. O arquivo de configuração contém um ID de D1 **placeholder** e não publica em workers.dev. Antes do deploy:

1. Criar um D1 dedicado na conta Cloudflare e substituir o ID placeholder no arquivo de configuração local.
2. Aplicar as migrations remotamente e restringir a allowlist a domínios públicos verificados pelo proprietário.
3. Configurar `HEX_OWNER_TOKEN` como segredo do Worker (mínimo de 32 caracteres), nunca no Git. A API privada exige autenticação; a API pública de status é somente leitura.
4. Executar os testes e o dry-run, configurar o domínio personalizado e verificar uma execução do Cron Trigger fora da rede monitorada.

O projeto está em beta. O escopo inicial é um único proprietário e até dez monitores de domínios autorizados, com intervalos de cinco a sessenta minutos. Contas multiusuário ainda não fazem parte desta versão. O monitoramento não substitui a observabilidade de infraestrutura e não identifica sozinho a causa de uma indisponibilidade.

## Alertas Discord (opcional)

O webhook é configurado apenas no servidor pelo proprietário. Sem o segredo, não são enfileirados nem enviados novos alertas. Para habilitar, obtenha um webhook de um canal privado autorizado e execute, no terminal:

```bash
npx wrangler secret put HEX_DISCORD_WEBHOOK
```

Informe a URL canônica HTTPS do Discord quando solicitado (`https://discord.com/api/webhooks/<id>/<token>`, sem parâmetros). Não publique a URL, não a escreva em `wrangler.jsonc` e não a inclua em screenshots. Em desenvolvimento, um webhook pode ser configurado em `.dev.vars` (ignorado pelo Git); testes usam um destino fictício e fetch simulado.

- A Hex só enfileira eventos reais de abertura após duas checagens anormais consecutivas e de recuperação após a primeira resposta saudável. Pausar um monitor não envia uma mensagem de recuperação. Nenhuma reconstrução retroativa de eventos é enviada.
- O evento e a inserção na fila acontecem na mesma transação D1, com uma chave única por incidente/transição. Uma alteração atômica reserva o envio e impede que dois crons enviem o mesmo item simultaneamente. A mensagem tem apenas nome do monitor, estado e horários, sem URLs, credenciais ou menções automáticas.
- Até quatro envios por cron, fila de até 200 itens pendentes/em envio, expiração após 24h, até seis tentativas para HTTP 429 respeitando `Retry-After` e backoff exponencial. A recuperação aguarda a tentativa de abertura do mesmo incidente. Se o destino exceder a capacidade, a fila pode expirar ou deixar de aceitar eventos; o histórico de monitoramento continua sendo a fonte da verdade.
- O Discord não oferece chave de idempotência. Timeout, falha de rede, HTTP 5xx ou uma reserva expirada após possível envio são registrados como incertos e não repetidos automaticamente para evitar duplicatas. Respostas 2xx confirmam entrega HTTP; redirecionamentos e demais erros 4xx não são repetidos. Uma falha pode, portanto, resultar em ausência de mensagem.
- Itens terminados são removidos após sete dias. Alterar o segredo invalida a correspondência com itens da fila anterior; alertas antigos não são enviados a um novo canal. Para desativar: `npx wrangler secret delete HEX_DISCORD_WEBHOOK`. A fila não é exposta pela API pública nem pelo painel.
- Antes de habilitar, aplique a migration `0002_discord_alerts.sql` e verifique o envio apenas para o canal autorizado. A implementação usa um segredo da Workers e o mesmo cron, sem serviços pagos adicionais. O plano Free limita cron a 10 ms de CPU e 50 subrequests; os envios são limitados por execução e a latência de rede não é CPU. Meça o consumo real no dashboard Cloudflare antes de expandir a quantidade de monitores.

## Design

Identidade gráfica original da Hex: um pequeno gato demoníaco que sinaliza o estado dos serviços. A interface usa assets SVG independentes, respeita as preferências de movimento reduzido e utiliza cores de estado acompanhadas de texto.
