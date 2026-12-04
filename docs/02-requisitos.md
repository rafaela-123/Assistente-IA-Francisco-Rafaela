# Requisitos do assistente — Olura

**Dupla:** Francisco e Rafaela · **Disciplina:** Planejamento de Assistentes em IA (CETAM Maués)

## Problema e público-alvo

Profissionais com rotina corrida acumulam compromissos de trabalho e demandas pessoais em diferentes canais e enfrentam, todos os dias, sobrecarga cognitiva ao tentar lembrar prazos, organizar tarefas e decidir o que fazer primeiro. A **Olura** atua para transformar essa rotina em **briefings diários objetivos** e decisões simples.

### Duas perspectivas do problema

- **Usuário:** reduzir esforço mental, evitar esquecimentos e ganhar clareza imediata sobre o dia em poucos segundos.
- **Rotina profissional / produtividade:** aumentar a constância na entrega das prioridades mais importantes, manter previsibilidade e respeitar boas práticas de privacidade (LGPD).

### Resumo do público-alvo

- **Quem usa:** profissionais com rotina corrida (trabalho e compromissos diários).
- **Contexto de uso:** início do dia, intervalos entre atividades e fechamento do expediente, no celular ou computador.
- **Canal:** chat web responsivo (compatível com Botpress, Flowise ou Dify — a definir na Semana 2).
- **Familiaridade tecnológica:** média a alta, porém com pouco tempo disponível para gerenciar ferramentas complexas.
- **Linguagem esperada:** clara, direta, acolhedora e concisa.

## Requisitos funcionais

- **RF01 — Briefing diário sob demanda:** Ao solicitar o briefing (ex.: *"meu briefing"* ou *"resumo de hoje"*), apresentar um resumo estruturado contendo os compromissos do dia, prazos críticos e no máximo **3 prioridades principais**.
- **RF02 — Captura rápida em linguagem natural:** Permitir registrar novas tarefas ou compromissos em uma única mensagem (ex.: *"reunião com fornecedor amanhã às 14h, urgente"*), identificando título, data/horário (quando informados) e prioridade, com confirmação objetiva do cadastro.
- **RF03 — Priorização anti-sobrecarga:** Quando houver mais de 3 tarefas para o mesmo dia, separar automaticamente em **Top 3 prioridades do dia** e **fila secundária**, justificando brevemente o critério (prazo ou urgência) em até 2 linhas.
- **RF04 — Consulta de agenda e pendências:** Permitir consultar compromissos e tarefas por período (`hoje`, `amanhã` ou `semana`) e por status (`pendentes` ou `concluídas`).
- **RF05 — Atualização e conclusão de itens:** Permitir marcar tarefas como concluídas, remarcar data/horário ou excluir itens em até **2 interações**.
- **RF06 — Replanejamento rápido de fim de dia (check-out):** Quando solicitado ao final do dia, listar as tarefas pendentes e permitir decidir em uma interação o que será movido para o dia seguinte ou descartado.
- **RF07 — Modo foco ("o que fazer agora?"):** Diante de indecisão ou sobrecarga relatada pelo usuário, indicar **1 única próxima ação recomendada** com base nas prioridades cadastradas.
- **RF08 — Tratamento de ambiguidade e fallback:** Quando não compreender a mensagem ou faltar informação essencial (ex.: horário de uma reunião), fazer no máximo **1 pergunta objetiva de esclarecimento** ou exibir um menu curto com as ações disponíveis.

### Mapa inicial de perguntas reais para intents

| Pergunta do usuário | Intent sugerida |
| :--- | :--- |
| *"Me dá meu briefing de hoje"* / *"O que eu tenho pra hoje?"* | `gerar_briefing` |
| *"Anota reunião com cliente amanhã às 10h"* | `adicionar_tarefa` |
| *"O que está pendente para esta semana?"* | `consultar_agenda` |
| *"Já terminei o relatório, pode marcar como feito"* | `concluir_tarefa` |
| *"Quero revisar o que sobrou hoje e passar para amanhã"* | `replanejar_dia` |
| *"Tô travado, o que eu faço agora?"* | `pedir_proxima_acao` |
| Mensagens fora do escopo ou incompletas | `ajuda_fallback` |

## Requisitos não funcionais

- **RNF01 — Desempenho:** Responder às solicitações de briefing, registro ou consulta em até **5 segundos** em condições normais de uso.
- **RNF02 — Usabilidade e adaptação por carga cognitiva:** Adaptar automaticamente as respostas ao volume e à complexidade da solicitação: em cenários de **carga cognitiva baixa (entropia baixa)**, manter o *briefing* padrão em até **120 palavras** e concluir fluxos comuns em até **3 mensagens**; em cenários de **carga cognitiva alta (entropia alta)** — múltiplas demandas, análises ou procedimentos — não aplicar o limite de 120 palavras, ampliando o detalhamento necessário organizado em tópicos e etapas, sem informações irrelevantes.
- **RNF03 — Responsividade:** Operar de forma legível e funcional em navegadores de celular e computador via chat web responsivo.
- **RNF04 — Clareza de linguagem:** Usar português claro, objetivo e livre de jargões técnicos.
- **RNF05 — Portabilidade de plataforma:** Manter requisitos, prompts e fluxos documentados de forma desacoplada para viabilizar implementação em **Botpress**, **Flowise** ou **Dify** (incluindo execução local).
- **RNF06 — Confiabilidade (controle de alucinação):** Exibir apenas tarefas e compromissos efetivamente informados pelo usuário; se não houver itens cadastrados, informar explicitamente que a lista está vazia.

## Regras de negócio

- **RN01 — Privacidade e LGPD (Lei nº 13.709/2018):** Não solicitar nem armazenar dados pessoais sensíveis (CPF, senhas, dados bancários, informações médicas ou dados sigilosos de clientes/empresas).
- **RN02 — Limite de foco diário e estrutura visual:** Priorizar frases curtas (uma ideia por vez), organizar as informações em tópicos escaneáveis (usando títulos e subtítulos quando contribuírem para a organização), destacar até **3 prioridades principais** por vez e preservar a clareza visual independentemente do tamanho da resposta.
- **RN03 — Supervisão humana:** A Olura recomenda prioridades e reagendamentos, mas não executa exclusões definitivas nem mudanças críticas sem confirmação do usuário.
- **RN04 — Limite de atuação:** A Olura é uma ferramenta de organização pessoal e não fornece aconselhamento médico, psicológico, jurídico ou financeiro.

## Prioridades (MoSCoW)

| Categoria | Significado | Itens da Olura |
| :--- | :--- | :--- |
| **Must** | Indispensável | RF01 (Briefing diário com Top 3), RF02 (Captura rápida), RF04 (Consulta de agenda/pendências), RF05 (Concluir/remarcar), RF08 (Fallback), RNF02 (Adaptação por entropia: ≤ 120 palavras em baixa carga, detalhamento estruturado em alta carga e ≤ 3 mensagens), RNF06 (Não inventar dados), RN01 (LGPD), RN02 (Estrutura visual e Top 3) |
| **Should** | Importante | RF03 (Separação automática Top 3 vs. fila secundária), RF06 (Check-out / replanejamento de fim de dia), RF07 (Modo foco: próxima ação), RNF01 (Resposta ≤ 5s) |
| **Could** | Desejável | Categorização rápida por contexto (`trabalho` / `pessoal`); opção de resumo em texto pronto para copiar; pergunta rápida de satisfação (nota 1 a 5) ao final do briefing |
| **Won't (por agora)** | Fica para depois | Integração automática com Google Calendar, Outlook, Slack, Trello ou Jira; disparo proativo agendado por WhatsApp Business API ou SMS; comandos por voz/áudio; gestão colaborativa de equipes; leitura ou envio automático de e-mails |

## Escopo: dentro e fora

### Dentro do escopo
- Briefing diário estruturado sob demanda com até 3 prioridades principais.
- Captura, consulta, priorização (Top 3), conclusão e replanejamento de tarefas e compromissos via linguagem natural.
- Sugestão de uma única próxima ação recomendada em momentos de sobrecarga.
- Chat web responsivo em ambiente local ou plano gratuito (Botpress, Flowise ou Dify).
- Tratamento de ambiguidade, *fallback* claro e conformidade básica com a LGPD.

### Fora do escopo
- Integração direta com agendas e ferramentas corporativas externas (Google Calendar, Outlook, Slack, Trello, Jira).
- Envio automático e agendado de notificações via WhatsApp Business API ou SMS.
- Leitura ou envio automático de e-mails e análise de documentos confidenciais.
- Interação por voz/áudio e gestão compartilhada de tarefas em equipe.
- Acompanhamento clínico ou psicológico para estresse ou *burnout*.

## Limitações

| Tipo | Limitação | Como tratar |
| :--- | :--- | :--- |
| **Tecnologia** | Limites de uso em planos gratuitos ou dependência de ambiente local (Node.js/Docker) | Escolher na Semana 2 a plataforma mais estável (Botpress, Flowise ou Dify) e manter prompts enxutos |
| **Dados** | Sem sincronização automática com calendários externos; depende das entradas do usuário | Facilitar o registro em 1 mensagem (RF02) e estimular o check-out rápido diário (RF06) |
| **Privacidade** | Risco de exposição de informações confidenciais em modelos de IA (LGPD) | Não coletar dados sensíveis (RN01) e orientar o usuário a registrar apenas títulos genéricos |
| **Tempo** | Prazo de 2 semanas para planejamento, protótipo e testes | Seguir rigorosamente a priorização MoSCoW, implementando primeiro os itens *Must* |
| **Conhecimento** | Possibilidade de erros de interpretação ou alucinações por LLMs | Restringir respostas aos dados cadastrados (RNF06), implementar *fallback* claro (RF08) e exigir confirmação humana em alterações (RN03) |

## Critérios de sucesso

| Critério | Meta (SMART) | Como medir |
| :--- | :--- | :--- |
| **Resolução** | Pelo menos **85%** dos cenários do roteiro de testes (briefing, captura, consulta, conclusão e replanejamento) concluídos corretamente sem inventar dados | Percentual de aprovação nos testes conversacionais (aula 11/12) |
| **Rapidez** | Tempo médio de resposta igual ou inferior a **5 segundos** por interação | Medição do tempo de resposta durante os testes do protótipo |
| **Redução de carga cognitiva** | **100%** dos testes respeitando até 3 prioridades destacadas, limite de 120 palavras em baixa carga (entropia baixa), organização em tópicos/etapas sem limite fixo de palavras em alta carga (entropia alta) e fluxos comuns em até 3 mensagens | Revisão das transcrições dos testes |
| **Satisfação** | Nota média **≥ 4,0 (de 1 a 5)** atribuída por usuários testadores quanto à clareza do briefing e facilidade de uso | Questionário rápido pós-teste (Google Forms) |
