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
                           D1: checks, incidents, monitors, snapshots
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

O projeto está em beta. O escopo inicial é um único proprietário e até dez monitores de domínios autorizados, com intervalos de cinco a sessenta minutos. Contas multiusuário e alertas externos ainda não fazem parte desta versão. O monitoramento não substitui a observabilidade de infraestrutura e não identifica sozinho a causa de uma indisponibilidade.

## Design

Identidade gráfica original da Hex: um pequeno gato demoníaco que sinaliza o estado dos serviços. A interface usa assets SVG independentes, respeita as preferências de movimento reduzido e utiliza cores de estado acompanhadas de texto.
