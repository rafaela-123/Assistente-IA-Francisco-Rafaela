# Integrações do assistente — Olura

**Dupla:** Francisco e Rafaela · **Disciplina:** Planejamento de Assistentes em IA (CETAM Maués) · **Aula 07 (10/12/2026)**

## Integrações previstas

| # | Integração | Tipo | Papel na Olura |
| :---: | :--- | :--- | :--- |
| **1** | **Groq API** *(camada rápida)* | API REST (`POST`) | Classificar *intent*, extrair entidades (`titulo`, `data`, `horario`, `prioridade`) na captura rápida (RF02), responder consultas simples (RF04/RF05) e atuar como reserva rápida. |
| **2** | **Google Gemini API** *(Google AI Studio — camada analítica)* | API REST (`POST`) | Gerar *briefing* diário com **Top 3 prioridades** + fila secundária (RF01/RF03), conduzir *check-out* de fim de dia (RF06) e sugerir única próxima ação (RF07). |
| **3** | **Armazenamento de Tarefas e Log de Auditoria** | Memória/JSON local *(evolução: Planilha/Webhook)* | Guardar tarefas reais informadas na sessão (RNF06) e registrar a trilha de auditoria (`intent`, `modelo`, `latencia_ms`, `acao_executada`, `justificativa_decisao`, `status`). |

## Primeira integração a implementar

Seguindo a estratégia **Comece pequeno (Aula 07, p. 29)**:

1. **Passo 1 (Base no Flowise + dados simulados):** Subir o **Flowise** localmente (`npx flowise start`), configurar a persona da Olura e manter a lista de tarefas simulada em estado/JSON da sessão.
2. **Passo 2 (Dual-API + Auditoria):** Conectar a **Groq API** para extração rápida de tarefas e o **Google Gemini API** para geração do *briefing*, exigindo retorno em **JSON explicável** para alimentar o log de auditoria e o **Modo Auditoria** (`modo auditoria on`).
3. **Passo 3 (Evolução opcional):** Se houver tempo hábil antes de 14/12, conectar **Google Planilhas** (via webhook/Apps Script) para persistir tarefas e logs fora da sessão.

## Dados enviados e recebidos

### 1. Chamada à Groq API (Captura rápida e extração — RF02)

**Requisição (`POST`):**
- Cabeçalho: `Authorization: Bearer $GROQ_API_KEY`, `Content-Type: application/json`
- Corpo enviado (sem dados sensíveis):
```json
{
  "model": "llama-3.1-8b-instant",
  "messages": [
    { "role": "system", "content": "Extraia intent, titulo, data, horario, prioridade e justificativa_decisao em JSON." },
    { "role": "user", "content": "Anota reunião com fornecedor amanhã às 14h, urgente" }
  ]
}
```

**Resposta estruturada esperada (para o fluxo + auditoria):**
```json
{
  "intent": "adicionar_tarefa",
  "entidades": {
    "titulo": "Reunião com fornecedor",
    "data": "amanhã",
    "horario": "14:00",
    "prioridade": "urgente"
  },
  "acao_executada": "extracao_entidades_rf02",
  "justificativa_decisao": "Identificou verbo de registro ('anota'), prazo relativo ('amanhã às 14h') e marcador explícito de urgência.",
  "resposta_usuario": "Anotado: Reunião com fornecedor (amanhã, 14h · urgente). Quer ver seu briefing ou adicionar mais algo?"
}
```

### 2. Chamada à Google Gemini API (Briefing diário — RF01/RF03)

**Requisição (`POST`):**
- Autenticação via chave `GEMINI_API_KEY` (em variável de ambiente/credencial do Flowise, nunca exposta no código)
- Corpo enviado: **apenas** a lista real de tarefas da sessão + regras da persona (teto de 120 palavras no briefing padrão e máximo de 3 prioridades principais).

**Resposta estruturada esperada + registro de auditoria:**
```json
{
  "intent": "gerar_briefing",
  "modelo": "gemini-2.5-pro",
  "acao_executada": "ordenou_top3_e_fila_secundaria",
  "justificativa_decisao": "Priorizou itens com prazo hoje e marcação urgente; moveu 2 tarefas sem prazo para a fila secundária para reduzir carga cognitiva.",
  "resposta_usuario": "Bom dia! Sou a Olura (IA). Suas 3 prioridades de hoje:\n1. Entregar relatório (10h · urgente)\n2. Alinhar cronograma com equipe (14h)\n3. Revisar proposta (até 17h)\n\nOutras 2 tarefas ficaram na fila secundária. Quer começar pela 1?"
}
```

### 3. Registro de Auditoria por turno (Observabilidade)

Cada interação grava um registro enxuto no **Execution Trace** do Flowise e no log estruturado:

```json
{
  "timestamp": "2026-12-11T20:00:00-04:00",
  "session_id": "sessao-teste-01",
  "intent": "gerar_briefing",
  "provedor": "gemini",
  "modelo": "gemini-2.5-pro",
  "latencia_ms": 1420,
  "status": "ok",
  "acao_executada": "ordenou_top3_e_fila_secundaria",
  "justificativa_decisao": "Priorizou itens com prazo hoje e marcação urgente; moveu 2 tarefas sem prazo para a fila secundária."
}
```

> **Modo Auditoria no chat (`modo auditoria on`):** quando ativado para testes ou apresentação, a Olura acrescenta ao final da mensagem um resumo compacto com `rota`, `intent`, `latencia`, `acao` e `motivo`, mantendo a resposta padrão limpa para o usuário comum.

## Plano B quando falhar

| Falha observada | Causa provável | Ação automática da Olura (Plano B) |
| :--- | :--- | :--- |
| **Gemini demora (> 4s) ou retorna `429`** | Latência ou limite de cota do *Free Tier* | Redireciona a geração do *briefing* para a **Groq** (`llama-3.3-70b-versatile`) e registra `status: "fallback"` na auditoria. |
| **Groq retorna `429` ou `5xx`** | Limite por minuto ou falha temporária | Tenta 1 vez no **Gemini Flash**; se falhar, aciona o menu fixo de regras. |
| **Erro `400`, `401` ou `403`** | Payload malformado ou chave inválida | Não expõe erro técnico ao usuário; exibe mensagem amigável, registra o código na auditoria e orienta revisão da variável `.env`. |
| **Lista de tarefas vazia** | Usuário ainda não cadastrou itens | Regra fixa responde diretamente sem chamar LLM, evitando alucinação (RNF06). |
| **Indisponibilidade total de rede/APIs** | Queda de conexão na demonstração | Entra o fluxo determinístico local com menu básico e opção de *handoff* humano. |

## Segurança e privacidade

- **Proteção de credenciais (Aula 06/07):** `GROQ_API_KEY` e `GEMINI_API_KEY` são armazenadas exclusivamente em `.env` local (ignorado pelo `.gitignore`) ou nas *Credentials* criptografadas do Flowise. **Nenhuma chave deve ser versionada no GitHub.**
- **Princípio do menor privilégio:** chaves configuradas apenas para inferência de texto nos provedores necessários.
- **LGPD (Lei nº 13.709/2018):** não enviar CPF, senhas, dados bancários, médicos ou informações sigilosas de terceiros para as APIs; conduzir todos os testes e a demonstração com **dados fictícios**.
- **Higiene dos logs de auditoria:** o log registra `intent`, `modelo`, `latencia_ms`, `acao_executada` e `justificativa_decisao`, evitando armazenar conteúdo pessoal sensível.

## Status da implementação

- [x] Arquitetura de integrações definida (Motor Node.js 22 + Groq + Google Gemini + Auditoria em 3 camadas)
- [x] Contratos de entrada/saída JSON e Plano B cruzado implementados em `app/olura-engine.mjs`
- [x] Credenciais isoladas em `.env` (bloqueado no `.gitignore`) e modelos ativos validados (`openai/gpt-oss-20b`, `openai/gpt-oss-120b`, `gemini-3.5-flash-lite`)
- [x] Suite de 15 testes funcionais (`scripts/run-tests.mjs` — **15/15 · 100%**) e suite de segurança OWASP (`scripts/test-security.mjs` — **10/10**) executadas
- [x] Ambiente simulado de produção endurecido (`app/server.mjs`, `Dockerfile`, `docker-compose.yml`) e pipelines CI/CD (`.github/workflows/ci.yml` e `cd-prod-sim.yml`) configurados
