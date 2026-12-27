[English](CHANGELOG.md) | [Português (Brasil)](CHANGELOG.pt-BR.md)

# Changelog

Todas as mudanças relevantes do Escritório de Agentes ficam neste arquivo.
O formato segue o [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e o projeto adota o [Versionamento Semântico](https://semver.org/lang/pt-BR/).
A versão vem de `plugin/.claude-plugin/plugin.json`; o lançamento usa `node tools/release.mjs`.
Cada versão é registrada nos dois idiomas: este arquivo e o `CHANGELOG.md`, em inglês.

## [Não lançado]

## [1.3.1] - 2026-12-27

Pequenas melhorias e correções: uma lista para abrir o computador de qualquer agente, a mesa inteira clicável, o botão Aparência no cabeçalho do painel e cabelos mais bonitos.

### Adicionado
- **Botão Computadores (V1-165, #483):** um botão novo na barra do topo (atalho **C**) lista todos os agentes com papel, estado e o que fazem agora, com quem espera por você primeiro. Escolher um abre a tela dele, que agora tem **Anterior** e **Próximo** (também pelas setas ← →), inclusive quando aberta pelo monitor 3D.
- **A estação inteira é clicável (V1-164, #482):** clicar na mesa, no monitor ou na cadeira abre o que o monitor abre. Com o mouse por cima, o tampo e o chão sob a cadeira ganham moldura âmbar com preenchimento leve, e aparece uma etiqueta acima do monitor (**Ver a tela de &lt;agente&gt;** ou, na mesa do Gerente de Projeto, **Ver o painel da equipe**). Toque e modo edição não destacam.

### Alterado
- **O botão Aparência foi para o cabeçalho do painel do agente (V1-168, #486):** agora é um ícone de camiseta à direita do lápis de renomear, no lugar do botão entre as ações do rodapé do painel. Ele abre o mesmo editor.
- **Mesa vazia deixou de abrir tela (V1-164, #482):** o monitor dela abria a tela **Mesa livre**; agora não faz nada. A mesa do Gerente de Projeto continua abrindo o painel da equipe.
- **A Demo agora mostra o quadro da cota com valores fictícios (V1-162, #480):** as duas janelas mudam durante a simulação e passam pelas faixas normal, atenção e crítico, em vez de aparecer **Indisponível**. O quadro leva a marca **Simulação** e o detalhe diz que os valores não são a sua cota. Nada é consultado pela rede, e o modo ao vivo não muda.

### Corrigido
- **Foco no card do Kanban (V1-157, #470):** o contorno de foco do card não é mais cortado pela coluna. No detalhe do card, o foco fica sempre num controle habilitado, inclusive no quadro somente leitura e durante a gravação, e o **K** não fecha mais o quadro por baixo dele. Ao fechar, o que recebe o foco é rolado para a tela, e o **Mover para…** aberto pelo **⋯** devolve o foco ao **⋯**.
- **Aviso de alterações descartadas e editor sem card (V1-158, #471):** o aviso de que alterações feitas offline foram descartadas agora fica na tela até você fechar pelo **×**. Quando o card em edição sai do quadro, um botão **Copiar** copia o título e a descrição. Com a área de transferência recusada, o **Copiar meu texto** passa a copiar também o título, e não diz mais que copiou quando nada foi copiado.
- **O cabelo espetado não parece mais chifre (V1-178, #497):** as pontas viraram mechas curvas que nascem do volume, num sentido comum de penteado, sem cone solto na testa, sobre os olhos ou atravessando o fone; os estilos bagunçado, franja, de lado, coque e curto receberam o mesmo ajuste.

## [1.3.0] - 2026-12-26

Agora dá para mudar a aparência dos agentes, criar os próprios papéis e perfis e acompanhar o trabalho mais de perto: painel do Gerente de Projeto, tela do computador de cada agente, quadro da cota do Claude, busca de card no Kanban e guia de primeiro uso, além de muitas correções.

### Adicionado
- **O plugin ganhou ícone próprio (V1-159, #472):** o `plugin.json` agora declara `icon` (um personagem atrás de um notebook), usado na listagem do diretório de plugins; o Claude Code anterior à 2.1.281 o relata como campo desconhecido.
- **O Elenco avisa quando há mais de 100 perfis (V1-138, #412):** acima da lista aparece "Mostrando 100 de N perfis."; antes o excedente sumia sem aviso. O limite é só da tela: o Claude continua podendo usá-los.
- **Oitava mesa de líder:** o 8º líder ao vivo ganha mesa e cadeira junto às mesas de Tech Lead, em vez de sentar num pod de QA.
- **Quadro da cota do Claude na sala de vidro (V1-125, #376; V1-160, #473):** a placa da sala ganhou um gráfico da cota, um anel para a janela de 5 h e outro para a semanal. A cor acompanha o uso, e um símbolo aparece em atenção e em crítico, no quadro e no detalhe. A atenção começa em 60% e o crítico em 85%. Aparece **Indisponível** antes da primeira leitura e **Desatualizado** depois do prazo. O clique abre o detalhe, com o percentual, a renovação completa e há quanto tempo foi a leitura.
- **Criar perfil respondendo perguntas (V1-117, #361):** **Criar com perguntas**, ao lado de **Novo perfil** no Elenco, faz sete perguntas fixas (missão, papel, inclusive um novo, alterar arquivos ou só ler, modelo, ferramentas, tom e limites, quando acionar), com **Voltar** e **Pular**, e abre o formulário do perfil já preenchido; dá para voltar às perguntas sem perder nada. Não usa IA e nada é gravado antes de **Criar arquivo**, nem o papel novo. Se um agente pedir algo no meio, o aviso fica por cima e, depois de abri-lo, **Continuar as perguntas** no Elenco retoma de onde parou.
- **Criar perfil de agente pelo Elenco (V1-116, #360):** **Novo perfil** abre um formulário (nome, descrição, modelo, ferramentas, limite de turnos, papel e instruções) e grava o `.md` em `.claude/agents/` do projeto ou em `~/.claude/agents/`. Antes você vê o caminho completo e o arquivo inteiro; arquivo existente nunca é sobrescrito, segredo (chave, token, chave privada) bloqueia a criação e dado pessoal só avisa. Quem grava é o servidor local, e o perfil aparece no Elenco na hora.
- **Guarda-roupa no Elenco (V1-113, #356):** defina a **aparência padrão** de cada perfil de agente e de cada papel (todo campo pode ficar como **Varia por agente**), veja as guardadas com miniatura, **Editar** ou **Restaurar padrão**, **Sortear tudo** nos agentes sem aparência escolhida (só nesta tela) e **Restaurar todos os padrões** (escolhas de sessão, papéis fixados e papéis personalizados continuam).
- **Mover card do Kanban pelo teclado (V1-100, #344):** com o card focado, **M** (ou o botão **⇄**) abre o menu **Mover para…** e **Alt+←/→** o leva à coluna vizinha, com o mesmo efeito do arrastar (inclusive a escrita no GitHub); o leitor de tela ouve para onde o card foi e se ele voltou.
- **Painel do Gerente de Projeto (V1-108, #351):** o clique no monitor da mesa do Gerente de Projeto abre um painel com a equipe (contagem por estado e por papel), o que espera por você (o mais antigo primeiro, com há quanto tempo), os cards em In Progress e Review com LT e Dev, e o contexto de cada sessão principal. Cada linha de pendência, card e sessão leva até o item. Atualiza ao vivo sem perder o foco e funciona também sem Gerente de Projeto; **Ver conversa do Gerente** abre a tela do computador dele. Os outros monitores seguem como antes.
- **Editor de aparência do agente (V1-112, #355):** o botão **Aparência**, no painel do agente, abre um diálogo com a prévia grande do personagem e controles de pele, cabelo, estilo do cabelo, olhos, manga (também boné e fone), calça, sapato e acessório, além de **Sortear** e **Restaurar padrão**. A escolha vale só para esta sessão ou sempre que o perfil do agente aparecer, e o personagem do escritório só muda depois de **Salvar**. Com um servidor antigo o botão fica desabilitado e explica o motivo. As escolhas ficam salvas na sua máquina, em `appearance.json`; sem nenhuma, os personagens continuam como antes.
- **Papéis personalizados (V1-114, #358):** crie os seus papéis de agente (nome nos dois idiomas, sigla, cor e zona da mesa, até 12) na nova seção **Papéis** do Elenco e fixe-os em perfis de agentes. Se um papel for apagado, os agentes seguem funcionando e os pins e a aparência dele são removidos. Os papéis ficam em `custom-roles.json`, na sua máquina. Um papel com zona própria ganha a ilha dele (V1-115).
- **Ilha nova para um papel (V1-115, #359; V1-145, #430):** um papel personalizado com zona própria ganha uma ilha na cena, numa segunda fileira ao sul das quatro de sempre, com a placa, a cor e o rótulo do papel. Cabem 4; além disso sai um aviso e os agentes sentam no backend. Se o papel for apagado, a ilha some quando o último ocupante sair. A ilha nunca nasce em cima de móvel: com todas as vagas tomadas por ilhas ou móveis, o papel segue usando a ilha Backend e um aviso diz isso uma vez; assim que você libera uma vaga (move o móvel, restaura o layout ou apaga uma ilha), a ilha aparece, sem recarregar.
- **Criar e apagar ilha pelo modo edição (V1-124, #375):** **Nova ilha** lista os papéis personalizados que ainda não têm ilha e dá uma ilha ao escolhido; sem papel disponível, oferece criar um, e sem espaço (outras ilhas ou móveis no caminho) avisa e não grava nada. Com uma ilha extra selecionada, **Apagar ilha** a remove se não houver ninguém sentado; o papel continua e usa a ilha Backend. As quatro ilhas de fábrica não podem ser apagadas.
- **Busca de card no quadro Kanban (V1-104, #347):** o campo **Buscar card**, no topo do painel, filtra enquanto você digita por título, número (`#339`), rótulo, responsável, papel e agente, sem ligar para acentos ou maiúsculas. Cada coluna mostra "n de m" e, se nada casa, há o botão **Limpar**; Esc também limpa a busca antes de fechar o painel. Em tela estreita, "Movimento automático" passa a caber na largura.
- **Clique no computador do agente para ler a conversa (V1-107, #350):** clicar num monitor agora abre uma tela em moldura de monitor, com os pedidos, as respostas, o raciocínio recolhido e as ferramentas (resultado e duração) daquele agente, atualizada ao vivo. É um resumo feito só com o que o escritório já recebe, não o app real; nada é gravado. Clicar no personagem continua abrindo o painel lateral, e a mesa vazia mostra "Mesa livre".
- **O Elenco lista agentes de plugins instalados (V1-102, #345):** além dos perfis do projeto, do usuário e do escritório, mostra os agentes dos plugins habilitados (como `<plugin>:<agente>`, origem **Plugin instalado**), achados com `claude plugin list --json`; a lista se completa alguns segundos depois do início da sessão. Agentes de coleções conhecidas ganham papel pela tabela, com o selo **tabela**; o papel que você fixou continua valendo. O corpo do prompt nunca é enviado.
- **Avisos do Claude Code em cartões legíveis (V1-123, #374):** um aviso automático como `<task-notification>` aparecia como texto cru, com o selo "você". Agora aparece em "Prompts recebidos" e na "Atividade ao vivo" como um cartão curto (resumo, situação, nota, relatório recolhido), com o selo **aviso do sistema** e sem ids nem caminhos de arquivo. O alternador **Resumo / Original** mostra o texto exatamente como chegou, e **Copiar** copia sempre o original. O que você digitou segue como antes.
- **Botão "Novo card" no quadro Kanban (V1-103, #346):** criar card já existia no "＋" de cada coluna; agora há um botão com texto no topo do painel, no quadro local (abre o editor, na coluna To Do) e no do GitHub (abre o formulário de issue, que só cria após **Confirmar**). Com texto não salvo num formulário, ele mostra o aviso em vez de sobrescrever; em quadro somente leitura, avisa antes de abrir o formulário. Em tela estreita, o painel do Kanban não passa mais da largura, e o cabeçalho quebra em linhas.
- **O escritório mantém o nome que você dá aos agentes (V1-106, #349):** use **Renomear** no painel do agente, no líder (o mesmo nome do `/escritorio nome`) ou no sub-agente; Enter salva, Esc cancela e **Voltar ao padrão** devolve o nome automático. O nome do sub-agente vale enquanto ele roda, mesmo recarregando a página ou reiniciando o servidor, e pode ficar para o perfil, para as próximas instâncias já nascerem com ele.
- **O prompt do agente aparece em Markdown (V1-105, #348):** títulos, listas, negrito, código e tabelas no painel do agente, do Líder e dos sub-agentes, com o alternador **Markdown / Texto bruto** em cada prompt. A escolha é lembrada e vale para todos; **Copiar** sempre copia o texto original. Links só http/https, imagens nunca carregam e HTML continua texto. Um prompt hostil (milhares de marcadores sem par) deixa de travar por segundos o leitor de Markdown, também usado no detalhe do card.
- **Primeiro uso guiado e estados vazios (V1-87, #168):** um guia de 5 passos, não modal (personagens, painel do agente, sala de vidro e decisões, Kanban, Demo × Ao vivo), abre na primeira vez, pode ser pulado e reabre pelo novo botão **?** da barra. Ele se recolhe enquanto houver diálogo, modo edição, tela estreita com o painel do agente aberto ou uma pergunta ou permissão real esperando. O escritório ao vivo sem sessões, o feed de atividade vazio e o Kanban local sem GitHub agora dizem o que fazer.
- **Agentes de coleções instaladas são reconhecidos (V1-101, #17):** sub-agentes de `wshobson/agents` e `VoltAgent/awesome-claude-code-subagents` (retrato de 22/12/2026) passam a ganhar papel e mesa pela tabela, em vez de estimativa. Nada dessas coleções é redistribuído, e você continua podendo fixar o papel. Fora da tabela, um nome como `acme-backend-architect` agora vai para o domínio (backend), não para arquiteto.
- **O Gerente de Projeto propõe sessões pelo escritório (V1-90, #327):** a ferramenta `ProporSessao` (só no Windows) mostra um cartão com nome, pasta, modelo, effort e o prompt inteiro; a sessão só abre com o seu clique no escritório, e depois pode ser levada ao app.
- **Fila de sessões para macOS/Linux e contingência (V1-91, #328):** a nova ferramenta `EnfileirarSessao` guarda um pedido de sessão que aparece no painel do Gerente de Projeto (prompt inteiro, com **Descartar**) e só é aberto, com `start_session`, quando uma mensagem digitada por você no app do Claude abre um turno novo. Nada roda sozinho.

### Alterado
- **O repositório público mudou de nome (V1-154, #462):** agora é `victorciurlini/3d-office-for-ai-agents`. O plugin e o marketplace continuam se chamando `escritorio-agentes`, então não é preciso reinstalar nada; instalações novas e a checagem de versão usam o endereço novo. O GitHub redireciona o nome antigo.
- **O Gerente de Projeto pode dar até 2 cards a um LT (V1-132, #393):** o manual do Gerente agora permite até 2 cards por LT, quando os dois são pequenos e da mesma área, com um sub-agente por card. O teto de 2 LTs em paralelo continua.
- **Os crachás param de se amontoar com o escritório cheio (V1-99, #343):** com mais de 24 agentes e a câmera longe (visão geral), o ocioso em fila ou descanso mostra só a bolinha colorida e os demais, bolinha e nome. O crachá continua completo com pergunta ou permissão pendente, esperando resposta, com contexto crítico, "parado", "abrindo…" e no agente selecionado; aproximar a câmera traz todos os nomes. Até 24 agentes nada muda.
- **Os agentes de desenvolvimento e de QA não esperam mais teste demorado (V1-126, #383):** depois de uma pausa maior que a validade do cache, a conversa inteira do sub-agente é cobrada de novo. O `office-dev-back` e o `office-dev-front` agora rodam só checagens rápidas, informam quais suítes longas faltam e encerram, para quem os chamou rodá-las; o `office-qa` começa pelo resultado de testes que recebe e confere se é o do commit.
- **Os agentes de QA e de desenvolvimento têm mais passos (V1-96, #340):** o `office-qa` passa de 30 para 50 e o `office-dev-back` e o `office-dev-front`, de 40 para 60, porque nas execuções medidas 6 de 16 avaliações do QA e 6 de 10 execuções desses devs foram cortadas no limite. Os três perfis também passam a ser orientados a não gastar passos esperando. Os outros três agentes não mudam.
- **O Gerente de Projeto propõe sessões primeiro pelo escritório (V1-92, #329):** quando o app do Claude recusa o `start_session`, o manual do Gerente agora manda usar a `ProporSessao` (Windows), depois a fila de sessões (`EnfileirarSessao`) e só então mandar você ao app. O `start_session` continua aprovado só no app, e o Gerente não clica nem aprova nada por você.

### Corrigido
- **A pergunta no escritório não some mais sozinha:** um aviso automático do app do Claude (evento de sessão lateral, mensagem de outra sessão, aviso de tarefa) era tomado como sua resposta e fechava a pergunta antes de você responder. Agora ela fica aberta até você responder, e o aviso não aparece mais como fala sua.
- **Móvel salvo onde entrou a oitava mesa não volta mais ao lugar padrão (V1-161, #476):** quem não cabe onde você o deixou vai para o lugar livre mais próximo, os demais não se mexem, e um aviso diz isso uma vez.
- **O detalhe do card não perde o seu lugar (V1-153, #460):** fechar um detalhe aberto pelo botão **⋯** agora devolve o foco a ele, e não ao card, e sair da edição (Cancelar, Esc, clique fora, descartar ou salvar) mantém o foco dentro do diálogo.
- **Tocar fora de um diálogo não aciona mais o que está por baixo (V1-152, #459):** em tela de toque, um toque no fundo escurecido fechava o diálogo e o mesmo toque podia acionar o botão que estava por baixo. Com toque ou caneta, o diálogo agora fecha quando o toque termina, e o toque fica no fundo; deslizar ou arrastar a partir dele não fecha. Com mouse nada muda.
- **Trocar o quadro com uma alteração sendo enviada (V1-149, #451):** depois de **usar local**, desvincular ou trocar de Project, a resposta atrasada podia regravar o quadro com os cards antigos do GitHub, encher de novo a fila offline ou confirmar a alteração. Agora ela é descartada, e um aviso diz se a alteração pode já estar no GitHub. O texto que você está editando num card continua na tela se o card sair do quadro. A fila offline nunca é enviada a outro Project; quando é descartada por isso, um aviso diz quantas alterações e de qual Project.
- **Nome longo fica dentro do card do Kanban, e clicar fora de um diálogo não perde o seu lugar (V1-150, #452):** papel, status ou perfil de agente muito compridos agora terminam em reticências, com o texto completo ao passar o mouse, em vez de serem cortados na borda do card. Fechar um diálogo clicando fora dele (proposta de sessão, Decisões, Kanban, editor e detalhe do card, card novo, nova sessão, Elenco, atualização do plugin e encerramento forçado) devolve o foco para onde você estava, como Esc e × já faziam.
- **O painel do agente guarda o que você digitou (V1-148, #450):** a instrução ainda não enviada sumia quando o painel fechava (por exemplo, depois de decidir uma permissão pelo aviso) e você o abria de novo. Cada agente agora tem o seu rascunho enquanto a página do escritório estiver aberta, até a instrução ser entregue ou o agente sair. Uma instrução entregue com a conexão caída deixa de ficar "na fila" depois de reconectar.
- **Os selos do card do GitHub não empurram mais o "⋯" para fora (V1-144, #428):** com dois selos juntos (por exemplo "reaberta" e "órfão") o botão "⋯" ficava cortado na borda. A linha do cabeçalho agora quebra, o selo não quebra por dentro, o "⋯" continua no canto direito e o botão **⇄** (Mover para…) tem lugar próprio ao lado dele, sem cobrir selo.
- **A sala de vidro e o pedido de permissão abrem por cima do Kanban e dos formulários (V1-146, #442):** o clique no aviso abria a conversa ou o painel do agente atrás do quadro, e a digitação ia para um campo escondido. Agora o que abre por último fica por cima, prende o Tab e o Esc só para si e, ao fechar, devolve o foco ao campo em que você estava, com o texto não salvo intacto.
- **Com duas permissões abertas do mesmo agente, a clicada agora é a mostrada e a decidida (V1-142, #426):** clicar na primeira mostrava a segunda. Uma permissão nova entra na fila em vez de trocar o cartão aberto, Permitir/Negar enviam o id da permissão mostrada e o painel avisa quando há outras abertas. Cada uma mantém o seu prazo e o seu estado de envio. Um pedido que o escritório já não decide (só no app) não segura o cartão quando há outro que ele decide.
- **Clicar na segunda pergunta de um agente abre ela mesma (V1-135, #409):** com duas perguntas abertas do mesmo agente, a aba Decisões (e o painel do Gerente de Projeto) abria sempre a primeira. Agora a clicada passa à frente, a resposta vai para ela e o que você já tinha digitado na outra é guardado. Enquanto uma resposta está sendo enviada, um aviso pede para concluir a atual antes.
- **Foco no painel do agente e na confirmação de atualização (V1-139, #413):** reabrir o painel do agente enquanto ele ainda está fechando não leva mais o foco ao botão que encerra a sessão (vai para o botão de fechar e, quando o painel fecha, volta para onde estava), e o Esc fecha a confirmação de atualização mesmo com o foco fora dela.
- **Janela estreita e tablet (U2, #164):** com o painel do agente aberto numa largura de celular, as barras de simulação e de edição não colapsam nem saem mais da tela, e os avisos ficam visíveis em vez de sumir pela esquerda. Até 900 px a pilha de avisos não passa da barra do topo: o que não couber rola dentro dela, com os erros e os avisos com ação à vista; em tela baixa com o painel ao lado, a barra de simulação fica em duas colunas. Os avisos não cobrem mais a barra de baixo nem a conversa da sala de vidro. Até 640 px as barras usam a largura toda e o painel do agente termina acima delas.
- **O foco do teclado não escapa mais dos diálogos (U1, #163):** Tab e Shift+Tab circulam só dentro do diálogo de cima (Kanban, criar/editar card, novo card, detalhe do card, Nova sessão, Elenco, forçar encerramento, confirmar atualização, tela do computador do agente e os que já prendiam o foco), inclusive dentro do aviso de alterações não salvas; ao fechar o detalhe ou o editor, o foco volta ao card (ou à busca, se ele saiu do quadro), e a sincronização do quadro não tira mais o foco do card.
- **Aviso de "LT parado" mais confiável (V1-131, #392):** o LT que espera uma tarefa própria em segundo plano é reconfirmado a cada 10 minutos, e o teto de 3 horas passa a contar da última confirmação; o aviso ao Gerente de Projeto agora manda conferir o que o LT espera (fila de testes, QA, merge de outro card, sua resposta) antes de dispensar, porque mostra um card só.
- **Sub-agentes genéricos de um PO agora sentam na Pesquisa (V1-118, #362):** um sub-agente `general-purpose` sem nada no tipo ou na descrição que indique o papel ia para a ilha de backend mesmo quando era o PO que o acionava. Agora vai para a Pesquisa, ainda marcado como papel estimado. Sub-agentes de um Tech Lead ou do Gerente de Projeto não mudam.
- **Fechar o editor de card local ou o formulário de card novo não descarta mais o texto não salvo (V1-95, #339):** com alterações não salvas, o ×, **Cancelar**, o clique fora, Esc e o fechamento do quadro Kanban (também com K) agora mostram **Descartar alterações / Continuar editando**, um aviso por vez. Salvar ou fechar um formulário sem alteração continua como antes.
- A fila da bancada de Pesquisa não empilha mais pesquisadores: as vagas em pé agora vêm de blocos livres em volta da bancada, a pelo menos 0,7 m umas das outras (V1-98, #342).
- **Sub-agente que estoura o limite de passos esperando o próprio comando em segundo plano não sai mais do escritório (V1-94, #334):** um QA ou Dev que batia no limite de passos com a série de testes ainda rodando podia sumir da mesa, e o Tech Lead ia para o sofá. Agora ele fica na mesa com ⏳ até entregar.
- **O detalhe aberto do card agora acompanha o GitHub (K13, #142):** descrição, checklist, comentários e histórico de um card do GitHub só mudavam ao fechar e reabrir. O detalhe aberto agora relê o card a cada sincronização e repinta só o que mudou. A edição em andamento é preservada: campo intocado recebe a versão nova e, se o mesmo campo mudou dos dois lados, aparece o aviso de conflito que já existia.
- **Agentes em espera não se sobrepõem mais (V1-66, #280):** com muitos agentes, quem ficava em pé no descanso ou nas filas (de mesa de Tech Lead ou fora da sala de vidro) podia ocupar o mesmo lugar ou parar dentro de um móvel. Agora cada um tem a sua vaga, também depois de mover um móvel ou restaurar o layout.
- **Linhas entre líder e sub-agentes (#165):** não atravessam mais as paredes, e o tapete da ilha não estica quando ela cresce.
- **Fechar o quadro Kanban não perde mais a edição não salva do card (K12, #143):** com título ou descrição não salvos num card do GitHub, o × do quadro, Esc, o clique fora, a tecla K e a troca de card agora mostram **Descartar alterações / Continuar editando** em vez de descartar o texto.
- Kanban: um `git` que estoura o prazo ao ler o repositório não deixa mais o quadro local nem descarta o vínculo com o GitHub; a leitura é repetida com recuo limitado. (#369)
- Kanban: "usar local", desvincular ou escolher um Project enquanto o servidor ainda consultava o GitHub não é mais desfeito pela resposta que chega depois. (V1-136, #410)
- Kanban: "usar local" ou desvincular enquanto o quadro era lido do GitHub não deixa mais o quadro local preso em offline ou com erro de autenticação, e a resposta atrasada não grava mais cards do GitHub nele. (V1-143, #427)

## [1.2.0] - 2026-12-21

As sessões ganham nome no escritório, e uma resposta mandada pelo escritório não se perde mais sem aviso.

### Adicionado
- **Nome da sessão no personagem (V1-86, #317):** `/escritorio nome <nome>` (ou `/office name <name>`) dá nome à sessão no escritório, e o personagem, o painel e os avisos passam a mostrá-lo no lugar de "Líder xxxx". Sem nome, o comando mostra o atual, e `--limpar` volta ao padrão. Uma sessão aberta com nome em **Nova sessão** já nasce com ele, e o nome sobrevive ao reinício do servidor (fica em `session-titles.json`).

### Corrigido
- **Resposta pelo escritório perdida sem aviso (V1-88, #319):** às vezes uma resposta ou instrução mandada pelo escritório não chegava à sessão, e o personagem ficava no sofá sem nenhum aviso. Agora o plugin confirma que a sessão recebeu a mensagem, tenta de novo se ela for recusada e não deixa a busca de mensagens travar. Se a sessão ficar parada 15 s sem começar a trabalhar com ela, o painel da sessão mostra **⚠ Mensagem sem resposta da sessão** com o botão **Reenviar**.

## [1.1.0] - 2026-12-15

O escritório agora também fala inglês: a interface, o plugin, o servidor local e a documentação, com o português mantido. Esta versão também corrige o líder que parecia dormir enquanto os sub-agentes ainda trabalhavam.

### Adicionado
- **Interface em inglês (V1-69 a V1-72, #287 a #290):** a cena 3D, o Demo, os painéis, os avisos e o feed de atividade. A aba segue o idioma do navegador, e o seletor **PT | EN**, no alto à direita, troca.
- **Plugin em inglês (V1-74, #292):** tudo o que o plugin mostra a você sai em inglês, a menos que o seu idioma seja o português. O idioma vem de `ESCRITORIO_LANG`, depois do arquivo `~/.escritorio-agentes/idioma` (`pt` ou `en`) e depois do sistema.
- **Mensagens do servidor em inglês (V1-73, #291):** os erros e avisos do Kanban, do lançador de sessões e da atualização seguem o idioma da interface. A saída do servidor no terminal segue o idioma do plugin.
- **O que o Claude lê, em inglês (V1-75, #293):** com o plugin em inglês, as descrições das ferramentas, o manual do Gerente de Projeto, as respostas devolvidas aos agentes e o contexto do `/card` saem em inglês, e o Claude é orientado a escrever para você no idioma que você usa.
- **`/office` (V1-74, #292):** novo apelido do `/escritorio` (se você já tem um `/office`, o seu prevalece). O `/escritorio` também aceita `pm` e `tl`, e o `/card` também aceita `none` e `unlink`.

### Alterado
- **Em inglês, o produto se chama Office (V1-76, #294):** em português continua Escritório de Agentes. Os nomes do repositório, do plugin e do marketplace, o comando `/escritorio` e a pasta `~/.escritorio-agentes` não mudam, então a atualização é a de sempre.
- **Documentação principal em inglês (V1-68, #286; V1-76, #294):** os documentos principais e as imagens do README passam a ser em inglês. Cada documento tem link para a versão em português.
- **Perfis `office-*` escritos em inglês (V1-75, #293):** os seis perfis ficam em inglês em qualquer configuração e respondem no idioma em que você escreve.

### Corrigido
- **Líder dormindo com sub-agentes ainda trabalhando (V1-77, #299):** um sub-agente que parava para esperar um comando próprio em segundo plano sumia do escritório, e o líder ia descansar no sofá. Agora o sub-agente fica na mesa com ⏳ até o comando acabar, e o líder que espera um comando próprio também.

### Limitações conhecidas
- Fora do modo automático, um sub-agente que já entregou o trabalho mas deixou um processo rodando fica com ⏳ até esse processo acabar, ou por até 120 minutos (#299).

## [1.0.2] - 2026-12-13

Correção visual na mesa das ilhas e página do repositório com imagens.

### Corrigido
- **Computador flutuando sem mesa (V1-65, #279):** quando uma ilha recebia o 3º agente, a mesa sumia e os computadores ficavam no ar. Agora a mesa cresce junto com a equipe, e o computador e a cadeira novos só aparecem depois que ela chega ao lugar.

### Alterado
- **README com imagens (V1-64, #278):** a página do repositório mostra o escritório, os personagens, a sala de vidro, o Kanban, o painel do agente, o diálogo Nova sessão e o aviso de atualização. As imagens ficam só no repositório e não entram no plugin instalado.

## [1.0.1] - 2026-12-11

Correções do teste de instalação do zero no WSL.

### Corrigido
- **`/escritorio` sem navegador (WSL, Linux sem desktop) (V1-60, #269):** no WSL o plugin tenta `wslview`, `cmd.exe`, `powershell.exe` e `xdg-open`. Se nada abre, a resposta mostra um endereço `/abrir/<ticket>` de uso único (válido por 10 minutos, sem o token) e a instrução, em vez de falhar sem saída. `/escritorio link` gera um endereço novo.
- **Seletor do terminal que não fechava (V1-61, #270):** no Claude Code CLI, `PerguntarAoUsuario` e `PedirDecisao` abrem um painel do próprio plugin, que fecha quando o escritório responde ou o prazo vence. Se o terminal não mostra o painel (menos de 144 colunas), fica o seletor nativo de antes. O Claude Desktop não muda.
- **README com a porta configurada (V1-62, #271):** os comandos de encerrar o servidor e de desinstalar usam a porta efetiva (`ESCRITORIO_PORT`, depois `~/.escritorio-agentes/porta`, depois 37821), e não mais a 37821 fixa.

## [1.0.0] - 2026-12-09

Primeira versão pública: o escritório 3D ligado às sessões reais do Claude Code, distribuído como plugin por marketplace.

### Adicionado
- **Fase 2, escritório ao vivo:** servidor local (porta 37821) e plugin que enviam eventos reais das sessões (ferramentas, prompts, sub-agentes, modelo). Perguntas (`AskUserQuestion`) e permissões viram conversa e cartão Permitir/Negar no escritório, com a primeira resposta valendo. Instruções digitadas no painel chegam à sessão, incluindo `/model` e `/compact`. A ferramenta `PerguntarAoUsuario` permite que sub-agentes perguntem pela sala de vidro. Ciclo de vida do servidor (encerra sem sessões, várias sessões por projeto), papel e área do Gerente de Projeto (#5 a #12, #41, #44, #46 a #48, #84, #85, #103, #110).
- **Kanban:** quadro sincronizado com o GitHub Project (leitura, polling com backoff, arrastar grava Status, Papel e Agente, PR mesclado vai para Done). Vínculo card e agente com foco no 3D, modo offline com outbox, movimento sugerido com a sessão, criação e edição de issues, colunas dinâmicas, responsável, Dev, QA e histórico de desenvolvimento em cada card (#15, #20 a #28, #130, #131).
- **Perfis de agentes:** 6 perfis `office-*` em `plugin/agents/` com instalador opcional, papel de pesquisa e bancada própria, tech lead e arquiteto na fileira de LT, resolução de papel, painel e card com perfil e modelo, elenco disponível e papel fixado para perfis desconhecidos (#29 a #38).
- **Lançador de sessão:** botão Nova sessão (interativa), estado "abrindo" com associação pelo `session_id` e encerramento pelo escritório, limpo ou forçado com confirmação. Só no Windows (#124 a #126).
- **Primeiro uso com diagnóstico:** o plugin avisa Node ausente ou antigo (mínimo: Node 18), porta ocupada por outro programa e servidor que não sobe. `/api/health` confirma o nome do app (#150).
- **Versão única e release:** `GET /api/health` devolve a versão lida do `plugin.json`; `tools/release.mjs` valida e monta o conteúdo do repositório de distribuição (#149).
- **Porta configurável (V1-12, #159):** a porta do servidor local segue uma regra única no servidor, no plugin, no lançador e em `tools/sync-pos-merge.mjs`: a variável `ESCRITORIO_PORT`, depois o arquivo `~/.escritorio-agentes/porta` e, por fim, o padrão 37821 (inteiro de 1024 a 65535; valor inválido é ignorado com aviso). O plugin sobe o servidor na porta resolvida e as mensagens de erro citam a porta efetiva e como trocá-la. Quem não configura nada não vê diferença. O spike confirmou que `network.hosts` do `plugin.json` é só declaração: uma porta alternativa não precisa ser declarada.
- **Papel de PO (Product Owner) no escritório (V1-47, #224):** a sessão do PO aparece como **PO**, com selo, cor lima, "PO" no peito, crachá sem ★, mesa na nova área de Produto (3 mesas; do 4º PO em diante, mesa de líder, ainda como PO) e painel próprios, e não conta no teto de líderes. O papel por sessão virou um mecanismo único (`manager` | `po` | `lead`): `POST /api/sessions/:id/role` e `session.start` aceitam `po`, os POs persistem em `session-roles.json` e o `roles.json` segue igual. O plugin identifica o PO pela linha `[escritorio:papel=po]` no primeiro prompt (o manual do GP ensina a incluí-la), por `/escritorio po` ou pelo botão "Marcar como PO" do painel.
- **Quem abre o escritório vira o Gerente de Projeto (V1-16, #173):** `/escritorio` e o botão 🏢 promovem a sessão a GP e entregam o manual do papel. Se já houver um GP, o plugin pergunta antes de trocar. `/escritorio lt` e `/escritorio gp` ligam e desligam a preferência do projeto.
- **Aba Decisões e pop-up de decisão (V1-19, #179):** os pedidos pendentes da sala de vidro ficam listados na aba 🙋 Decisões.
- **Aviso quando o app recusa abrir sessão (V1-25, #194):** o escritório explica a recusa e mostra o cartão "🚪 Nova sessão: aprove no app" com o botão "Abrir no app do Claude".
- **README do usuário final (V1-5, #152):** requisitos, instalação, atualização, uso, solução de problemas, desinstalação completa e limites conhecidos. O conteúdo de desenvolvimento passou para o `CONTRIBUTING.md`.
- **Atualizar o plugin pelo escritório (V1-21, #181):** `GET /api/versao/nova` (checagem semver com cache de 1 h) e `POST /api/versao/atualizar` (ações fixas `marketplace` e `dev`, uma de cada vez, com prazo). A UI mostra "nova: X", o botão Atualizar com confirmação e o botão de verificar agora.
- **Todo pedido de interação vai para a sala de vidro (V1-18, #178):** nova ferramenta `PedirDecisao` (2 a 4 opções com descrição, recomendada, contexto e texto livre) para o Gerente de Projeto e os LTs, e o aviso "esperando o usuário" (`kind: 'waiting'`) quando a caixa de próximo passo do Claude Desktop (`wrap_up`) ou um fim de turno com pergunta deixa a sessão parada. O servidor aceita `decision` e `waiting` em `POST /api/questions`; responder um `waiting` no escritório vira uma instrução para a sessão. Contrato em `docs/CONTRACT-v2.md` §1.5.
- **Versão do plugin visível (V1-20, #180):** `GET /api/versao` (versão em uso, canal e versão registrada pelo Claude Code) e selo `v<versão>` no escritório ao vivo, com aviso quando o registro diverge.
- **Modelo e effort no lançador (V1-57, #256):** o formulário "➕ Nova sessão" ganha os seletores Modelo e Effort, que começam em "Padrão do Claude" e lembram a última escolha.
- **Conversa na Atividade ao vivo (V1-34, #211):** o feed mostra a narração do agente entre as ferramentas e a resposta final do turno, com os comandos seguidos recolhidos. O texto não é gravado em log nem em disco.
- **Raciocínio no feed (V1-35, #212):** o raciocínio do agente aparece como "💭 Raciocínio", sempre recolhido, quando o modelo o entrega com texto.
- **Cache aquecido do LT (V1-37, #214):** enquanto um sub-agente roda, o plugin renova o cache do líder a cada 50 min (até 6 vezes; `0` desliga) e o feed mostra "♻️ Cache renovado".
- **LT parado (V1-38, #215):** o líder vinculado a um card, ocioso e sem sub-agente, ganha o selo "parado" e avisa o Gerente de Projeto uma vez (prazo em `ESCRITORIO_PARADO_SEG`, padrão 120 s).

### Alterado
- **Desempenho:** CPU do escritório 3D de cerca de 22 ms para o alvo de 5 ms por frame, com medidor de fps, teto de 30 fps, modo ocioso e pausa com aba oculta, sombras sob demanda, rótulos CSS2D só quando algo muda, geometria estática mesclada por material e personagens com menos malhas (#56 a #63).
- O Three.js agora vem embutido no HTML do escritório, em vez do CDN, com a licença no `NOTICE` (#154).
- As cópias `plugin/server/` e `plugin/office/` são versionadas e conferidas por teste; o `sync-plugin` também copia `plugin/agents/` (#13, #14, #137).
- **Desempenho com 24 a 30 agentes (V1-11, #158):** cada personagem passa a ser um corpo único com esqueleto (1 draw call e 1 projetor de sombra no lugar de ~12 e 4), as sombras de contato de todos os agentes viram um só `InstancedMesh`, o clique no agente usa uma caixa por osso, caneca, efeitos e halo só ficam na cena quando aparecem, materiais transparentes de dupla face usam passada única e o CSS2D deixa de refazer as matrizes da cena. Com 24 agentes os draw calls caem de 619 para ~280 e o frame cai ~35%. Com mais de 16 agentes a sombra é recalculada a 7,5 Hz (era 15) e as telas dos monitores animam a 4 Hz (era 7); o assento da cadeira de líder virou uma malha só. Para medir, `#demo&perf&agentes=N` (só medição) cria N agentes no Demo.
- **Pacote enxuto (V1-13, #160):** o pacote publicado não leva testes, `tsconfig.json` nem a página POC; `/escritorio-poc` só existe com `ESCRITORIO_DEV=1`.
- **Só `start_session` e `ExitPlanMode` ficam só no app (V1-28, #201):** as demais ferramentas `mcp__ccd_*` (como `update_plan` e `wrap_up`) são decididas com Permitir/Negar no escritório.
- **Espera com ampulheta (V1-23, #188):** quem espera trabalho em curso fica na mesa com ⏳, e LT e GP não vão mais ao sofá.
- **Fim de linha LF (V1-17, #175):** o `.gitattributes` fixa LF no índice e no disco, e o `dev/eol-test.mjs` guarda a regra.
- **Kanban: clique abre o detalhe (V1-52, #238):** clicar no card sempre abre os detalhes, com o link do PR; ir ao LT virou o botão "Ir para o LT" no detalhe.
- **Kanban: In Progress, Review e Done exigem LT e Dev (V1-40, #217):** quando o Project tem esses campos, o arraste e o movimento automático recusam a mudança sem `LT responsável` e `Dev` (exceções: rótulos `epico` e `sem-dev` e issue `not planned`).

### Corrigido
- Sessão aberta pelo app caía no projeto da pasta spare, e o escritório ao vivo escondia sessões além de 3 líderes (#79, #80).
- Opções rápidas da conversa liberavam o agente sem confirmação, e pedidos de permissão eram desviados ao navegador mesmo quando o modo de permissão aprovaria (#2, #10).
- O quadro do GitHub perdia o vínculo depois que o servidor reiniciava (#71).
- Redimensionar para uma proporção mais estreita não reenquadrava a visão geral (#1).
- O cartão de permissão ganhou prazo real (`expiresAt`), e a permissão pendente não some mais quando chega uma pergunta no mesmo agente (#84, #85).
- **Kanban: o card que saiu de Review não volta sozinho (K7):** um card movido de Review para outra coluna (por exemplo, devolvido a In Progress depois de uma reprovação) fica retido: o gatilho de PR aberto não o leva de volta a Review nem sugere isso, mesmo depois do congelamento de 10 min e do reinício do servidor. Ele é solto quando é visto de novo em Review ou Done.
- Pergunta do `wrap_up` respondida no chat continuava aberta no escritório; agora fecha (V1-29, #202).
- O OK de permissão dado no escritório fazia o `start_session` falhar; agora o aviso "Aprove no app do Claude" aparece sem Permitir/Negar (V1-24, #189).
- Sub-agentes sumiam do escritório depois de reiniciar o servidor, e o líder esperando a equipe aparecia no sofá (V1-22, #182).
- O pacote publicado citava o repositório privado; agora só cita o marketplace público (V1-26, #198).
- As ferramentas do plugin não carregavam em algumas sessões ("listing their tools failed"): o registro de ferramentas agora vem antes dos comandos e cada registro tem o seu próprio tratamento de falha.
- Os personagens andavam travados desde a otimização de desempenho: o esqueleto agora é atualizado em todo quadro (V1-54, #253).
- O pedido de permissão sumia do escritório na hora em que era feito; agora o cartão fica até a decisão real (V1-55, #254).
- O sub-agente parado pelo usuário (Stop) seguia no escritório como trabalhando; agora sai em poucos segundos (V1-58, #258).
- O sub-agente que espera uma tarefa em segundo plano sumia do escritório e o LT era marcado parado (V1-53, #247).
- "Compactar com foco" falhava nas sessões do app; agora usa o caminho do app e o botão virou ícone, desabilitado com explicação quando o host não compacta (V1-30, #206).

### Segurança
- **Revisão de segurança e privacidade (V1-6, #153):** o lançador `live-*.html`/`poc-*.html` do plugin passa a ser reescrito sem token 60 s depois de abrir o navegador, e a ativação limpa os que sobraram. Fora do Windows, a pasta de dados fica com `0700` e o token e os arquivos do Kanban com `0600`, inclusive quando já existiam. Novos `SECURITY.md` (relato pelo private vulnerability reporting) e `PRIVACIDADE.md`, ambos no pacote de distribuição, e o README recomenda o escopo mínimo do token do Kanban.

[Não lançado]: https://github.com/victorciurlini/3d-office-for-ai-agents/compare/v1.3.1...HEAD
[1.3.1]: https://github.com/victorciurlini/3d-office-for-ai-agents/compare/v1.3.0...v1.3.1
[1.3.0]: https://github.com/victorciurlini/3d-office-for-ai-agents/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/victorciurlini/3d-office-for-ai-agents/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/victorciurlini/3d-office-for-ai-agents/compare/v1.0.2...v1.1.0
[1.0.2]: https://github.com/victorciurlini/3d-office-for-ai-agents/compare/v1.0.1...v1.0.2
[1.0.1]: https://github.com/victorciurlini/3d-office-for-ai-agents/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/victorciurlini/3d-office-for-ai-agents/releases/tag/v1.0.0
