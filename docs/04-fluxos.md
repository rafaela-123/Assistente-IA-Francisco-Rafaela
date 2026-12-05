# Fluxos do assistente

**Assistente:** Olura · **Dupla:** Francisco e Rafaela · **Disciplina:** Planejamento de Assistentes em IA (CETAM Maués)

**Arquitetura de fluxo adotada:** **Fluxo Híbrido** — combina a flexibilidade de um modelo de linguagem (LLM) para compreender tarefas em linguagem natural (RF02) e adaptar o tamanho da resposta à carga cognitiva/entropia (RNF02) com **regras determinísticas de controle** para garantir veracidade dos dados (RNF06), confirmação humana em ações críticas (RN03), proteção à LGPD (RN01), *fallback* em níveis e *handoff* humano.

### Camadas do assistente na Olura

- **Cérebro:** Regras de negócio + NLU/LLM + memória estruturada de tarefas e compromissos da sessão/usuário.
- **Fluxo:** Diálogos padronizados, losangos de decisão, fluxos alternativos, *fallback* em 3 níveis e *handoff*.
- **Canal:** Chat web responsivo (celular e computador), compatível com Botpress, Flowise ou Dify.

---

## Intents principais

| Intent | O que o usuário quer | Entidades extraídas | Exemplos de frases do usuário | Requisito associado |
| :--- | :--- | :--- | :--- | :--- |
| `gerar_briefing` | Receber o resumo estruturado do dia com compromissos e até 3 prioridades | `periodo` (*hoje*, *manhã*), `entropia` (*baixa*, *alta*) | *"Me dá meu briefing de hoje"* / *"O que eu tenho pra hoje?"* | RF01, RF03, RNF02, RN02 |
| `adicionar_tarefa` | Registrar rapidamente uma tarefa ou compromisso em linguagem natural | `titulo`, `data`, `horario`, `prioridade` (*urgente*, *alta*, *normal*) | *"Anota reunião com fornecedor amanhã às 14h, urgente"* | RF02 |
| `consultar_agenda` | Consultar itens filtrados por período ou status | `periodo` (*hoje*, *amanhã*, *semana*), `status` (*pendentes*, *concluídas*) | *"O que está pendente para esta semana?"* | RF04 |
| `atualizar_tarefa` | Concluir, remarcar ou excluir uma tarefa ou compromisso existente | `titulo`, `acao` (*concluir*, *remarcar*, *excluir*), `nova_data`, `novo_horario` | *"Já terminei o relatório, marca como feito"* / *"Cancela a reunião das 14h"* | RF05, RN03 |
| `replanejar_dia` | Fazer o *check-out* do expediente movendo ou descartando pendências | `acao_lote` (*mover_amanha*, *descartar*), `itens_selecionados` | *"Quero revisar o que sobrou hoje e passar para amanhã"* | RF06, RN03 |
| `pedir_proxima_acao` | Receber 1 única recomendação de foco imediato sob sobrecarga | `estado_usuario` (*travado*, *sobrecarregado*), `tempo_disponivel` | *"Tô travado com tanta coisa, por onde eu começo agora?"* | RF07, RN02 |
| `solicitar_humano` | Falar diretamente com suporte humano ou relatar situação sensível | `motivo_handoff` (*suporte*, *falha*, *assunto_sensivel*) | *"Quero falar com uma pessoa"* / *"Preciso de ajuda humana"* | RN04 |
| `ajuda_fallback` | Mensagens sem *intent* reconhecida, incompletas ou fora do escopo | `tentativa_falha` (`1`, `2`, `3`) | Texto vago, assunto externo ou comando incompreensível | RF08, RN01, RN04 |

---

## Fluxo principal

O **caminho feliz** representa a jornada central de valor da Olura: o usuário inicia o dia solicitando seu *briefing*, recebe um resumo escaneável adaptado à carga cognitiva com até **Top 3 prioridades** e registra ou conclui uma demanda sem atritos.

### Passo a passo (6 etapas)

1. **(Início) Abertura do chat:** O usuário abre o chat web e envia uma saudação ou pedido inicial.
2. **(Mensagem) Boas-vindas com transparência:** A Olura cumprimenta, informa que é uma assistente de IA e oferece os caminhos principais (*ver briefing* ou *anotar compromisso*).
3. **(Gatilho / Decisão 1 — Intent reconhecida? → Sim):** O usuário pede *"Bom dia! Me dá meu briefing de hoje"*. A Olura identifica a *intent* `gerar_briefing`.
4. **(Decisão 2 — Há itens cadastrados e qual o nível de carga cognitiva?):**
   - Verifica na base que existem compromissos para `hoje` (RNF06).
   - Avalia o volume/complexidade: aplica **entropia baixa** (até 120 palavras) para rotina simples ou **entropia alta** (tópicos e etapas sem teto de 120 palavras) para múltiplas demandas complexas, sempre limitando o destaque ao **Top 3 prioridades** e movendo o excedente para a fila secundária (RF03 / RN02).
5. **(Mensagem + Orientação) Entrega do briefing e próximo passo:** A Olura exibe os compromissos com horário + Top 3 prioridades e pergunta se o usuário deseja começar pela prioridade 1 ou ajustar algum item.
6. **(Decisão 3 — Precisa de mais algo? → Não / Fim):** O usuário responde *"Tudo certo, vou começar pela 1, obrigado!"* e a Olura envia a mensagem padronizada de despedida, encerrando o fluxo.

### Diálogo do fluxo principal

> **Olura:** Olá! Eu sou a Olura, sua assistente de IA para organizar o dia sem sobrecarga. Quer ver seu briefing de hoje ou anotar um novo compromisso?
> **Usuário:** Bom dia! O que eu tenho pra hoje?
> **Olura:** Bom dia! Aqui está o seu briefing de hoje:
> - **Compromissos:** 10h00 — Reunião com fornecedor · 15h30 — Entrega parcial do projeto
> - **Top 3 prioridades:**
>   1. Revisar proposta do fornecedor *(antes das 10h)*
>   2. Finalizar entrega parcial do projeto *(até 15h30)*
>   3. Responder pendência administrativa *(urgente)*
> *(Mais 2 tarefas sem prazo crítico ficaram na fila secundária.)*
> Quer começar pela **prioridade 1** ou precisa ajustar algum item?
> **Usuário:** Tudo ótimo, vou focar na 1. Valeu!
> **Olura:** Tudo organizado por aqui. Bom foco nas suas prioridades e conte comigo quando precisar revisar o dia!

---

## Fluxos alternativos

### Fluxo alternativo 1 — Captura com informação faltante ou ambiguidade (RF02 + RF08)

Quando o usuário solicita registrar um compromisso, mas omite um dado essencial (ex.: horário de uma reunião) ou há dois itens com nomes parecidos:

1. **Entrada do usuário:** *"Anota reunião de alinhamento amanhã."*
2. **Decisão (Dados essenciais completos? → Não):** Intent `adicionar_tarefa` identificada (`titulo = reunião de alinhamento`, `data = amanhã`), porém entidade `horario` ausente.
3. **Pergunta única de esclarecimento (RF08):** A Olura faz apenas **1 pergunta objetiva** com opções: *"Para qual horário de amanhã devo marcar a reunião de alinhamento (ou prefere salvar como tarefa do dia sem horário fixo)?"*
4. **Resposta do usuário:** *"Às 14h, como urgente."*
5. **Ação e confirmação:** A Olura registra o compromisso completo e confirma: *"Anotado: Reunião de alinhamento amanhã às 14h00 (prioridade urgente). Deseja adicionar mais algum item?"*

### Fluxo alternativo 2 — Exclusão/alteração crítica com supervisão humana e mudança de ideia (RF05 + RN03)

Quando o usuário pede para excluir um compromisso ou descartar pendências, a regra **RN03** impede execução direta sem confirmação, permitindo cancelar ou mudar de ideia em até 2 interações:

1. **Entrada do usuário:** *"Exclui a entrega parcial do projeto de hoje."*
2. **Decisão (Ação crítica/exclusão? → Sim):** Intent `atualizar_tarefa` (`acao = excluir`) exige validação humana (RN03).
3. **Pedido de confirmação com alternativa:** *"Você confirma a exclusão definitiva de **'Entrega parcial do projeto (hoje, 15h30)'**, ou prefere apenas remarcar para outro dia?"*
4. **Mudança de ideia do usuário:** *"Melhor não apagar, passa para amanhã às 11h."*
5. **Reagendamento seguro:** A Olura cancela a exclusão, atualiza data/horário e confirma: *"Perfeito, nada foi apagado! Remarquei **'Entrega parcial do projeto'** para amanhã às 11h00."*

*(Nota: Caso o usuário peça o briefing sem nenhuma tarefa cadastrada, um desvio rápido de validação RNF06 informa explicitamente que a lista de hoje está vazia e convida a registrar a primeira prioridade, sem inventar dados.)*

---

## Tratamento de falhas

### 1. Mapeamento dos tipos de falha

| Tipo de falha | Exemplo na Olura | Tratamento aplicado | Requisito / Regra |
| :--- | :--- | :--- | :--- |
| **Não entendeu** | Mensagem truncada ou sem *intent* reconhecida (*"asdf 123"*, *"negócio lá"*) | Pede reformulação curta na 1ª tentativa e evolui no *fallback* em níveis | RF08 |
| **Ambiguidade** | *"Cancela a reunião"* (quando há duas reuniões no mesmo dia) | Lista as opções encontradas em tópicos curtos para o usuário escolher | RF05, RF08 |
| **Dado inválido** | Data ou horário inexistente (*"Marca reunião dia 31/02 às 25h"*) | Explica o erro de forma gentil e solicita uma nova data/horário válido | RF02, RF08 |
| **Fora do escopo / LGPD** | *"Sincroniza meu Google Calendar"* ou envio de CPF/senha bancária | Informa com clareza o limite de atuação, descarta dados sensíveis (LGPD) e diz o que pode fazer no chat | RN01, RN04 |
| **Sistema fora do ar** | Falha temporária na API do modelo de linguagem ou no armazenamento | Avisa com transparência sobre a instabilidade (sem inventar tarefas) e orienta tentar novamente ou acionar suporte | RNF06 |

### 2. Variações de resposta para "Não entendi"

Para evitar repetição robótica mantendo o mesmo tom calmo e objetivo da persona:

- **Variação 1:** *"Não consegui entender todos os detalhes da sua mensagem. Pode me explicar em uma frase curta o que deseja organizar?"*
- **Variação 2:** *"Fiquei em dúvida sobre o seu pedido. Você quer ver seu briefing, anotar um compromisso ou atualizar uma tarefa?"*
- **Variação 3 (com menu):** *"Ainda não consegui identificar a ação. Escolha uma das opções abaixo para seguirmos sem perder tempo:"*

### 3. Fallback progressivo em 3 níveis

1. **1ª falha (Reformulação simples):** Pede educadamente para o usuário reescrever em uma frase direta (ex.: *"anotar reunião amanhã às 10h"* ou *"meu briefing"*).
2. **2ª falha (Menu estruturado de opções):** Apresenta um menu rápido numerado:
   - `1` — Ver meu briefing de hoje
   - `2` — Anotar nova tarefa ou compromisso
   - `3` — Consultar ou concluir pendências
   - `4` — Falar com atendimento humano
3. **3ª falha consecutiva (Escalonamento):** Transfere automaticamente para o fluxo de **Handoff para humano** enviando o contexto da conversa.

---

## Handoff para humano

Mesmo sendo uma assistente cognitiva pessoal, a Olura mantém o **humano no circuito** para garantir segurança técnica, respeito à LGPD e responsabilidade ética.

### Quando transferir

1. **Falhas repetidas:** Após a **3ª tentativa consecutiva** sem compreensão no *fallback* em níveis ou indisponibilidade persistente do sistema.
2. **Pedido explícito do usuário:** Sempre que o usuário solicitar diretamente (*"Quero falar com alguém"*, *"Chamar suporte"*, *"Atendente"*).
3. **Assunto sensível ou limite ético (RN01 / RN04):**
   - Relatos de sofrimento emocional intenso, crise de ansiedade aguda ou sinais severos de *burnout* (acolhimento imediato sem diagnóstico clínico + orientação para apoio profissional humano especializado, incluindo canal de acolhimento emocional como o CVV — `188` quando aplicável);
   - Solicitações sobre privacidade, incidente com dados ou exclusão integral de registros sob a LGPD.

### Como transferir (pacote de contexto)

Para que o responsável humano não precise perguntar tudo do zero, o bloco de *handoff* encaminha um resumo estruturado (filtrado sem dados sensíveis, conforme RN01):

- **Motivo do escalonamento:** `3ª falha de fallback` | `pedido explícito` | `assunto sensível / suporte LGPD`
- **Última intent identificada:** ex.: `atualizar_tarefa` ou `ajuda_fallback`
- **Resumo do histórico recente:** últimas 3 mensagens trocadas e entidades já extraídas (`data`, `titulo`)

### O que a Olura diz ao usuário

> *"Vou encaminhar você para atendimento humano para resolvermos isso com segurança. Já enviei um resumo da nossa conversa para você não precisar repetir nada — um responsável dará retorno em instantes por este canal."*

*(Em caso de relato de exaustão emocional aguda / RN04:)*

> *"Percebo que o momento está muito pesado e a sua saúde vem antes de qualquer lista de tarefas. Como sou uma IA de organização, não consigo oferecer acompanhamento clínico, mas recomendo fortemente conversar com um profissional de saúde ou pessoa de confiança — se precisar de apoio emocional imediato e gratuito, o CVV atende 24h pelo número 188. Quer que eu pause suas pendências secundárias por hoje ou acione o suporte humano?"*

---

## Diagrama (imagem)

O mapa de diálogo abaixo segue os símbolos da norma **ISO 5807** (*oval* para início e fim, *retângulo* para mensagens/ações, *losango* para decisões e *setas* para o sentido do fluxo), contemplando o **caminho principal**, os **dois fluxos alternativos**, o **fallback em níveis** e o **handoff com contexto para humano**.

![Mapa de diálogo completo da Olura (ISO 5807)](04-fluxos-diagrama.png)
