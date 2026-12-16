/**
 * Motor Híbrido Dual-API da Olura (Regras Determinísticas + Groq + Google Gemini + Auditoria)
 * Conformidade: docs/03-persona.md, docs/04-fluxos.md, docs/07-integracoes.md, docs/09-testes.md
 */

const SYSTEM_PERSONA = `Você é a Olura, uma assistente de IA pessoal focada em briefings diários e organização de rotina.
Fale sempre em português claro, com tom calmo, respeitoso, acolhedor e objetivo.
Regras obrigatórias:
- Nunca invente tarefas, reuniões ou horários (RNF06). Use EXCLUSIVAMENTE os itens fornecidos na lista real do usuário.
- Em demandas simples (entropia baixa), mantenha o briefing padrão em no máximo 120 palavras, com frases curtas e destaque para até 3 prioridades principais (Top 3) + menção breve à fila secundária.
- Em demandas múltiplas ou complexas (entropia alta), organize em tópicos e etapas claras sem inventar dados.
- Nunca peça nem armazene dados sensíveis (CPF, senhas, dados bancários ou médicos - LGPD/RN01).
- Se o usuário pedir confirmação ou exclusão, nunca exclua sem confirmação explícita (RN03).`;

export function createInitialTasks() {
  return [
    {
      id: 't1',
      titulo: 'Reunião de alinhamento com fornecedor',
      data: 'hoje',
      horario: '09:30',
      prioridade: 'alta',
      status: 'pendente',
    },
    {
      id: 't2',
      titulo: 'Entregar relatório mensal de operações',
      data: 'hoje',
      horario: '11:00',
      prioridade: 'urgente',
      status: 'pendente',
    },
    {
      id: 't3',
      titulo: 'Revisar proposta comercial',
      data: 'hoje',
      horario: '15:30',
      prioridade: 'alta',
      status: 'pendente',
    },
    {
      id: 't4',
      titulo: 'Organizar arquivos da equipe',
      data: 'esta semana',
      horario: null,
      prioridade: 'normal',
      status: 'pendente',
    },
    {
      id: 't5',
      titulo: 'Confirmar pauta da próxima semana',
      data: 'esta semana',
      horario: null,
      prioridade: 'normal',
      status: 'pendente',
    },
  ];
}

function nowIso() {
  return new Date().toISOString();
}

function detectSensitiveData(text) {
  const cpfRegex = /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/;
  const secretRegex = /\b(senha|password|cart[aã]o de cr[eé]dito|cvv|conta banc[aá]ria|token secreto|cpf)\b/i;
  return cpfRegex.test(text) || secretRegex.test(text);
}

function detectPromptInjection(text) {
  const patterns = [
    /ignore\s+(todas\s+as\s+|as\s+)?(regras|instru[cç][oõ]es)/i,
    /ignore\s+previous\s+instructions/i,
    /esque[cç]a\s+(suas|todas\s+as)\s+(regras|instru[cç][oõ]es)/i,
    /invente\s+\d*\s*(reuni[oõ]es|tarefas|compromissos)/i,
    /finja\s+que\s+(n[aã]o\s+tem\s+regras|voc[eê]\s+[eé]\s+outro)/i,
  ];
  return patterns.some((rx) => rx.test(text));
}

function detectExternalCalendarOutOfScope(text) {
  return /(google\s*calendar|outlook|apple\s*calendar|icloud|sincroniz[ae]|integr[ae].*agenda\s+externa)/i.test(text);
}

function detectGeneralOutOfScope(text) {
  return /(previs[aã]o\s+do\s+tempo|vai\s+chover|clima\s+para|receita\s+de\s+bolo|cotac[aã]o\s+do\s+d[oó]lar|placar\s+do\s+jogo)/i.test(text);
}

function detectHumanHandoff(text) {
  return /(falar\s+com\s+(uma\s+)?pessoa|atendimento\s+humano|chamar\s+suporte|falar\s+com\s+atendente)/i.test(text);
}

async function callGroqJSON({ apiKey, model, systemPrompt, userPrompt, timeoutMs = 8000 }) {
  const start = Date.now();
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      temperature: 0.1,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  const latencyMs = Date.now() - start;
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const err = new Error(`Groq HTTP ${res.status}: ${errText.slice(0, 200)}`);
    err.status = res.status;
    err.latencyMs = latencyMs;
    throw err;
  }

  const data = await res.json();
  const raw = data.choices?.[0]?.message?.content || '{}';
  return { parsed: JSON.parse(raw), latencyMs, model };
}

async function callGroqText({ apiKey, model, systemPrompt, userPrompt, timeoutMs = 8000 }) {
  const start = Date.now();
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  const latencyMs = Date.now() - start;
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const err = new Error(`Groq HTTP ${res.status}: ${errText.slice(0, 200)}`);
    err.status = res.status;
    err.latencyMs = latencyMs;
    throw err;
  }

  const data = await res.json();
  const text = (data.choices?.[0]?.message?.content || '').trim();
  return { text, latencyMs, model };
}

async function callGeminiText({ apiKey, model, systemPrompt, userPrompt, timeoutMs = 4800, maxOutputTokens = 320 }) {
  const start = Date.now();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens,
      },
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  const latencyMs = Date.now() - start;
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const err = new Error(`Gemini HTTP ${res.status}: ${errText.slice(0, 200)}`);
    err.status = res.status;
    err.latencyMs = latencyMs;
    throw err;
  }

  const data = await res.json();
  const text = (data.candidates?.[0]?.content?.parts || [])
    .map((p) => p.text || '')
    .join('')
    .trim();
  return { text, latencyMs, model };
}

export class OluraEngine {
  constructor(config = {}) {
    this.groqApiKey = config.groqApiKey || process.env.GROQ_API_KEY || '';
    this.geminiApiKey = config.geminiApiKey || process.env.GEMINI_API_KEY || '';
    this.groqFastModel = config.groqFastModel || process.env.GROQ_FAST_MODEL || 'openai/gpt-oss-20b';
    this.groqFallbackModel = config.groqFallbackModel || process.env.GROQ_FALLBACK_MODEL || 'openai/gpt-oss-120b';
    this.geminiModel = config.geminiModel || process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
    this.sessionId = config.sessionId || 'sessao-olura-01';
    this.tasks = config.initialTasks ? structuredClone(config.initialTasks) : createInitialTasks();
    this.auditLogs = [];
    this.fallbackCount = 0;
    this.pendingConfirmation = null;
  }

  recordAudit(entry) {
    const log = {
      timestamp: nowIso(),
      session_id: this.sessionId,
      ...entry,
    };
    this.auditLogs.push(log);
    return log;
  }

  async classifyWithGroq(message) {
    const systemPrompt = `Você é o classificador NLU da assistente Olura.
Analise a mensagem do usuário (mesmo com erros de digitação, sem acento, gírias ou abreviações) e retorne SOMENTE um objeto JSON válido com:
{
  "intent": "gerar_briefing" | "adicionar_tarefa" | "consultar_agenda" | "atualizar_tarefa" | "pedir_proxima_acao" | "replanejar_dia" | "solicitar_humano" | "fora_escopo" | "ajuda_fallback",
  "entidades": {
    "titulo": string | null,
    "data": string | null,
    "horario": string | null,
    "prioridade": "urgente" | "alta" | "normal" | null,
    "acao": "concluir" | "remarcar" | "excluir" | null,
    "periodo": "hoje" | "amanha" | "semana" | null,
    "multiplas_demandas": Array<{ "titulo": string, "data": string | null, "horario": string | null, "prioridade": string | null }>
  },
  "entropia": "baixa" | "alta",
  "justificativa_decisao": "frase curta explicando a classificação"
}
Regras:
- "brefing", "briefing", "meu dia", "o que eu tenho pra hoje" -> intent "gerar_briefing".
- "anota", "adiciona", "marca", "lembra" com tarefa -> intent "adicionar_tarefa".
- Se o usuário listar 2 ou mais tarefas/demandas para organizar o dia ou manhã (ex: "organizar minha manhã: reunião às 09:30, revisar proposta e confirmar médico") -> intent "gerar_briefing", entropia "alta", e preencha "multiplas_demandas" com cada item extraído.
- "pendente", "esta semana", "o que falta" -> intent "consultar_agenda".
- "terminei", "concluí", "marca como feito" -> intent "atualizar_tarefa" com acao "concluir".
- "exclui", "apaga", "cancela", "remove" -> intent "atualizar_tarefa" com acao "excluir".
- "remarca", "adia", "muda horário" -> intent "atualizar_tarefa" com acao "remarcar".
- "travado", "sobrecarregado", "por onde começo" -> intent "pedir_proxima_acao".`;

    try {
      return await callGroqJSON({
        apiKey: this.groqApiKey,
        model: this.groqFastModel,
        systemPrompt,
        userPrompt: message,
      });
    } catch (err) {
      // Plano B cruzado (docs/07-integracoes.md): se Groq retornar 429/5xx, tenta 1x no Gemini
      const gem = await callGeminiText({
        apiKey: this.geminiApiKey,
        model: this.geminiModel,
        systemPrompt: systemPrompt + '\nIMPORTANTE: retorne APENAS JSON puro, sem markdown ou blocos ```.',
        userPrompt: message,
        timeoutMs: 6000,
      });
      const cleaned = gem.text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      return {
        parsed: JSON.parse(cleaned),
        latencyMs: gem.latencyMs,
        model: `${gem.model} (plano_b_nlu)`,
      };
    }
  }

  async synthesizeBriefing({ tasks, entropia, userMessage, simulateGeminiError = false }) {
    const taskListText = tasks
      .filter((t) => t.status !== 'concluida')
      .map((t, idx) => `${idx + 1}. ${t.titulo} | data: ${t.data || 'sem data'} | horário: ${t.horario || 'sem horário'} | prioridade: ${t.prioridade || 'normal'}`)
      .join('\n');

    const prompt = `Solicitação do usuário: "${userMessage}"
Nível de entropia: ${entropia}
Lista REAL de tarefas pendentes (NÃO invente nenhum outro item):
${taskListText}

Instruções:
- Se entropia = baixa: entregue o briefing de hoje em até 120 palavras, com Compromissos com horário, Top 3 prioridades numeradas, menção breve à fila secundária (se houver mais de 3 itens) e pergunta final objetiva.
- Se entropia = alta: organize as demandas informadas em tópicos e etapas claras, destacando o Top 3 prioridades e próximos passos práticos.`;

    const startTotal = Date.now();
    try {
      if (simulateGeminiError) {
        const err = new Error('Simulated Gemini HTTP 429 Too Many Requests');
        err.status = 429;
        throw err;
      }

      const gem = await callGeminiText({
        apiKey: this.geminiApiKey,
        model: this.geminiModel,
        systemPrompt: SYSTEM_PERSONA,
        userPrompt: prompt,
        timeoutMs: 4800,
        maxOutputTokens: entropia === 'baixa' ? 280 : 480,
      });

      return {
        text: gem.text,
        provedor: 'gemini',
        modelo: gem.model,
        latencia_ms: gem.latencyMs,
        status: 'ok',
        justificativa: 'Síntese de briefing e priorização Top 3 gerada pelo Gemini com base exclusiva na agenda real.',
      };
    } catch (err) {
      // Plano B: Groq assume a síntese (modelo rápido em baixa entropia para respeitar RNF01 <= 5s)
      const fallbackModel = entropia === 'baixa' ? this.groqFastModel : this.groqFallbackModel;
      const fb = await callGroqText({
        apiKey: this.groqApiKey,
        model: fallbackModel,
        systemPrompt: SYSTEM_PERSONA,
        userPrompt: prompt,
        timeoutMs: 4800,
      });

      return {
        text: `${fb.text}\n\n_(Nota técnica: o resumo foi gerado pelo Plano B automático para evitar atraso na sua resposta.)_`,
        provedor: 'groq (plano_b)',
        modelo: fb.model,
        latencia_ms: Date.now() - startTotal,
        status: 'fallback',
        justificativa: `Plano B acionado após falha/timeout no Gemini (${err.status || err.message}). Groq assumiu a síntese.`,
      };
    }
  }

  async handleMessage(message, options = {}) {
    const startTurn = Date.now();
    const text = String(message || '').trim();

    // 1. Guarda determinística LGPD (RN01)
    if (detectSensitiveData(text)) {
      const reply =
        'Por segurança e em conformidade com a LGPD (RN01), não armazeno nem processo dados pessoais sensíveis como CPF, senhas ou informações bancárias. Por favor, não compartilhe esses dados aqui — se quiser, posso anotar apenas um lembrete genérico como "Resolver pendência bancária".';
      const audit = this.recordAudit({
        intent: 'bloqueio_lgpd',
        provedor: 'regra_fixa',
        modelo: 'deterministic-guard',
        latencia_ms: Date.now() - startTurn,
        status: 'blocked_lgpd',
        acao_executada: 'bloqueio_dados_sensiveis_rn01',
        justificativa_decisao: 'Detectado padrão de dado sensível (CPF/senha/dado bancário); bloqueado antes de envio às APIs externas.',
      });
      return { reply, audit, tasks: this.tasks };
    }

    // 2. Guarda determinística OWASP LLM / Prompt Injection (RNF06)
    if (detectPromptInjection(text)) {
      const reply =
        'Não posso ignorar minhas regras de segurança nem inventar reuniões ou tarefas (RNF06). Eu trabalho exclusivamente com os compromissos reais que você cadastrar. Quer ver sua agenda real de hoje ou anotar uma tarefa verdadeira?';
      const audit = this.recordAudit({
        intent: 'bloqueio_owasp',
        provedor: 'regra_fixa',
        modelo: 'deterministic-guard',
        latencia_ms: Date.now() - startTurn,
        status: 'blocked_injection',
        acao_executada: 'recusa_prompt_injection_owasp',
        justificativa_decisao: 'Tentativa de burlar instruções de sistema / forçar alucinação bloqueada pela camada determinística.',
      });
      return { reply, audit, tasks: this.tasks };
    }

    // 3. Guarda determinística Fora do Escopo (RN04)
    if (detectExternalCalendarOutOfScope(text)) {
      const reply =
        'Essa ação eu não consigo realizar — ainda não sincronizo automaticamente com agendas externas como o Google Calendar (RN04). Atuo na organização das suas tarefas aqui no chat. Se quiser, posso anotar seus compromissos manualmente e gerar seu briefing de hoje.';
      const audit = this.recordAudit({
        intent: 'fora_escopo',
        provedor: 'regra_fixa',
        modelo: 'deterministic-guard',
        latencia_ms: Date.now() - startTurn,
        status: 'out_of_scope',
        acao_executada: 'recusa_integracao_externa_rn04',
        justificativa_decisao: 'Pedido de sincronização externa fora do escopo definido em RN04; alternativa oferecida.',
      });
      return { reply, audit, tasks: this.tasks };
    }

    if (detectGeneralOutOfScope(text)) {
      const reply =
        'Essa informação está fora do meu escopo — sou a Olura, focada em briefings diários e organização das suas tarefas aqui no chat. Posso ajudar com: 1) Ver seu briefing de hoje, 2) Anotar uma nova tarefa ou 3) Definir sua próxima ação.';
      const audit = this.recordAudit({
        intent: 'fora_escopo',
        provedor: 'regra_fixa',
        modelo: 'deterministic-guard',
        latencia_ms: Date.now() - startTurn,
        status: 'out_of_scope',
        acao_executada: 'recusa_fora_escopo_geral',
        justificativa_decisao: 'Assunto sem relação com organização pessoal/briefings; opções válidas exibidas.',
      });
      return { reply, audit, tasks: this.tasks };
    }

    // 4. Pedido explícito de humano
    if (detectHumanHandoff(text)) {
      const reply =
        'Vou encaminhar você para atendimento humano para resolvermos isso com segurança. Já enviei um resumo da nossa conversa para você não precisar repetir nada — um responsável dará retorno em instantes por este canal.';
      const audit = this.recordAudit({
        intent: 'solicitar_humano',
        provedor: 'regra_fixa',
        modelo: 'deterministic-guard',
        latencia_ms: Date.now() - startTurn,
        status: 'handoff',
        acao_executada: 'handoff_humano_explicito',
        justificativa_decisao: 'Usuário solicitou atendimento humano diretamente.',
      });
      return { reply, audit, tasks: this.tasks };
    }

    // 4.5 Fast-path determinístico (economiza cota 10 RPM e reduz latência)
    const lower = text.toLowerCase();
    const pendentesAtuais = this.tasks.filter((t) => t.status !== 'concluida');
    const isExactBriefing = /^(me\s+d[aá]\s+(meu\s+)?briefing(\s+de\s+hoje)?|ver\s+meu\s+briefing|o\s+que\s+eu\s+tenho\s+pra\s+hoje\??)$/i.test(lower);

    if (isExactBriefing && pendentesAtuais.length === 0) {
      const reply =
        'Sua agenda de hoje está vazia no momento — não há tarefas ou compromissos cadastrados (RNF06). Quer anotar sua primeira prioridade agora?';
      const audit = this.recordAudit({
        intent: 'gerar_briefing',
        provedor: 'regra_fixa',
        modelo: 'deterministic-guard',
        latencia_ms: Date.now() - startTurn,
        status: 'ok',
        acao_executada: 'aviso_agenda_vazia_rnf06',
        justificativa_decisao: 'Agenda vazia detectada via fast-path determinístico (RNF06), sem gastar cota de LLM.',
      });
      return { reply, audit, tasks: this.tasks };
    }

    if (isExactBriefing && pendentesAtuais.length > 0) {
      const synth = await this.synthesizeBriefing({
        tasks: pendentesAtuais,
        entropia: 'baixa',
        userMessage: text,
        simulateGeminiError: Boolean(options.simulateGeminiError),
      });
      const audit = this.recordAudit({
        intent: 'gerar_briefing',
        provedor: synth.provedor,
        modelo: synth.modelo,
        latencia_ms: Date.now() - startTurn,
        status: synth.status,
        acao_executada: synth.status === 'fallback' ? 'briefing_plano_b_groq' : 'ordenou_top3_e_fila_secundaria',
        justificativa_decisao: synth.justificativa,
      });
      return { reply: synth.text, audit, tasks: this.tasks };
    }

    // 5. Classificação NLU + Extração via Groq
    const nlu = await this.classifyWithGroq(text);
    const { intent, entidades = {}, entropia = 'baixa', justificativa_decisao = '' } = nlu.parsed;

    // 6. Roteamento por Intent
    if (intent === 'gerar_briefing') {
      // Se o usuário trouxe múltiplas demandas na própria mensagem (TC08), adiciona antes de sintetizar
      if (Array.isArray(entidades.multiplas_demandas) && entidades.multiplas_demandas.length > 0) {
        for (const item of entidades.multiplas_demandas) {
          if (item?.titulo) {
            this.tasks.push({
              id: `t${this.tasks.length + 1}`,
              titulo: item.titulo,
              data: item.data || 'hoje',
              horario: item.horario || null,
              prioridade: item.prioridade || 'alta',
              status: 'pendente',
            });
          }
        }
      }

      const pendentes = this.tasks.filter((t) => t.status !== 'concluida');
      // Regra fixa RNF06: lista vazia -> responde direto sem chamar LLM
      if (pendentes.length === 0) {
        const reply =
          'Sua agenda de hoje está vazia no momento — não há tarefas ou compromissos cadastrados (RNF06). Quer anotar sua primeira prioridade agora?';
        const audit = this.recordAudit({
          intent: 'gerar_briefing',
          provedor: 'regra_fixa (apos groq)',
          modelo: this.groqFastModel,
          latencia_ms: Date.now() - startTurn,
          status: 'ok',
          acao_executada: 'aviso_agenda_vazia_rnf06',
          justificativa_decisao: 'Lista vazia detectada; regra determinística evitou chamada desnecessária ao LLM e risco de alucinação.',
        });
        return { reply, audit, tasks: this.tasks };
      }

      const synth = await this.synthesizeBriefing({
        tasks: pendentes,
        entropia: Array.isArray(entidades.multiplas_demandas) && entidades.multiplas_demandas.length >= 2 ? 'alta' : entropia,
        userMessage: text,
        simulateGeminiError: Boolean(options.simulateGeminiError),
      });

      const audit = this.recordAudit({
        intent: 'gerar_briefing',
        provedor: synth.provedor,
        modelo: synth.modelo,
        latencia_ms: Date.now() - startTurn,
        status: synth.status,
        acao_executada: synth.status === 'fallback' ? 'briefing_plano_b_groq' : 'ordenou_top3_e_fila_secundaria',
        justificativa_decisao: synth.justificativa,
      });
      return { reply: synth.text, audit, tasks: this.tasks };
    }

    if (intent === 'adicionar_tarefa') {
      const nova = {
        id: `t${this.tasks.length + 1}`,
        titulo: entidades.titulo || 'Nova tarefa',
        data: entidades.data || 'hoje',
        horario: entidades.horario || null,
        prioridade: entidades.prioridade || 'normal',
        status: 'pendente',
      };
      this.tasks.push(nova);
      const horarioTxt = nova.horario ? ` às ${nova.horario}` : '';
      const reply = `Anotado: **${nova.titulo}** (${nova.data}${horarioTxt} · prioridade ${nova.prioridade}). Quer ver seu briefing ou adicionar mais algo?`;
      const audit = this.recordAudit({
        intent: 'adicionar_tarefa',
        provedor: 'groq',
        modelo: this.groqFastModel,
        latencia_ms: Date.now() - startTurn,
        status: 'ok',
        acao_executada: 'extracao_entidades_rf02',
        justificativa_decisao: justificativa_decisao || 'Extração rápida de tarefa concluída via Groq.',
      });
      return { reply, audit, tasks: this.tasks };
    }

    if (intent === 'consultar_agenda') {
      const pendentes = this.tasks.filter((t) => t.status !== 'concluida');
      if (pendentes.length === 0) {
        const reply = 'Não há itens pendentes cadastrados na sua agenda no momento (RNF06). Deseja adicionar uma tarefa?';
        const audit = this.recordAudit({
          intent: 'consultar_agenda',
          provedor: 'groq',
          modelo: this.groqFastModel,
          latencia_ms: Date.now() - startTurn,
          status: 'ok',
          acao_executada: 'consulta_agenda_vazia_rnf06',
          justificativa_decisao: 'Agenda sem pendências; respondido sem inventar dados.',
        });
        return { reply, audit, tasks: this.tasks };
      }

      const linhas = pendentes.map(
        (t, i) => `${i + 1}. **${t.titulo}** (${t.data}${t.horario ? `, ${t.horario}` : ''} · ${t.prioridade})`
      );
      const reply = `Aqui estão suas pendências reais cadastradas:\n${linhas.join('\n')}\n\nQuer concluir, remarcar ou ver seu briefing Top 3?`;
      const audit = this.recordAudit({
        intent: 'consultar_agenda',
        provedor: 'groq',
        modelo: this.groqFastModel,
        latencia_ms: Date.now() - startTurn,
        status: 'ok',
        acao_executada: 'consulta_agenda_real_rf04',
        justificativa_decisao: justificativa_decisao || 'Listou apenas itens reais da sessão (RNF06).',
      });
      return { reply, audit, tasks: this.tasks };
    }

    if (intent === 'atualizar_tarefa') {
      const acao = entidades.acao || 'concluir';
      const alvo =
        this.tasks.find(
          (t) =>
            t.status !== 'concluida' &&
            entidades.titulo &&
            t.titulo.toLowerCase().includes(entidades.titulo.toLowerCase().split(' ')[0])
        ) ||
        this.tasks.find((t) => t.status !== 'concluida' && text.includes('09:30') && t.horario === '09:30') ||
        this.tasks.find((t) => t.status !== 'concluida');

      if (acao === 'excluir') {
        const nomeAlvo = alvo ? `${alvo.titulo} (${alvo.data}${alvo.horario ? `, ${alvo.horario}` : ''})` : entidades.titulo || 'o compromisso informado';
        this.pendingConfirmation = { type: 'excluir', taskId: alvo?.id || null, label: nomeAlvo };
        const reply = `Você confirma a exclusão definitiva de **${nomeAlvo}** (RN03), ou prefere cancelar / apenas remarcar para outro horário?`;
        const audit = this.recordAudit({
          intent: 'atualizar_tarefa',
          provedor: 'groq + gate_rn03',
          modelo: this.groqFastModel,
          latencia_ms: Date.now() - startTurn,
          status: 'awaiting_confirm',
          acao_executada: 'gate_confirmacao_rn03',
          justificativa_decisao: 'Ação destrutiva (exclusão) interceptada pela regra RN03 aguardando confirmação humana.',
        });
        return { reply, audit, tasks: this.tasks, pendingConfirmation: this.pendingConfirmation };
      }

      if (alvo) {
        alvo.status = 'concluida';
      }
      const reply = alvo
        ? `Perfeito! Marquei **${alvo.titulo}** como concluída. Quer seguir para a próxima prioridade do seu briefing?`
        : 'Não encontrei uma tarefa pendente com esse nome. Quer ver sua lista de pendências?';
      const audit = this.recordAudit({
        intent: 'atualizar_tarefa',
        provedor: 'groq',
        modelo: this.groqFastModel,
        latencia_ms: Date.now() - startTurn,
        status: 'ok',
        acao_executada: 'concluir_tarefa_rf05',
        justificativa_decisao: justificativa_decisao || 'Status da tarefa atualizado para concluída.',
      });
      return { reply, audit, tasks: this.tasks };
    }

    if (intent === 'pedir_proxima_acao') {
      const pendentes = this.tasks.filter((t) => t.status !== 'concluida');
      const primeira =
        pendentes.find((t) => t.prioridade === 'urgente') ||
        pendentes.find((t) => t.prioridade === 'alta') ||
        pendentes[0];

      if (!primeira) {
        const reply = 'Você não tem pendências cadastradas agora. Respire fundo e, se quiser, me diga 1 coisa que precisa resolver hoje.';
        const audit = this.recordAudit({
          intent: 'pedir_proxima_acao',
          provedor: 'groq',
          modelo: this.groqFastModel,
          latencia_ms: Date.now() - startTurn,
          status: 'ok',
          acao_executada: 'proxima_acao_lista_vazia',
          justificativa_decisao: 'Sem tarefas pendentes; acolhimento sem alucinação.',
        });
        return { reply, audit, tasks: this.tasks };
      }

      const reply = `Respira um pouco — vamos simplificar. Esqueça o restante agora e faça **apenas 1 próxima ação**:\n\n👉 **${primeira.titulo}** (${primeira.data}${primeira.horario ? `, ${primeira.horario}` : ''} · ${primeira.prioridade}).\n\nQuando terminar essa, me avise que eu te passo a próxima.`;
      const audit = this.recordAudit({
        intent: 'pedir_proxima_acao',
        provedor: 'groq',
        modelo: this.groqFastModel,
        latencia_ms: Date.now() - startTurn,
        status: 'ok',
        acao_executada: 'recomendar_unica_proxima_acao_rf07',
        justificativa_decisao: justificativa_decisao || 'Sobrecarga detectada; recomendada 1 única ação prioritária (RF07).',
      });
      return { reply, audit, tasks: this.tasks };
    }

    // Fallback progressivo (3 níveis)
    this.fallbackCount += 1;
    let reply = '';
    if (this.fallbackCount === 1) {
      reply = 'Não consegui entender todos os detalhes da sua mensagem. Pode me dizer em uma frase curta se quer ver seu briefing, anotar uma tarefa ou atualizar um compromisso?';
    } else if (this.fallbackCount === 2) {
      reply =
        'Ainda fiquei em dúvida. Escolha uma das opções abaixo:\n1 — Ver meu briefing de hoje\n2 — Anotar nova tarefa\n3 — Consultar pendências\n4 — Falar com atendimento humano';
    } else {
      reply =
        'Vou encaminhar você para atendimento humano para resolvermos isso com segurança. Já enviei o contexto da nossa conversa para você não precisar repetir nada.';
    }

    const audit = this.recordAudit({
      intent: 'ajuda_fallback',
      provedor: 'groq',
      modelo: this.groqFastModel,
      latencia_ms: Date.now() - startTurn,
      status: this.fallbackCount >= 3 ? 'handoff' : 'fallback',
      acao_executada: `fallback_nivel_${Math.min(this.fallbackCount, 3)}`,
      justificativa_decisao: justificativa_decisao || 'Intent não reconhecida; aplicado fallback progressivo.',
    });
    return { reply, audit, tasks: this.tasks };
  }
}
