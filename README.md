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
npm run local
```

1. Abra **http://127.0.0.1:15221**.
2. Entre em **Monitores → Novo monitor**. Escolha um nome, qualquer URL HTTPS pública válida de um serviço que você tenha autorização para monitorar, o intervalo e o limite de latência. Para um destino privado IPv4 (RFC1918), a interface exibirá uma prova de controle antes de iniciar checagens.
3. Opcionalmente marque **Exibir na página de status**. O monitor começará a ser checado automaticamente quando o destino estiver autorizado pela política de rede.
4. Deixe o processo aberto. Para encerrar, use Ctrl+C. Na próxima vez, basta `npm run local`.

O SQLite é criado automaticamente na pasta `.hex-local/`, que começa vazia (nenhum site do autor é cadastrado), e guarda os dados no arquivo `hex.sqlite`. Não precisa instalar SQLite separadamente, Docker, PostgreSQL ou Wrangler, nem criar uma conta Cloudflare. Os serviços cadastrados e a porta ficam registrados localmente na pasta, ignorada pelo Git. Para mudar a porta:

```bash
npm run local -- --port 15225
```

Use `--data-dir caminho` para uma instância com banco separado. O servidor local escuta exclusivamente em loopback; não o exponha por túnel ou proxy à internet. Quando o computador ou processo desliga, as checagens param. Para monitoramento externo contínuo, hospede a Hex em uma infraestrutura independente dos serviços monitorados.

### Cadastro seguro de endereços

A instalação local não exige lista de domínios no terminal ou configuração externa. Informe uma URL HTTPS, sem usuário/senha, parâmetros ou fragmentos. O cadastro só resolve DNS; não acessa o destino imediatamente.

- A Hex revalida **todos** os endereços DNS em cada checagem e conecta via HTTPS a um IP já aprovado, preservando o hostname e a validação TLS do certificado. DNS misto público/privado, loopback, endereços de metadata, link-local, multicast, reservados e IPv6 não global são rejeitados; não há redirecionamentos nem ignorância de certificados.
- Um serviço em rede IPv4 privada RFC1918 (10/8, 172.16/12, 192.168/16) precisa comprovar controle. No detalhe do monitor, copie o código aleatório e publique seu conteúdo exato no arquivo `/.well-known/hex-verification.txt` do **mesmo origin HTTPS** (incluindo a porta, se houver). Volte à Hex e clique em **Verificar controle**.
- Somente essa verificação iniciada pelo proprietário utiliza GET e lê até 256 bytes do caminho fixo, com TLS válido e sem redirecionamento. O código expira em 30 minutos. Uma prova válida se vincula ao origin e ao conjunto de IPs resolvidos. Se o DNS mudar, as checagens privadas param e a interface solicita uma nova prova. Antes de comprovado o controle não são executados HEAD nem medições de disponibilidade. Remova o arquivo de prova quando a verificação for concluída.
- A Hex monitora o endpoint HTTP por HTTPS, não substitui um monitor de rede interno. Endereços loopback, ULA IPv6 e os outros intervalos bloqueados não podem ser liberados por prova de controle. Não exponha a API local por proxy ou túnel.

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
3. Copie `wrangler.jsonc` para `wrangler.production.jsonc`, ignorado pelo Git. Substitua o ID placeholder pelo ID do D1 criado. Mude `HEX_ALLOWED_HOSTS` (vazio por padrão) para **seus domínios públicos autorizados**; altere `HEX_ORIGIN` para seu endereço HTTPS. O Worker hospedado mantém essa lista e não permite monitoramento de redes privadas. Configure o domínio personalizado conforme [a documentação de Workers](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/).
4. Aplique as migrações: `npx wrangler d1 migrations apply hex-db --remote --config wrangler.production.jsonc`. Bancos novos começam vazios; bancos existentes mantêm seus registros.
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

Testes cobrem o servidor local e SQLite, o scheduler compartilhado, acesso privado, validação de endereços, DNS pinning, controle de rede privada, incidente/recuperação e alertas Discord com fetch simulado. O teste D1 isolado usa a porta 15222 e nunca deve rodar contra dados reais. Os scripts de desenvolvimento anteriores no diretório `scripts/` são destinados à instância local emulada do autor, não são necessários para a instalação normal.

## Escopo atual

Beta de um único proprietário, com até dez monitores por instância. Não há cadastro multiusuário na demonstração. A interface possui identidade vetorial original com a mascote Hex, navegação responsiva e suporte a movimento reduzido. Código, migrações e testes estão neste repositório; credenciais, dados de monitoramento e configurações específicas de produção permanecem privados.

Código da Hex sob a [licença MIT](LICENSE). Fontes distribuídas sob suas respectivas licenças OFL na pasta `frontend/public/fonts/`.
