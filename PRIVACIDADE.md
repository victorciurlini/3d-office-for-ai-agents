[English](PRIVACY.md) | [Português (Brasil)](PRIVACIDADE.md)

# Privacidade

O Escritório de Agentes roda na sua máquina. Este documento diz o que ele grava, o que guarda só na memória e o que sai do computador. Tudo foi conferido no código desta versão.

## O que é gravado em disco

A pasta é `~/.escritorio-agentes/` (ou a que a variável `ESCRITORIO_DIR` indicar). Nada daqui expira sozinho: **tudo fica até você apagar**, com duas exceções: o histórico de uso de tokens (`uso/`, abaixo), que guarda 12 meses, e as imagens das decisões (`anexos/`, abaixo), que saem quando a pergunta fecha. Fora do Windows, a pasta é criada com `0700` e o token e os arquivos de dados com `0600`.

| Arquivo | Conteúdo |
|---|---|
| `token` | O token de acesso ao servidor local (64 caracteres hexadecimais, gerado na primeira execução). Quem o tem comanda as suas sessões, então não o compartilhe. |
| `roles.json` | Qual sessão é o Gerente de Projeto de cada projeto (chave do projeto e id da sessão). |
| `pending-questions.json` | As perguntas e decisões ainda sem resposta (perguntas, decisões e "esperando o usuário"), **com o texto da pergunta, as opções, o contexto e as legendas das imagens**, para voltarem se o servidor reiniciar. Sem os arquivos anexados. No máximo 100. Cada entrada sai assim que a pergunta é respondida ou fecha, quando o prazo vence ou quando a sessão dela termina; "esperando o usuário" com mais de 24 horas não volta. Só fica nesta pasta. |
| `anexos/` | As imagens que um agente mostra numa decisão ou pergunta: uma **cópia** do arquivo, com nome gerado pelo servidor. Só existem enquanto a pergunta está aberta; a que não chegou a ser usada sai em cerca de 1 hora. No máximo 5 MB cada, 6 por pergunta e 200 MB ao todo. O arquivo original não é alterado, e nada sai da máquina. |
| `decisoes.log` | Registro de publicação, fechamento, restauração, falha e descarte de cada pedido de decisão: hora, ação, motivo, ids, chave do projeto, tipo, nome da ferramenta e número de tentativas. **Nunca** texto da pergunta, opções, contexto, resposta ou token. Roda por tamanho (cerca de 1 MB, mais um arquivo anterior, `decisoes.log.1`). |
| `session-queue.json` | Pedidos de sessão na fila (nome, prompt inteiro, modelo, effort, pasta, contexto e estado). Até 200; os encerrados saem primeiro. |
| `profile-roles.json` | O papel que você fixou para cada perfil de agente. |
| `session-titles.json` | O nome que você deu a cada sessão líder (chave do projeto, id da sessão e nome), no máximo 500. |
| `agent-names.json` | Os nomes que você dá aos sub-agentes: por projeto, por id de sessão e agente (enquanto o sub-agente roda) ou por perfil de agente. |
| `appearance.json` | A aparência que você escolhe para os personagens (cores, cabelo e acessório de uma lista fixa): por id de sessão e agente, por perfil de agente ou por papel. |
| `custom-roles.json` | Os papéis que você cria (identificador, nomes nos dois idiomas, sigla, cor e zona da mesa), no máximo 12. |
| `session-roles.json` | As sessões marcadas como Product Owner: chave do projeto e ids das sessões, até 200. |
| `cwds.json` | Até 5 pastas de trabalho por projeto (as mais recentes), usadas para achar o repositório do Kanban depois que o servidor reinicia. |
| `projects.json` | O Project do GitHub vinculado a cada projeto (dono, tipo, número, repositório) ou a escolha de usar só o quadro local, e a preferência de mover cards sozinho. |
| `uso/` | Só existe se você consentir: o histórico de uso de tokens (seção "Uso de tokens", abaixo). |
| `boards/<chave>.json` | O cache do Kanban de cada projeto. Guarda o vínculo com o Project e os ids dos campos; as colunas e opções; os cards (título, coluna, status, papel, agente, LT, Dev, QA, responsáveis, tipo, número, endereço, repositório, estado, etiquetas e PRs ligados); os cards locais, com a descrição (até 2000 caracteres); a ligação entre sessão e card; os cards ocultos; os PRs já vistos como mesclados; a fila de escritas pendentes (mover, papel, agente); e o estado offline. |
| `backups/` | Só existe se você roda `tools/sync-plugin.mjs` (sincronização de desenvolvimento): uma cópia da pasta anterior do plugin, em `backups/plugin-<data>/`. Usuários do plugin instalado não têm essa pasta. |

O servidor não grava prompts, eventos nem instruções em disco. Das perguntas, só as pendentes (`pending-questions.json`, acima).

Fora dessa pasta, o servidor grava só em dois casos, sempre com a sua confirmação no Elenco. O primeiro é **Criar arquivo**, no diálogo **Novo perfil**: o perfil de agente (`<nome>.md`, com o texto que você escreveu) em `.claude/agents/` da pasta do projeto ou em `~/.claude/agents/`; arquivo existente nunca é sobrescrito. O segundo é **Gravar no arquivo**, no diálogo **Modelo e esforço**: num perfil que já existe nessas mesmas pastas, só as linhas `model` e `effort` mudam, depois de a tela mostrar o arquivo e as linhas antes e depois. Arquivos de plugin nunca são alterados.

## Uso de tokens (só com consentimento)

O servidor pode ler os transcripts do Claude Code para somar o uso de tokens. **Ele só faz isso depois do seu consentimento**; antes, nenhum transcript é aberto nem listado. Consentir e apagar só valem pelo navegador, no painel de custo (botão **Custos**, atalho **U**): é nele que você permite a leitura, vê os números e apaga o histórico. No modo Demo o painel usa dados inventados e nada é lido. O custo é uma estimativa calculada nesta máquina, com a tabela de preços que vem no servidor (`server/precos.json`, que você pode sobrepor com um `precos.json` na pasta de dados); nenhum preço é buscado na internet.

**O que é lido:** os arquivos `projects/*/*.jsonl` e os dos sub-agentes (`subagents/agent-*.jsonl` e o `.meta.json` de cada um), de todos os projetos, na pasta do Claude (`~/.claude` ou `CLAUDE_CONFIG_DIR`). O arquivo passa pela memória, mas só os campos abaixo são extraídos. Links simbólicos e junções dentro de `projects/` não são seguidos. Para o tempo de cada card por coluna, o servidor também lê as trocas de coluna: do GitHub Project, quando você abre o painel (só dos cards mostrados, e de novo só quando o card mudou de coluna), e do quadro local, quando o navegador o grava.

**O que é guardado:** só números e identificadores, agregados por dia, sessão, agente, projeto, branch, modelo e velocidade:

- dia, primeiro e último instante de cada grupo;
- ids de sessão e de agente, se é sub-agente, tipo do agente e agente pai;
- nome da pasta do projeto (sem o caminho; a sua pasta pessoal vira `~`), um identificador dela e a branch;
- modelo, velocidade e a marca de pedido com prompt acima de 100 mil tokens;
- número de respostas e de tokens (entrada, saída, leitura de cache e escrita de cache);
- o número do card e de onde veio (nome da branch ou descrição do sub-agente);
- as trocas de coluna de cada card (em `uso/colunas.json`): identificador do card, hora, coluna de origem e de destino, e a coluna atual; nunca o título nem o texto do card. Se você já tinha permitido a coleta antes de isso existir, o painel de custo avisa uma vez, com o botão de apagar o histórico;
- para a leitura incremental: identificadores embaralhados (com sal local) de respostas e arquivos, o instante e os números de tokens de cada resposta, até onde cada arquivo foi lido, a data do consentimento e se o aviso das colunas já foi visto. Papel, vínculo com card e título são cruzados só na hora da consulta e não vão para `uso/`.

**Nunca** são guardados texto de conversa, a descrição do sub-agente (usada só para achar o número do card e descartada), comando, caminho de arquivo ou credencial.

**Onde e por quanto tempo:** em `uso/`, na pasta de dados, só nesta máquina, por 12 meses; o que for mais antigo é apagado na leitura seguinte. O histórico continua mesmo depois que o Claude Code apaga os transcripts antigos.

**Histórico danificado:** se o histórico ficar ilegível, o arquivo danificado e os identificadores dele ficam guardados em `uso/` (só o conjunto mais recente, por 30 dias; os dados nele podem ter até 13 meses) antes de recomeçar; apagar o remove junto.

**Como apagar:** pelo botão **Apagar histórico** do painel de custo (que pede confirmação) ou, com o servidor parado, apagando a pasta `uso/`. Apagar retira o consentimento: nada volta sozinho.

## O que fica só na memória do servidor

- Os últimos 5 prompts de cada sessão, cortados em 8000 caracteres, e os prompts dos sub-agentes, cortados em 16000.
- Os eventos recentes (ferramentas, sessões, agentes), no máximo 500 por projeto, e até 60 agentes por sessão.
- A conversa do agente (a narração entre as ferramentas e a resposta final de cada turno), cortada em 2000 caracteres, no máximo 150 mensagens por projeto, à parte dos eventos. O plugin a lê da transcrição local da sessão, sem chamar o modelo, e o texto só vai ao servidor local; nunca vai a log nem a disco.
- As permissões e as instruções pendentes, e as perguntas já respondidas (as pendentes também vão para `pending-questions.json`).
- O elenco: nome, descrição, modelo, esforço e ferramentas dos perfis de agentes (`.md`) do projeto, do seu usuário, do plugin do escritório e dos plugins instalados e habilitados. Para achar esses últimos, o plugin roda `claude plugin list --json` (só leitura) ao começar a sessão e lê só a pasta `agents/` de cada um. O corpo do prompt dos perfis não é enviado.
- A cota de 5 horas e a semanal da sua conta: só o percentual usado, o horário de renovação e a hora da leitura, só na memória do servidor local, e somem quando ele encerra. Nada de plano, valor em dinheiro, e-mail ou identificador de conta.

Isso se perde quando o servidor para, inclusive quando ele sai sozinho por ociosidade (por padrão, depois de 60 minutos sem sessões ao vivo nem navegadores abertos; a variável `ESCRITORIO_IDLE_EXIT_MIN` muda esse prazo).

## Lançadores no plugin

O comando `/escritorio` grava um atalho HTML em `offices/` dentro da pasta do plugin instalado. O atalho ao vivo (`live-<projeto>.html`) leva o token no endereço, depois do `#`. Cerca de 60 segundos depois de abrir o navegador, o plugin reescreve esse mesmo arquivo sem o token, e a cada sessão nova ele limpa os atalhos antigos que sobraram. O atalho do modo Demo (`<projeto>.html`) nunca leva token.

## No navegador

- `sessionStorage` da aba: guarda o token enquanto a aba está aberta, com a chave `esc-token`. Fechar a aba apaga. A página também remove o `#token=` do endereço assim que o lê.
- `localStorage`: guarda só preferências da tela. Não tem token nem conteúdo de sessão.
  - `escritorio-agentes.layout.v1`: layout dos móveis (uma chave por projeto).
  - `escritorio-agentes.guia.v1`: marca que você já viu o guia de primeiro uso.
  - `escritorio.idioma`: idioma escolhido (PT ou EN).
  - `escritorio.feedFiltro`: filtro da atividade ao vivo (Conversa, Comandos ou Tudo).
  - `escritorio.lancadorEscolha`: último modelo e effort escolhidos em "Nova sessão".
  - `escritorio.versaoDispensada`: número da versão cujo aviso de versão nova você dispensou.
  - `escritorio.aviso.ligado`, `escritorio.aviso.texto` e `escritorio.aviso.som`: se o aviso fora da aba está ligado, se mostra o texto da pergunta e se toca o som.
  - `escritorio.aviso.enviadas`: identificadores das pendências já vistas ou avisadas e a hora (até 200, por 24 horas), para não avisar duas vezes. Sem texto.
- Notificação do sistema, só se você ligar no botão da aba Decisões: a página entrega ao navegador, que a repassa ao sistema operacional (e ele pode guardá-la na central de notificações), o nome do escritório, o tipo da pendência e quem espera (os nomes que a tela mostra; o nome de uma sessão pode vir do assunto da conversa). Com "mostrar o texto da pergunta", desligada por padrão, vai também o começo da pergunta, sem endereços. Nunca vão o comando de uma permissão nem o token.

## O que sai da máquina

O servidor só aceita conexões de `127.0.0.1`. Ele faz duas chamadas de saída, ambas por HTTPS:

1. **`api.github.com` (GraphQL), para o Kanban.** O servidor usa a credencial do `gh` (`gh auth token`) ou a variável `ESCRITORIO_GH_TOKEN`, e a envia só no cabeçalho `Authorization` para o GitHub. A sincronização periódica só roda enquanto há um escritório aberto (a cada 30 segundos) ou uma sessão ao vivo (a cada 2 minutos); sem nenhum dos dois, ela pausa. Ela precisa de uma credencial e de um repositório com `origin` no GitHub (ou de um Project que você escolheu). A descoberta lê o remote `origin` com `git` na sua máquina e pergunta ao GitHub quais Projects o repositório tem. Depois de vinculado, o servidor lê o Project (campos, cards, comentários e a descrição das issues) e grava no GitHub o que você faz no quadro: mover card, trocar papel e agente, criar e editar issues e reordenar. Se você permitiu a coleta de uso, abrir o painel de custo também lê, na linha do tempo das issues e PRs mostrados ali, quando cada card trocou de coluna. O servidor envia ao GitHub: dono, repositório, número do Project, ids de cards e campos, título e descrição de issues que você cria ou edita, e o valor dos campos alterados. Sem credencial, ou com `ESCRITORIO_GH_OFF=1`, nada disso acontece e o quadro fica local.
2. **`raw.githubusercontent.com`, na checagem de versão.** O servidor baixa o `plugin.json` do repositório de distribuição para comparar versões. O escritório ao vivo dispara a checagem ao abrir a página, quando você clica em verificar, e de novo a cada 6 horas com a aba aberta e à vista (ou ao voltar a ela, se a última tiver 6 horas ou mais); também se o servidor cair e voltar com um aviso na tela. O resultado tem cache de 1 hora, e a requisição não leva dado seu. Isso revela o seu endereço IP ao GitHub. Para montar o aviso, o servidor também lê, na própria máquina, `installed_plugins.json` (a versão instalada) e `known_marketplaces.json` (só se o marketplace está fixado numa tag ou branch), do Claude Code; nada disso sai do computador. Para desligar, defina `ESCRITORIO_FONTE_VERSAO=nenhuma`. Na instalação a partir de um clone (canal dev), a versão vem de uma pasta local, sem rede.

Não há CDN: o Three.js vai embutido na página. Não há telemetria nem analytics, e nada é enviado a servidores do projeto. Os prompts e as respostas das sessões passam apenas pelo Claude Code que você já usa.

## Como apagar tudo

1. Pare o servidor (ou espere ele sair por ociosidade).
2. Apague a pasta `~/.escritorio-agentes/`. Isso remove o token, os papéis, as pastas lembradas, os vínculos, os quadros em cache e os backups. Um token novo é gerado na próxima execução.
3. Se quiser, apague os atalhos `offices/` da pasta do plugin e o `localStorage` do navegador (as preferências listadas em "No navegador") para `127.0.0.1:37821`.
4. Para desinstalar o plugin: `claude plugin uninstall escritorio-agentes@escritorio-agentes`.
