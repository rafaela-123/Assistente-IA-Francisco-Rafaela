# Tecnologia do assistente — Olura

**Dupla:** Francisco e Rafaela · **Disciplina:** Planejamento de Assistentes em IA (CETAM Maués) · **Aula 06 (09/12/2026)**

## Abordagem escolhida

**Abordagem Híbrida (Regras determinísticas + Dual-API de LLMs + Auditoria estruturada)**, alinhada à arquitetura definida em [Fluxos de Conversação](04-fluxos.md).

- **Camada de regras fixas:** controla saudação inicial, menu rápido, bloqueio preventivo de dados sensíveis (LGPD — RN01), confirmação explícita antes de exclusões (RN03), limite máximo de **3 prioridades principais** (RN02), *fallback* em 3 níveis e *handoff* humano.
- **Camada de IA generativa com roteamento por complexidade (entropia):**
  - **Entropia baixa (camada rápida):** classificação de *intents*, extração estruturada de entidades (`titulo`, `data`, `horario`, `prioridade`), consultas simples e atualização/conclusão de tarefas.
  - **Entropia alta (camada analítica):** geração do *briefing* diário, separação em **Top 3 prioridades + fila secundária** (RF03), *check-out* de fim de dia (RF06) e recomendação de única próxima ação no Modo foco (RF07).
- **Camada de auditoria e observabilidade:** toda decisão da IA gera saída estruturada explicável (`intent`, `modelo`, `acao_executada`, `justificativa_decisao` e `resposta_usuario`), permitindo rastrear o que foi executado e por quê sem poluir a resposta ao usuário final.

## Plataforma e modelo

- **Plataforma orquestradora:** Planejada inicialmente com **Flowise local** e consolidada no **motor híbrido próprio em Node.js 22** (`app/olura-engine.mjs` + `app/server.mjs`, zero dependências externas), garantindo controle determinístico total sobre guardas LGPD/OWASP, Plano B cruzado, trilha de auditoria JSON e container endurecido de produção simulada (`Dockerfile` + `docker-compose.yml`).
- **Arquitetura Dual-API de modelos (validada em 15/12/2026):**
  - **Groq (Camada rápida — baixa latência):** `openai/gpt-oss-20b` (NLU/extração rápida e Plano B de baixa entropia) e `openai/gpt-oss-120b` (síntese reserva de alta entropia) via `GROQ_API_KEY` *(substituindo `llama-3.1-8b-instant`, descontinuado na conta)*.
  - **Google Gemini API via Google AI Studio (Camada analítica — síntese):** `gemini-3.5-flash-lite` via `GEMINI_API_KEY` *(substituindo `gemini-2.5-flash`/`pro` indisponíveis para contas novas)* para geração de *briefings* e priorização Top 3.
  - **Plano B cruzado:** em caso de erro `429` ou *timeout* (> 4,8s) no Gemini, a requisição é redirecionada para a Groq; se a Groq retornar `429` ou `5xx` no NLU, redireciona automaticamente para o Gemini ou para o menu determinístico de regras.

## Comparação das opções

Comparação conforme os quatro critérios da Aula 06 (**Utilidade, Custo, Riscos e Privacidade**):

| Critério | Opção A: Flowise (local) + Groq + Google Gemini *(Escolhida)* | Opção B: Botpress (nuvem, plano gratuito) + LLM único |
| :--- | :--- | :--- |
| **Utilidade** | Orquestra visualmente dois modelos especializados (velocidade na Groq + raciocínio no Gemini), entrega *Execution Trace* nativo para auditoria e chat web responsivo. | Rápido para prototipar fluxo simples, mas exige código customizado para rotear duas APIs externas diferentes. |
| **Custo** | Execução local gratuita (Node.js) + *Free Tier* da Groq e Google AI Studio (com possibilidade de créditos do plano Google AI Pro no AI Studio). | Plano gratuito com teto rígido de mensagens/créditos mensais e limites de tabelas/agentes. |
| **Riscos** | Depende de internet para as APIs e da máquina local ligada durante a demonstração; mitigado com Plano B cruzado e menu fixo offline. | Risco de atingir limite de cota da plataforma durante os testes da Semana 2 ou perder flexibilidade na auditoria. |
| **Privacidade (LGPD)** | Chaves isoladas em `.env` local / credenciais criptografadas; histórico de execução fica local na máquina; testes conduzidos apenas com dados fictícios. | Dados das conversas e logs trafegam e ficam armazenados nos servidores da plataforma em nuvem. |

## Justificativa

A combinação **Híbrida + Flowise + Groq + Google Gemini + Auditoria em 3 camadas** resolve diretamente os requisitos críticos da Olura:

1. **Baixa carga cognitiva com resposta rápida (RNF01 e RNF02):** a **Groq** processa capturas rápidas e comandos simples em cerca de 1 segundo, mantendo o fluxo leve no celular e no computador.
2. **Qualidade na priorização diária (RF01, RF03, RF06 e RF07):** o **Google Gemini** atua nas decisões que exigem cruzar prazos, urgência e entropia alta sem ultrapassar o teto de 120 palavras no *briefing* padrão.
3. **Controle e transparência (RNF06, RN01, RN03 e Auditoria):** regras determinísticas impedem a IA de inventar tarefas ou apagar itens sem confirmação, enquanto o **Execution Trace** do Flowise e o JSON explicável (`justificativa_decisao`) permitem auditar exatamente o que a IA pensou e executou — com opção de exibir um resumo compacto no chat via **Modo Auditoria**.

## Canais previstos

- **Canal principal (protótipo e demonstração):** **Chat web responsivo do Flowise** (acessível no navegador de celular e computador, atendendo ao RNF03).
- **Canal de observabilidade/testes:** Painel de **Logs / Execution Trace do Flowise** + comando opcional **`modo auditoria on`** no próprio chat para inspeção ao vivo em sala.
- **Fora do escopo atual (Won't):** WhatsApp Business API pago, SMS ou integrações com agendas corporativas externas.

## Riscos e como reduzir

| Risco | Impacto | Como reduzir na Olura |
| :--- | :--- | :--- |
| **Alucinação (inventar tarefas/prazos)** | Quebra a confiança e viola RNF06 | Injetar apenas tarefas reais cadastradas; se a lista estiver vazia, responder por regra fixa sem chamar o LLM; registrar `acao_executada` na auditoria. |
| **Vazamento de chave de API** | Uso indevido da conta e cobranças | Guardar `GROQ_API_KEY` e `GEMINI_API_KEY` apenas em `.env` (bloqueado no `.gitignore`) ou nas *Credentials* do Flowise; **nunca** commitar chaves no GitHub. |
| **Privacidade e LGPD** | Exposição de dados pessoais nos *Free Tiers* | Bloquear coleta de CPF, senhas e dados bancários (RN01); usar **exclusivamente dados fictícios** nos testes e na demonstração; omitir dados sensíveis dos logs de auditoria. |
| **Limite de cota (`429`) ou instabilidade de API** | Assistente para de responder na apresentação | Configurar **Plano B cruzado** (Groq ↔ Gemini) e *fallback* determinístico de emergência no Flowise. |
| **Excesso de texto na auditoria** | Aumenta a carga cognitiva do usuário | Manter a auditoria separada (Flowise Trace + log estruturado) e exibir apenas `resposta_usuario` no chat padrão, reservando o rodapé técnico para o **Modo Auditoria**. |
