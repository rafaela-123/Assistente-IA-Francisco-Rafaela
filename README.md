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
- [ ] **Apresentação final (15/12):** Executar `TC01`–`TC15` no Flowise local (Groq + Gemini) e demonstração prática do assistente funcional
