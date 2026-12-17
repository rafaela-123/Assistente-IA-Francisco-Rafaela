# Olura — Assistente de IA para Briefings Diários

A **Olura** é um assistente cognitivo pessoal projetado para gerar **briefings diários objetivos** e **reduzir a carga cognitiva** de profissionais com rotina corrida, ajudando a organizar compromissos e priorizar o que realmente importa no dia a dia.

## Informações do projeto

- **Disciplina:** Planejamento de Assistentes em IA (CETAM Maués — Curso Técnico em Inteligência Artificial)
- **Professor:** Maik Elamide
- **Dupla:** Francisco e Rafaela
- **Tipo:** Assistente cognitivo
- **Período:** 01/12/2026 a 15/12/2026
- **Arquitetura escolhida:** Abordagem Híbrida (regras determinísticas + **Flowise** local + Dual-API **Groq** & **Google Gemini** + auditoria em 3 camadas)
- **Canal previsto:** Chat web responsivo (protótipo Neo-Swiss v2 + Flowise local)

## Documentação do projeto

- [Etapa 1 — Definição do Problema](docs/01-problema.md)
- [Etapa 2 — Requisitos, Escopo e Critérios de Sucesso](docs/02-requisitos.md)
- [Etapa 3 — Persona do Assistente](docs/03-persona.md)
- [Etapa 4 — Fluxos de Conversação](docs/04-fluxos.md)
- [Etapa 5 — Tecnologias e Modelos de IA](docs/06-tecnologia.md)
- [Etapa 6 — Integrações, APIs, Plano B e Auditoria](docs/07-integracoes.md)
- [Etapa 7 — Interface, Jornada e Acessibilidade (UI/UX)](docs/08-interface.md) · [Protótipo navegável](docs/prototipo/prototipo_olura.html)
- [Etapa 8 — Testes, Métricas e Qualidade](docs/09-testes.md)
- [Apresentação Final — Desafio 02 (Slides 16:9)](docs/apresentacao/slides_olura.html) *(também servida em `http://127.0.0.1:3030/slides`)*

## Roadmap das entregas (Desafios 01 e 02)

### Desafio 01 — Planejamento e Blueprint (Entrega: 07/12/2026 · Segunda)
- [x] **Etapa 1 (01/12):** Criação do repositório no GitHub e definição inicial do problema (`docs/01-problema.md`)
- [x] **Etapa 2 (02/12):** Refinamento do problema, público-alvo, requisitos, MoSCoW, escopo, limitações e critérios de sucesso (`docs/02-requisitos.md`)
- [x] **Etapa 3 (03/12):** Definição da persona conversacional (tom, linguagem e objetivos) (`docs/03-persona.md`)
- [x] **Etapa 4 (04/12):** Mapeamento de fluxos de conversação, *intents*, tratamento de erros e encaminhamento humano (`docs/04-fluxos.md`)

### Desafio 02 — Protótipo Funcional e Validação (Entrega: 15/12/2026 · Terça)
- [x] **Aula 06 (09/12):** Escolha de abordagem, plataforma e modelos (`docs/06-tecnologia.md`)
- [x] **Aula 07 (10/12):** Especificação de integrações Dual-API, Plano B e auditoria (`docs/07-integracoes.md`)
- [x] **Aula 08 (11/12):** Identidade visual Neo-Swiss v2, jornada, 3 telas navegáveis e acessibilidade WCAG 2.2 (`docs/08-interface.md`)
- [x] **Aula 09 (14/12):** Roteiro com 15 casos de teste, métricas e plano de melhorias (`docs/09-testes.md`)
- [x] **Apresentação final (15/12):** Executar `TC01`–`TC15` nas APIs reais (Groq + Gemini — **15/15 · 100%**, fallback `6,7%`, latência média global `1.206 ms`, 100% ≤ 5s) e demonstração prática do assistente funcional

## Como executar a Olura, testes e ambiente simulado de produção

Requer **Node.js 22+** (zero dependências externas) ou **Docker**:

1. Copie `.env.example` para `.env` e preencha `GROQ_API_KEY` e `GEMINI_API_KEY` (`.env`, `data/` e `logs/` são ignorados pelo `.gitignore`).
2. Rode os **testes de sintaxe, 20 testes unitários mockados e 13 testes de segurança OWASP/SQLite** (100% offline):
   ```bash
   npm run check:all
   ```
   *(Ou separadamente: `npm run test:unit` e `npm run test:security`)*
3. Rode os **15 casos de teste funcionais (`TC01`–`TC15`)** nas APIs reais:
   ```bash
   npm run test:api
   ```
4. Suba o **ambiente simulado de produção local** (persistência SQLite nativa com `node:sqlite` + TTL LGPD de 7 dias, chat ao vivo em `http://127.0.0.1:3030`, painel lateral de tarefas, CSAT 1–5 e modal de **Métricas**):
   - **Via Node.js 22:** `npm run start:prod`
   - **Via Docker endurecido (`non-root`, `read_only`, `cap_drop: ALL`):** `docker compose up --build`

## Deploy em Produção Real (HTTPS Público no Render)

Publique a **Olura** em produção gratuita com HTTPS público em 1 minuto usando o Blueprint oficial ([render.yaml](render.yaml)):

1. **Clique no link direto de 1 clique:** [Deploy to Render — Olura](https://dashboard.render.com/blueprint/new?repo=https://github.com/rafaela-123/Assistente-IA-Francisco-Rafaela)
2. Cole as suas duas chaves nas variáveis secretas solicitadas (`GROQ_API_KEY` e `GEMINI_API_KEY`).
3. Clique em **Apply** — o Render constrói o container endurecido e libera sua URL pública HTTPS (ex.: `https://olura-assistente-ia.onrender.com`) com deploy contínuo a cada push em `main`.

## Arquitetura Cognitiva Avançada (MIAH-inspired)

- **Segundo Cérebro (Ideias Rápidas):** captura de notas/ideias soltas via chat (`anota ideia...`) ou painel lateral (`POST /api/brain`), persistência em `brain_nodes` (SQLite WAL), guarda determinística de PII/LGPD (`RN01`), tags automáticas por contexto e conversão em 1 clique para tarefa acionável (`POST /api/brain/convert`).
- **Grafo Semântico da Rotina (`app/graph-engine.mjs`):** conecta `Foco Diário` (`hub-foco`), `Top 3 Prioridades`, `Fila Secundária` e ideias do Segundo Cérebro (`TOP_PRIORITY`, `SECONDARY_QUEUE`, `RELATED_TO`, `INSPIRES_TASK`), injetado como contexto no prompt de briefing e exibido em SVG puro interativo (`GET /api/graph`) no modal **Segundo Cérebro & Grafo**.
- **Medidor de Carga Cognitiva & Pausa Rápida:** indicador `FOCO ATIVO (RN02): X / 3` em tempo real no painel lateral com alerta visual de sobrecarga e botão `⏸` para adiar tarefas para amanhã (`RN03`).
- **Motor de Skills Modulares (`app/skills-engine.mjs`):** carrega diretrizes de `app/skills/<nome>/SKILL.md` (`anti-burnout`, `reuniao-executiva`, `privacidade-lgpd`), ativa automaticamente por gatilhos semânticos e registra `skills_ativas` nos logs de auditoria e nas pílulas de telemetria.

## Pipelines CI/CD e Segurança

- **CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)):** verificação de sintaxe, bloqueio de `.env` versionado, **20 testes unitários mockados** (`npm run test:unit`), **13 testes de segurança OWASP & SQLite** (`CSP`, `X-Frame-Options`, `CSRF`, `413` body limit, `429` rate-limit, `HttpOnly/SameSite=Strict`, anti path-traversal, LGPD, OWASP LLM, `/api/brain`, `/api/graph` e validação CSAT), varredura de segredos (**Gitleaks**), scan de imagem (**Trivy**) e smoke test de container endurecido.
- **CD ([.github/workflows/cd-prod-sim.yml](.github/workflows/cd-prod-sim.yml)):** restrito à branch `main`, executa portão obrigatório de qualidade/segurança (`npm run check:all`), gera imagem de release por SHA, valida container endurecido e aciona o Deploy Hook no Render (`RENDER_DEPLOY_HOOK_URL`, quando configurado).
