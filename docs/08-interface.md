# Interface e jornada — Olura

**Dupla:** Francisco e Rafaela · **Disciplina:** Planejamento de Assistentes em IA (CETAM Maués) · **Aula 08 (11/12/2026)**

## Identidade do assistente

A interface da **Olura v2** adota o conceito **Instrumento Editorial de Precisão (Neo-Swiss)**, desenhado para eliminar ruído visual, destacar até **3 prioridades por vez** (RN02) e manter transparência sobre o processamento Dual-API (**Groq + Google Gemini**) e o **Modo Auditoria**.

### Avatar, cores e tipografia (Design Tokens)

- **Nome e transparência:** Cabeçalho fixo com o símbolo geométrico da Olura (`docs/prototipo/assets/olura_icon.svg` no tema claro e `docs/prototipo/assets/olura_icon_dark.svg` no modo escuro), título **Olura**, selo **`AGENTE DE IA`**, status em tempo real (`■ PRONTO · TOP 3 DIÁRIO`) e controles fixos **`Auditoria: ON/OFF`**, **`Tema: Claro / Escuro`** e **`Nova conversa`** *(o handoff humano permanece ativo via conversa natural, como "Quero falar com uma pessoa", e no 3º nível do fallback progressivo)*.
- **Paleta principal (Light Mode editorial):**
  - Fundo principal (`--bg-paper`): `#F7F6F3`
  - Superfície / Cards (`--bg-surface`): `#FFFFFF`
  - Bloco de foco / Contraste máximo (`--obsidian`): `#0A0A0D`
  - Ação principal / Urgência (`--signal` / `--signal-burnt`): `#FF4D00` / `#B83200`
  - Telemetria e destaque IA (`--cobalt` / `--cobalt-light`): `#0038D9` / `#6EA8FF`
  - Texto secundário (`--slate`): `#4A4A52`
  - Semânticas: Sucesso `#006B3F` · Erro `#C41E00`
- **Modo Escuro (Dark Mode — WCAG 2.2 AA):**
  - Fundo da página: `#0A0A0D` · Container principal: `#121217`
  - Superfícies, cards e balão da Olura: `#18181F` (bordas `#3A3A44` / `#2A2A32`)
  - Bloco Top 3: `#15151A` (borda `#2E3440`) · Balão do usuário: `#1E2433`
  - Texto principal: `#F7F6F3` · Texto secundário: `#B8B8C2`
  - Destaque IA / Auditoria: `#6EA8FF` · Índices laranja acessíveis: `#FF7A45`
- **Tipografia:**
  - Títulos (`--font-display`): `Space Grotesk` (`600` / `700`)
  - Corpo e mensagens do chat (`--font-sans`): `IBM Plex Sans` (`15px`, altura de linha `1.5`)
  - Horários, telemetria e auditoria (`--font-mono`): `JetBrains Mono`
- **Brand Sheet visual:** [brand_sheet_olura.html](prototipo/brand_sheet_olura.html) · ![Identidade visual Olura](prototipo/previews/olura_brand_sheet.png)

## Mapa da jornada

Situação mapeada: **Organização da manhã com captura de demandas + geração de briefing Top 3 + tratamento de reagendamento/falha**.

| Etapa | O que o usuário faz | O que sente | Oportunidade de melhoria aplicada |
| :--- | :--- | :--- | :--- |
| **1. Descobre** | Abre o chat web da Olura no celular ou PC antes de iniciar o expediente | Curioso e sobrecarregado com demandas dispersas | Cabeçalho claro com selo `AGENTE DE IA`, frase direta (*"Ruído fora. Três prioridades no foco."*) e 4 cartões de comando rápido (`01`–`04`) |
| **2. Pede ajuda** | Clica em `01 Gerar meu briefing de hoje` ou digita várias tarefas em linguagem natural | Aliviado por não precisar preencher formulários, mas ansioso pelo resultado | Telemetria visível (`GROQ · EXTRAÇÃO` / `GEMINI · SÍNTESE`), evitando silêncio durante o processamento |
| **3. Resolve** | Recebe o bloco monolítico **TOP 3 PRIORIDADES DO DIA** e usa chips rápidos (`Concluir 01`, `Remarcar 09:30`) | Focado e no controle, sem excesso de texto | Separar excesso na *fila secundária*, limitar botões rápidos a 3 opções e exibir trilha `[MODO AUDITORIA]` quando ativada |
| **4. Confirma ou transfere** | Solicita remarcar um compromisso ou enfrenta falha de conexão da API | Receoso de perder dados ou apagar algo por engano | Card explícito de **Confirmação Obrigatória (RN03)** + **Plano B** com botões `Tentar novamente`, `Usar menu rápido` e `Falar com pessoa` |

## Telas e link do protótipo

- **Interface web conectada ao vivo (desktop e mobile):** [prototipo_olura.html](prototipo/prototipo_olura.html) *(servida na raiz `/` pelo servidor de produção com `Auditoria: ON/OFF` e `Tema: Claro / Escuro`)*
- **Brand Sheet:** [brand_sheet_olura.html](prototipo/brand_sheet_olura.html)

### Interface consolidada de produção (`prototipo_olura.html` em `/`)

Na evolução do protótipo estático para o ambiente simulado de produção, a barra auxiliar de protótipo foi removida e a interface ganhou adaptação fluida ao tamanho do monitor (`100%` da largura e `100dvh` de altura útil, empilhando automaticamente em telas `≤ 900px`):

- **Cabeçalho fixo:** mantém o símbolo da Olura, selo `AGENTE DE IA`, status `■ PRONTO · TOP 3 DIÁRIO` e os controles **`Auditoria: ON/OFF`**, **`Tema: Claro / Escuro`** e **`Nova conversa`** (sem botão fixo de "Falar com pessoa" no topo; o *handoff* humano segue disponível por mensagem natural ou na 3ª falha do fallback).
- **Coluna principal — Chat ao Vivo Dual-API:** abertura com cartões rápidos (`01 Gerar meu briefing de hoje`, `02 Registrar nova tarefa`, `03 Consultar pendências`, `04 Modo foco`) e campo de envio (`composerInput`) conectado diretamente ao `POST /api/chat`, exibindo telemetria e blocos `[MODO AUDITORIA]` em tempo real.
- **Painel lateral — Tarefas da Sessão:** coluna direita fixa em tempo real sincronizada com `/api/state` e `/api/chat`, organizada em **Top 3 Prioridades**, **Fila Secundária** e **Concluídas**, com botões rápidos **`✓`** (concluir) e **`✕`** (solicitar exclusão com confirmação `RN03`).

### As 3 telas históricas do estudo visual (Aula 08)

1. **Tela 1 — Boas-vindas (`tela1`):** Apresenta a Olura como agente de IA, explica a proposta de valor em 2 linhas e oferece 4 atalhos numerados (`01 Gerar meu briefing de hoje`, `02 Registrar nova tarefa`, `03 Remarcar compromisso`, `04 Ver fila secundária`) mais campo de texto livre.
   ![Tela 1 — Boas-vindas](prototipo/previews/tela_01_boas_vindas.png)

2. **Tela 2 — Fluxo principal: Briefing Top 3 (`tela2`):** Mostra a mensagem em linguagem natural do usuário, pílulas de telemetria (`GROQ · EXTRAÇÃO 142MS` e `GEMINI · SÍNTESE 510MS`), o bloco **TOP 3 PRIORIDADES DO DIA** com horários e prazos, link para a fila secundária, barra `[MODO AUDITORIA]` e chips rápidos.
   ![Tela 2 — Briefing Top 3 (Desktop)](prototipo/previews/tela_02_briefing_top3.png)
   ![Tela 2 — Briefing Top 3 (Mobile)](prototipo/previews/tela_02_mobile_top3.png)

3. **Tela 3 — Confirmação RN03 e Plano B / Handoff (`tela3`):** Exibe a confirmação humana obrigatória antes de alterar a agenda (`Confirmar reagendamento` / `Manter horário atual`, com `GATE: RN03_USER_CONFIRM`) e o card de recuperação de falha (`CONEXÃO INDISPONÍVEL · PLANO B`) com acesso direto a `Tentar novamente`, `Usar menu rápido` ou `Falar com pessoa`.
   ![Tela 3 — Confirmação RN03 e Plano B](prototipo/previews/tela_03_confirmacao_planob.png)

## Mensagens principais

| Situação | Mensagem na interface da Olura | Regra aplicada |
| :--- | :--- | :--- |
| **Boas-vindas** | *"Ruído fora. Três prioridades no foco. Escreva o que precisa resolver hoje em linguagem natural."* | Transparência (`AGENTE DE IA`) + convite claro |
| **Processando** | Pílulas de estado: `● GROQ · EXTRAÇÃO` / `● GEMINI · SÍNTESE` | Heurística de Nielsen: mostrar o que está acontecendo |
| **Entrega do Briefing** | *"Anotado. Separei suas 3 prioridades executáveis — o restante ficou na fila secundária."* | Baixa carga cognitiva (≤ 120 palavras / Top 3) |
| **Confirmação crítica** | *"Deseja mover 'Reunião de alinhamento com o time' de hoje (09:30) para amanhã, terça-feira (09:30)?"* | Supervisão humana obrigatória (`RN03`) |
| **Plano B / Erro sem frustração** | *"Não consegui conectar à agenda agora. Seu pedido não foi perdido. Tente novamente em instantes, use o menu rápido ou fale direto com uma pessoa."* | Recuperação de erro sem código técnico (Aula 08, p. 14–16) |

## Checklist de acessibilidade (WCAG 2.2 AA)

| Item | Verificação na Olura | Status |
| :--- | :--- | :---: |
| **Contraste (≥ 4,5:1)** | Texto principal `#0A0A0D` sobre `#F7F6F3` / `#FFFFFF`, texto branco sobre `#0A0A0D` no bloco Top 3 e uso de `--signal-burnt` (`#B83200`) em textos laranja sobre fundo claro | **Aprovado** |
| **Não usar só a cor** | Status usam ícones/prefixos textuais (`●`, `✓`, `▲`, `✕`) junto com texto explícito | **Aprovado** |
| **Leitor de tela** | Marcos semânticos (`<header>`, `<main>`), atributos `aria-label` nos cards e `aria-hidden="true"` nos ícones decorativos | **Aprovado** |
| **Teclado e toque** | Botões e cartões de comando nativos (`<button>`) com área clicável ampla e espaçamento adequado para celular | **Aprovado** |
| **Zoom e responsividade** | Layout fluido testado em desktop e viewport mobile (`tela_02_mobile_top3.png`) com `IBM Plex Sans 15px` | **Aprovado** |
| **Tempo e saída** | Sem limites de tempo para o usuário responder; botão `Nova conversa` sempre disponível no topo e *handoff* humano acessível pelo chat ou na 3ª falha do fallback | **Aprovado** |

## Melhorias implementadas na versão de produção

1. **Conexão ao vivo (`composerInput` → `/api/chat`):** o campo de entrada e os cartões rápidos da interface enviam requisições reais para o motor Dual-API (`Groq + Gemini`), com renderização segura e pílulas de auditoria em tempo real.
2. **Painel lateral de tarefas da sessão:** coluna direita em tempo real exibindo **Top 3 Prioridades**, **Fila Secundária** e **Concluídas**, com ações rápidas `✓` e `✕` integradas à confirmação `RN03`.
3. **Indicador `:focus-visible` de alto contraste (WCAG 2.2 AA):** reforço de foco visível por teclado em todos os botões, chips, cartões de comando e campo de mensagem, além de layout fluido adaptável a `100%` da dimensão do monitor.
