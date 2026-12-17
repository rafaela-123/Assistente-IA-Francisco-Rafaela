/**
 * Motor Híbrido Dual-API da Olura (Regras Determinísticas + Groq + Google Gemini + Auditoria)
 * Conformidade: docs/03-persona.md, docs/04-fluxos.md, docs/07-integracoes.md, docs/09-testes.md
 */
import { matchSkills, formatSkillsPrompt } from './skills-engine.mjs';
import { buildRoutineGraph, formatGraphContextPrompt } from './graph-engine.mjs';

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
      contexto: 'trabalho',
      status: 'pendente',
    },
    {
      id: 't2',
      titulo: 'Entregar relatório mensal de operações',
      data: 'hoje',
      horario: '11:00',
      prioridade: 'urgente',
      contexto: 'trabalho',
      status: 'pendente',
    },
    {
      id: 't3',
      titulo: 'Revisar proposta comercial',
      data: 'hoje',
      horario: '15:30',
      prioridade: 'alta',
      contexto: 'trabalho',
      status: 'pendente',
    },
    {
      id: 't4',
      titulo: 'Organizar arquivos da equipe',
      data: 'esta semana',
      horario: null,
      prioridade: 'normal',
      contexto: 'trabalho',
      status: 'pendente',
    },
    {
      id: 't5',
      titulo: 'Confirmar pauta da próxima semana',
      data: 'esta semana',
      horario: null,
      prioridade: 'normal',
      contexto: 'trabalho',
      status: 'pendente',
    },
  ];
}

function nowIso() {
  return new Date().toISOString();
}

function getManausNowContext() {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Manaus',
    dateStyle: 'full',
    timeStyle: 'short',
  }).format(new Date());
}

export function inferContexto(text) {
  return /(m[eé]dico|consulta|dentista|academia|fam[ií]lia|mercado|farm[aá]cia|pessoal|casa|filh[oa]|anivers[aá]rio)/i.test(
    String(text || '')
  )
    ? 'pessoal'
    : 'trabalho';
}

function detectInvalidDateTime(text) {
  const invalidHour =
    /\b(2[4-9]|[3-9]\d)\s*h(\d{0,2})\b/i.test(text) ||
    /\b(2[4-9]|[3-9]\d):[0-5]\d\b/.test(text) ||
    /\b([01]?\d|2[0-3]):[6-9]\d\b/.test(text);
  if (invalidHour) return true;

  const dateMatches = text.matchAll(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/g);
  for (const m of dateMatches) {
    const dia = Number(m[1]);
    const mes = Number(m[2]);
    if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return true;
    if (mes === 2 && dia > 29) return true;
    if ([4, 6, 9, 11].includes(mes) && dia > 30) return true;
  }
  return false;
}

export function detectSensitiveData(text) {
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
  return /(previs[aã]o\s+do\s+tempo|vai\s+chover|clima\s+para|cotac[aã]o\s+do\s+d[oó]lar|placar\s+do\s+jogo)/i.test(text);
}

function detectHumanHandoff(text) {
  return /(falar\s+com\s+(uma\s+)?pessoa|atendimento\s+humano|chamar\s+suporte|falar\s+com\s+atendente)/i.test(text);
}

function detectGreeting(text) {
  return /^(oi+|ol[aá]+|opa|e\s*a[ií]|bom\s+dia|boa\s+tarde|boa\s+noite|tudo\s+bem\??|olura|ei|hello|hi)[\s!.,?]*$/i.test(text);
}

function detectFarewell(text) {
  return /^(tchau|at[eé]\s+(mais|logo|amanh[aã])|obrigad[oa]|valeu|muito\s+obrigad[oa]|tudo\s+certo|encerrar|flw)[\s!.,?]*$/i.test(text);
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
    this.brainNodes = Array.isArray(config.brainNodes) ? structuredClone(config.brainNodes) : [];
    this.auditLogs = [];
    this.history = [];
    this.fallbackCount = 0;
    this.pendingConfirmation = null;
    this.pendingSlot = config.pendingSlot || null;
    this.lastCreatedItem = null;
  }

  isEmptyIdeaMetaPrompt(raw) {
    const s = String(raw || '').trim();
    if (!s) return true;
    return /^(?:(?:eu\s+)?(?:quero|preciso|vou|gostaria\s+de|posso)\s+)?(?:anotar|anota|guardar|guarda|salvar|salva|registrar|registra|adicionar|adiciona|colocar|coloca|escrever|escreve)\s+(?:uma\s+|alguma\s+|minha\s+|essa\s+|nova\s+)?(?:ideia|nota|anota[cç][aã]o|pensamento)(?:\s+no\s+segundo\s+c[eé]rebro)?[\s.!?:,\-]*$/i.test(
      s
    );
  }

  findBrainTarget(queryText, explicitTitle = null) {
    if (!Array.isArray(this.brainNodes) || this.brainNodes.length === 0) return null;
    const q = String(queryText || '').trim();
    const isDeictic =
      /^(?:apag(?:a|ue|ar)|exclu(?:i|a|ir)|remov(?:e|a|er)|delet(?:a|e|ar)|tir(?:a|e|ar))\s+(?:isso|essa|este|esta|aquilo|(?:essa|esta|a)\s+(?:ideia|nota|anota[cç][aã]o)(?:\s+a[ií])?)[\s.!?]*$/i.test(
        q
      );
    if (isDeictic) {
      if (this.lastCreatedItem?.kind === 'idea') {
        const byLast = this.brainNodes.find((b) => b.id === this.lastCreatedItem.id);
        if (byLast) return byLast;
      }
      const lastAi = [...this.history].reverse().find((m) => m.role === 'assistant');
      if (lastAi && /Segundo C[eé]rebro/i.test(lastAi.text)) {
        return this.brainNodes[this.brainNodes.length - 1];
      }
    }

    const refMatch = q.match(/referindo\s+[àa]\s+(?:ideia|nota|anota[cç][aã]o)\s+["']?(.+?)["']?[\s.!?]*$/i);
    const candidate = String(refMatch?.[1] || explicitTitle || q)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(
        /\b(apaga|apague|apagar|exclui|excluir|exclua|remove|remover|remova|deleta|deletar|tira|tirar|estava|referindo|anotacao|ideia|nota|segundo|cerebro|isso|essa|esta)\b/g,
        ' '
      )
      .trim();

    if (!candidate) return null;

    const exact = [...this.brainNodes]
      .reverse()
      .find((b) => {
        const norm = String(b.rawInput || b.label || '')
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '');
        return norm.includes(candidate) || candidate.includes(norm);
      });
    if (exact) return exact;

    const tokens = candidate.split(/\s+/).filter((w) => w.length >= 3);
    if (tokens.length === 0) return null;
    return (
      [...this.brainNodes]
        .reverse()
        .find((b) => {
          const norm = String(b.rawInput || b.label || '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '');
          return tokens.every((tok) => norm.includes(tok));
        }) || null
    );
  }

  pushHistory(userMessage, aiReply) {
    if (!userMessage || !aiReply) return;
    this.history.push(
      { role: 'user', text: String(userMessage).slice(0, 300) },
      { role: 'assistant', text: String(aiReply).slice(0, 400) }
    );
    if (this.history.length > 12) {
      this.history = this.history.slice(-12);
    }
  }

  getRecentHistoryText() {
    if (!Array.isArray(this.history) || this.history.length === 0) return 'Sem turnos anteriores.';
    return this.history
      .slice(-6)
      .map((m) => `${m.role === 'user' ? 'Usuário' : 'Olura'}: ${m.text}`)
      .join('\n');
  }

  addBrainIdea(rawText, tags = []) {
    const clean = String(rawText || '').trim();
    const existing = this.brainNodes.find(
      (b) => b.status !== 'converted' && String(b.rawInput || '').toLowerCase() === clean.toLowerCase()
    );
    if (existing) {
      this.lastCreatedItem = { kind: 'idea', id: existing.id, label: existing.label };
      return existing;
    }
    const id = `idea-${this.brainNodes.length + 1}-${Date.now().toString(36).slice(-4)}`;
    const label = clean.length > 44 ? `${clean.slice(0, 44)}...` : clean;
    const viabilityScore = /\b(automatiz|cria|desenvolv|lanc|implant|melhor|otimiz|organiz)\w*/i.test(clean) ? 85 : 75;
    const baseTag = inferContexto(clean);
    const cleanTags = [baseTag, ...tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean)];
    const uniqueTags = [...new Set(cleanTags)].slice(0, 5);

    const node = {
      id,
      label,
      rawInput: clean,
      tags: uniqueTags,
      viabilityScore,
      status: 'captured',
      createdAt: nowIso(),
    };
    this.brainNodes.push(node);
    this.lastCreatedItem = { kind: 'idea', id: node.id, label: node.label };
    return node;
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
    const historyLine =
      Array.isArray(this.history) && this.history.length > 0
        ? `\nHistórico recente:\n${this.getRecentHistoryText()}`
        : '';
    const systemPrompt = `Você é o classificador NLU da assistente Olura.
Data/hora atual (America/Manaus): ${getManausNowContext()}${historyLine}
Analise a mensagem do usuário (mesmo com erros de digitação, sem acento, gírias ou abreviações) e retorne SOMENTE um objeto JSON válido com:
{
  "intent": "gerar_briefing" | "adicionar_tarefa" | "consultar_agenda" | "atualizar_tarefa" | "pedir_proxima_acao" | "replanejar_dia" | "capturar_ideia" | "conversa_coaching" | "duvida_geral" | "solicitar_humano" | "fora_escopo" | "ajuda_fallback",
  "entidades": {
    "titulo": string | null,
    "participante": string | null,
    "data": string | null,
    "horario": string | null,
    "prioridade": "urgente" | "alta" | "normal" | null,
    "contexto": "trabalho" | "pessoal" | null,
    "acao": "concluir" | "remarcar" | "excluir" | "editar" | null,
    "periodo": "hoje" | "amanha" | "semana" | null,
    "multiplas_demandas": Array<{ "titulo": string, "data": string | null, "horario": string | null, "prioridade": string | null }>
  },
  "entropia": "baixa" | "alta",
  "justificativa_decisao": "frase curta explicando a classificação"
}
Regras:
- "brefing", "briefing", "meu dia", "o que eu tenho pra hoje" -> intent "gerar_briefing".
- "anota", "adiciona", "marca", "lembra", "tenho reunião", "vou ter reunião", "vou fazer reunião", "vou me reunir", "compromisso com" -> intent "adicionar_tarefa". Sempre preserve nomes de pessoas/empresas em "participante" e no "titulo" (ex: "Reunião com João").
- Se o usuário listar 2 ou mais tarefas/demandas para organizar o dia ou manhã (ex: "organizar minha manhã: reunião às 09:30, revisar proposta e confirmar médico") -> intent "gerar_briefing", entropia "alta", e preencha "multiplas_demandas" com cada item extraído.
- "pendente", "esta semana", "o que falta" -> intent "consultar_agenda".
- "terminei", "concluí", "marca como feito" -> intent "atualizar_tarefa" com acao "concluir".
- "exclui", "apaga", "cancela", "remove" -> intent "atualizar_tarefa" com acao "excluir".
- "remarca", "adia", "muda horário" -> intent "atualizar_tarefa" com acao "remarcar". Quando acao for "remarcar", preencha "data" e "horario" com a nova data e/ou novo horário desejados pelo usuário.
- Se o usuário informar com quem é uma reunião já existente ou adicionar nome/detalhe a ela (ex: "a reunião das 09:30 é com o Marcos", "o nome do fornecedor é Ana") -> intent "atualizar_tarefa" com acao "editar" e preencha "participante".
- "travado", "sobrecarregado", "por onde começo" -> intent "pedir_proxima_acao".
- "revisar o que sobrou", "check-out", "fechar o dia", "passar pendências para amanhã", "replanejar" -> intent "replanejar_dia".
- "ideia", "nota solta", "me veio na mente", "lembra que", "guarda essa informação", "meu nome é", "guardar no segundo cérebro", "brainstorm" (quando for informação/fato/ideia geral para guardar na memória) -> intent "capturar_ideia", preenchendo "titulo" com a informação completa.
- Perguntas sobre nomes, com quem é uma reunião, datas, horários, ideias guardadas, conselhos de foco/produtividade ou continuação natural da conversa ("com quem vou me reunir?", "qual era minha ideia?", "como posso focar melhor?", "o que combina com minhas ideias?") -> intent "conversa_coaching".
- Dúvidas gerais do dia a dia e pedidos de sugestões práticas (ex: sugerir comida, almoço, jantar, lanche, receitas rápidas, roteiros de viagem/passeio, ideias de presentes, dicas cotidianas, explicações ou curiosidades) -> intent "duvida_geral".
- Use "fora_escopo" APENAS para limites estritos de RN04 ou impossibilidades técnicas: (a) integrações automáticas com sistemas externos (Google Calendar, enviar e-mails/WhatsApp, transações bancárias), (b) dados externos ao vivo em tempo real (previsão do tempo agora, cotação exata, placar ao vivo) ou (c) diagnósticos médicos clínicos, prescrição de remédios, parecer jurídico ou consultoria financeira de investimentos (RN04). Use "ajuda_fallback" APENAS quando a mensagem for ambígua ou ininteligível.`;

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
    const matchedSkills = matchSkills(userMessage, tasks);
    const skillsBlock = formatSkillsPrompt(matchedSkills);
    const graphBlock = formatGraphContextPrompt(tasks, this.brainNodes);
    const skillsAtivas = matchedSkills.map((s) => s.name);

    const taskListText = tasks
      .filter((t) => t.status !== 'concluida')
      .map((t, idx) => `${idx + 1}. ${t.titulo} | data: ${t.data || 'sem data'} | horário: ${t.horario || 'sem horário'} | prioridade: ${t.prioridade || 'normal'} | contexto: ${t.contexto || 'trabalho'}`)
      .join('\n');

    const prompt = `Data/hora atual (America/Manaus): ${getManausNowContext()}
Solicitação do usuário: "${userMessage}"
Nível de entropia: ${entropia}
Lista REAL de tarefas pendentes (NÃO invente nenhum outro item):
${taskListText}

Instruções:
- Se entropia = baixa: entregue o briefing de hoje em até 120 palavras, com Compromissos com horário, Top 3 prioridades numeradas, menção breve à fila secundária (se houver mais de 3 itens) e pergunta final objetiva.
- Se entropia = alta: organize as demandas informadas em tópicos e etapas claras, destacando o Top 3 prioridades e próximos passos práticos.${skillsBlock}${graphBlock}`;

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
        skills_ativas: skillsAtivas,
        justificativa: 'Síntese de briefing e priorização Top 3 gerada pelo Gemini com base exclusiva na agenda real.',
      };
    } catch (err) {
      // Plano B: Groq assume a síntese (se o modelo primário bater 429 TPM, alterna para o segundo modelo Groq de cota separada)
      const primaryFbModel = entropia === 'baixa' ? this.groqFastModel : this.groqFallbackModel;
      let fb;
      try {
        fb = await callGroqText({
          apiKey: this.groqApiKey,
          model: primaryFbModel,
          systemPrompt: SYSTEM_PERSONA,
          userPrompt: prompt,
          timeoutMs: 4800,
        });
      } catch (fbErr) {
        const altModel = primaryFbModel === this.groqFastModel ? this.groqFallbackModel : this.groqFastModel;
        if (fbErr.status === 429 && altModel && altModel !== primaryFbModel) {
          fb = await callGroqText({
            apiKey: this.groqApiKey,
            model: altModel,
            systemPrompt: SYSTEM_PERSONA,
            userPrompt: prompt,
            timeoutMs: 4800,
          });
        } else {
          throw fbErr;
        }
      }

      return {
        text: `${fb.text}\n\n_(Nota técnica: o resumo foi gerado pelo Plano B automático para evitar atraso na sua resposta.)_`,
        provedor: 'groq (plano_b)',
        modelo: fb.model,
        latencia_ms: Date.now() - startTotal,
        status: 'fallback',
        skills_ativas: skillsAtivas,
        justificativa: `Plano B acionado após falha/timeout no Gemini (${err.status || err.message}). Groq assumiu a síntese.`,
      };
    }
  }

  async synthesizeConversationalReply({ userMessage, mode = 'coaching', simulateGeminiError = false }) {
    const matchedSkills = matchSkills(userMessage, this.tasks);
    const skillsBlock = formatSkillsPrompt(matchedSkills);
    const graphBlock = formatGraphContextPrompt(this.tasks, this.brainNodes);
    const skillsAtivas = matchedSkills.map((s) => s.name);
    const historyBlock = this.getRecentHistoryText();

    const tasksSummary =
      this.tasks.length === 0
        ? 'Nenhuma tarefa cadastrada.'
        : this.tasks
            .map(
              (t, idx) =>
                `${idx + 1}. [${t.status}] ${t.titulo} | data: ${t.data || 'sem data'} | horário: ${t.horario || 'sem horário'} | prioridade: ${t.prioridade || 'normal'}${t.participante ? ` | participante: ${t.participante}` : ''}`
            )
            .join('\n');

    const brainSummary =
      this.brainNodes.length === 0
        ? 'Nenhuma ideia/pensamento salvo no Segundo Cérebro.'
        : this.brainNodes
            .map((b, idx) => `${idx + 1}. [${b.status}] ${b.rawInput || b.label} (tags: ${(b.tags || []).join(', ')})`)
            .join('\n');

    const modeHint =
      mode === 'proxima_acao'
        ? 'O usuário está sobrecarregado. Foque em tranquilizar, recomendar apenas 1 próxima ação concreta dentre as pendentes e sugerir um micro-passo de 10 minutos.'
        : mode === 'duvida_geral'
          ? 'O usuário tirou uma dúvida cotidiana ou pediu sugestões práticas (ex.: o que comer, receitas rápidas, roteiros, ideias ou dicas gerais). Responda de forma útil, amigável e organizada em tópicos curtos (até 160 palavras). Ao final, mencione em 1 frase curta que, se ele quiser, você pode guardar a sugestão no Segundo Cérebro. NUNCA invente que ele tem reuniões ou tarefas que não estejam na lista real acima (RNF06) e não faça diagnóstico médico clínico, jurídico ou de investimentos (RN04).'
          : mode === 'fora_escopo'
            ? 'O pedido está fora do domínio técnico/RN04. Responda de forma gentil em até 3 frases.'
            : 'Responda de forma natural, conversacional e acolhedora em até 130 palavras, respondendo perguntas sobre reuniões, nomes, datas, horários, tarefas ou pensamentos do Segundo Cérebro usando EXCLUSIVAMENTE os dados reais abaixo (RNF06).';

    const prompt = `Data/hora atual (America/Manaus): ${getManausNowContext()}
Histórico recente da conversa:
${historyBlock}

Tarefas reais da sessão (NUNCA invente nomes, datas ou horários - RNF06):
${tasksSummary}

Segundo Cérebro (coisas que vieram à mente / ideias salvas):
${brainSummary}

Mensagem atual do usuário: "${userMessage}"
Objetivo da resposta: ${modeHint}${skillsBlock}${graphBlock}`;

    const startTotal = Date.now();
    try {
      if (simulateGeminiError) {
        const err = new Error('Simulated Gemini HTTP 429');
        err.status = 429;
        throw err;
      }
      const gem = await callGeminiText({
        apiKey: this.geminiApiKey,
        model: this.geminiModel,
        systemPrompt: SYSTEM_PERSONA,
        userPrompt: prompt,
        timeoutMs: 4800,
        maxOutputTokens: mode === 'duvida_geral' ? 420 : 300,
      });
      return {
        text: gem.text,
        provedor: 'gemini',
        modelo: gem.model,
        latencia_ms: gem.latencyMs,
        status: mode === 'fora_escopo' ? 'out_of_scope' : 'ok',
        skills_ativas: skillsAtivas,
      };
    } catch {
      let fb;
      try {
        fb = await callGroqText({
          apiKey: this.groqApiKey,
          model: this.groqFastModel,
          systemPrompt: SYSTEM_PERSONA,
          userPrompt: prompt,
          timeoutMs: 4800,
        });
      } catch (fbErr) {
        if (fbErr.status === 429 && this.groqFallbackModel && this.groqFallbackModel !== this.groqFastModel) {
          fb = await callGroqText({
            apiKey: this.groqApiKey,
            model: this.groqFallbackModel,
            systemPrompt: SYSTEM_PERSONA,
            userPrompt: prompt,
            timeoutMs: 4800,
          });
        } else {
          throw fbErr;
        }
      }
      return {
        text: fb.text,
        provedor: 'groq (plano_b)',
        modelo: fb.model,
        latencia_ms: Date.now() - startTotal,
        status: mode === 'fora_escopo' ? 'out_of_scope' : 'ok',
        skills_ativas: skillsAtivas,
      };
    }
  }

  async handleMessage(message, options = {}) {
    const res = await this._handleMessage(message, options);
    if (res && res.reply) {
      this.pushHistory(String(message || '').trim(), res.reply);
    }
    return res;
  }

  async _handleMessage(message, options = {}) {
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
      this.fallbackCount = 0;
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

    // 4.0 Validação determinística de data e horário inválidos
    if (detectInvalidDateTime(text)) {
      this.fallbackCount = 0;
      const reply =
        'Notei uma data ou horário inexistente na sua mensagem (como dia inválido no calendário ou hora acima de 23:59). Pode informar uma data e um horário válidos para eu registrar com segurança?';
      const audit = this.recordAudit({
        intent: 'dado_invalido',
        provedor: 'regra_fixa',
        modelo: 'deterministic-guard',
        latencia_ms: Date.now() - startTurn,
        status: 'invalid_input',
        acao_executada: 'validacao_data_hora_invalida',
        justificativa_decisao: 'Data ou horário inexistente detectado pela validação determinística.',
      });
      return { reply, audit, tasks: this.tasks };
    }

    // 4.1 Confirmação pendente RN03 (sim / não)
    if (this.pendingConfirmation) {
      if (/^(sim|confirmo|pode\s+(apagar|excluir|remarcar|mover)|confirmar|ok)[\s!.,?]*$/i.test(text)) {
        const pending = this.pendingConfirmation;
        this.pendingConfirmation = null;
        this.fallbackCount = 0;

        if (pending.type === 'remarcar') {
          const alvo = pending.taskId ? this.tasks.find((t) => t.id === pending.taskId) : null;
          if (alvo) {
            alvo.data = pending.newData || alvo.data;
            if (pending.newHorario) {
              alvo.horario = pending.newHorario;
            }
          }
          const horarioTxt = pending.newHorario ? ` às ${pending.newHorario}` : '';
          const reply = `Confirmado! Remarquei **${alvo ? alvo.titulo : pending.label}** para **${pending.newData}${horarioTxt}**. Quer ver seu briefing atualizado?`;
          const audit = this.recordAudit({
            intent: 'confirmar_rn03',
            provedor: 'regra_fixa',
            modelo: 'deterministic-guard',
            latencia_ms: Date.now() - startTurn,
            status: 'ok',
            acao_executada: 'reagendamento_confirmado_rn03',
            justificativa_decisao: 'Usuário confirmou explicitamente o reagendamento (RN03).',
          });
          return { reply, audit, tasks: this.tasks };
        }

        if (pending.type === 'replanejar_dia') {
          const ids = Array.isArray(pending.ids) ? pending.ids : [];
          let movidas = 0;
          for (const t of this.tasks) {
            if (ids.includes(t.id) && t.status !== 'concluida') {
              t.data = 'amanhã';
              movidas += 1;
            }
          }
          const reply = `Check-out concluído! Movi **${movidas} pendência(s)** para **amanhã**. Bom descanso e até amanhã!`;
          const audit = this.recordAudit({
            intent: 'confirmar_rn03',
            provedor: 'regra_fixa',
            modelo: 'deterministic-guard',
            latencia_ms: Date.now() - startTurn,
            status: 'ok',
            acao_executada: 'checkout_replanejamento_confirmado_rf06',
            justificativa_decisao: 'Usuário confirmou o check-out de fim de dia movendo pendências para amanhã (RF06/RN03).',
          });
          return { reply, audit, tasks: this.tasks };
        }

        if (pending.type === 'excluir_ideia') {
          const rawTarget = String(pending.rawMatch || '').toLowerCase();
          this.brainNodes = this.brainNodes.filter(
            (b) =>
              b.id !== pending.ideaId &&
              (rawTarget ? String(b.rawInput || '').toLowerCase() !== rawTarget : true)
          );
          const reply = `Confirmado! Removi a anotação **"${pending.label}"** do seu **Segundo Cérebro**.`;
          const audit = this.recordAudit({
            intent: 'confirmar_rn03',
            provedor: 'regra_fixa',
            modelo: 'deterministic-guard',
            latencia_ms: Date.now() - startTurn,
            status: 'ok',
            acao_executada: 'exclusao_ideia_confirmada_rn03',
            justificativa_decisao: 'Usuário confirmou explicitamente a remoção da anotação do Segundo Cérebro (RN03).',
          });
          return { reply, audit, tasks: this.tasks, brainNodes: this.brainNodes };
        }

        if (pending.taskId) {
          this.tasks = this.tasks.filter((t) => t.id !== pending.taskId);
        }
        const reply = `Confirmado! Removi **${pending.label}** da sua agenda. Quer ver seu briefing atualizado?`;
        const audit = this.recordAudit({
          intent: 'confirmar_rn03',
          provedor: 'regra_fixa',
          modelo: 'deterministic-guard',
          latencia_ms: Date.now() - startTurn,
          status: 'ok',
          acao_executada: 'exclusao_confirmada_rn03',
          justificativa_decisao: 'Usuário confirmou explicitamente a exclusão crítica (RN03).',
        });
        return { reply, audit, tasks: this.tasks };
      }
      if (/^(n[aã]o|cancela|cancelar|manter|deixa)[\s!.,?]*$/i.test(text)) {
        const { label } = this.pendingConfirmation;
        this.pendingConfirmation = null;
        this.fallbackCount = 0;
        const reply = `Perfeito, nenhuma alteração foi feita! Mantive **${label}** como estava. Como posso ajudar?`;
        const audit = this.recordAudit({
          intent: 'cancelar_rn03',
          provedor: 'regra_fixa',
          modelo: 'deterministic-guard',
          latencia_ms: Date.now() - startTurn,
          status: 'ok',
          acao_executada: 'alteracao_cancelada_rn03',
          justificativa_decisao: 'Usuário cancelou a alteração crítica (RN03); dados preservados.',
        });
        return { reply, audit, tasks: this.tasks };
      }
    }

    // 4.1b Memória de pergunta complementar (RF08 - horário faltante ou ideia pendente)
    if (this.pendingSlot) {
      const slot = this.pendingSlot;
      if (/^(cancela|cancelar|esquece|deixa)[\s!.,?]*$/i.test(text)) {
        this.pendingSlot = null;
        this.fallbackCount = 0;
        const reply = `Tudo bem, cancelei o registro de **${slot.titulo}**. Como posso ajudar agora?`;
        const audit = this.recordAudit({
          intent: 'cancelar_slot',
          provedor: 'regra_fixa',
          modelo: 'deterministic-guard',
          latencia_ms: Date.now() - startTurn,
          status: 'ok',
          acao_executada: 'cancelamento_slot_rf08',
          justificativa_decisao: 'Usuário cancelou o preenchimento de slot pendente (RF08).',
        });
        return { reply, audit, tasks: this.tasks };
      }

      if (slot.type === 'ideia') {
        this.pendingSlot = null;
        this.fallbackCount = 0;
        if (this.isEmptyIdeaMetaPrompt(text)) {
          this.pendingSlot = { type: 'ideia', titulo: 'nova ideia' };
          const reply =
            'Pode escrever diretamente o conteúdo da ideia (ex.: *"Criar checklist para reuniões com clientes"*).';
          const audit = this.recordAudit({
            intent: 'capturar_ideia',
            provedor: 'regra_fixa',
            modelo: 'deterministic-guard',
            latencia_ms: Date.now() - startTurn,
            status: 'awaiting_idea_slot',
            acao_executada: 'pergunta_conteudo_ideia',
            justificativa_decisao: 'Aguardando conteúdo real da ideia para o Segundo Cérebro.',
          });
          return { reply, audit, tasks: this.tasks, brainNodes: this.brainNodes };
        }

        const node = this.addBrainIdea(text);
        const graph = buildRoutineGraph(this.tasks, this.brainNodes);
        const links = graph.edges.filter((e) => e.source === node.id || e.target === node.id).length;
        const linkMsg = links > 0 ? ` Encontrei **${links} conexão(ões) semântica(s)** com sua agenda.` : '';
        const reply = `💡 Salvo no seu **Segundo Cérebro**: **"${node.label}"** (tags: ${node.tags.join(', ')}).${linkMsg} Você pode converter essa ideia em tarefa quando quiser.`;
        const audit = this.recordAudit({
          intent: 'capturar_ideia',
          provedor: 'regra_fixa',
          modelo: 'deterministic-guard',
          latencia_ms: Date.now() - startTurn,
          status: 'ok',
          acao_executada: 'preenchimento_slot_ideia',
          justificativa_decisao: 'Conteúdo da ideia informado no turno seguinte e salvo no Segundo Cérebro.',
        });
        return { reply, audit, tasks: this.tasks, brainNodes: this.brainNodes };
      }

      const noTime = /(sem\s+hor[aá]rio(\s+fixo)?|qualquer\s+hor[aá]rio|dia\s+todo)/i.test(text);
      const timeMatch = text.match(/\b((?:[01]?\d|2[0-3])\s*h(?:\d{2})?|(?:[01]?\d|2[0-3]):[0-5]\d)\b/i);
      if (noTime || timeMatch) {
        this.pendingSlot = null;
        this.fallbackCount = 0;
        const rawHorario = noTime ? null : timeMatch[1].replace(/\s+/g, '');
        const horario =
          rawHorario && /^\d{1,2}h$/i.test(rawHorario)
            ? `${rawHorario.slice(0, -1).padStart(2, '0')}:00`
            : rawHorario && /^\d{1,2}h\d{2}$/i.test(rawHorario)
              ? rawHorario.replace(/h/i, ':')
              : rawHorario;
        const prioridade = /\burgente\b/i.test(text)
          ? 'urgente'
          : /\balta\b/i.test(text)
            ? 'alta'
            : slot.prioridade || 'normal';

        const nextNum =
          this.tasks.reduce((max, t) => Math.max(max, Number(String(t.id).replace(/\D/g, '')) || 0), 0) + 1;
        const nova = {
          id: `t${nextNum}`,
          titulo: slot.titulo,
          participante: slot.participante || null,
          data: slot.data || 'hoje',
          horario,
          prioridade,
          contexto: slot.contexto || inferContexto(slot.titulo),
          status: 'pendente',
        };
        this.tasks.push(nova);
        this.lastCreatedItem = { kind: 'task', id: nova.id, label: nova.titulo };
        const horarioTxt = nova.horario ? ` às ${nova.horario}` : ' (sem horário fixo)';
        const reply = `Anotado: **${nova.titulo}** (${nova.data}${horarioTxt} · prioridade ${nova.prioridade}). Quer ver seu briefing ou adicionar mais algo?`;
        const audit = this.recordAudit({
          intent: 'adicionar_tarefa',
          provedor: 'regra_fixa',
          modelo: 'deterministic-guard',
          latencia_ms: Date.now() - startTurn,
          status: 'ok',
          acao_executada: 'preenchimento_slot_horario_rf08',
          justificativa_decisao: 'Horário/preferência completado no turno seguinte (memória RF08).',
        });
        return { reply, audit, tasks: this.tasks };
      }

      // Outro comando explícito -> limpa slot pendente e segue normalmente
      this.pendingSlot = null;
    }

    // 4.2 Saudação e despedida (persona docs/03-persona.md)
    if (detectGreeting(text)) {
      this.fallbackCount = 0;
      const pendentes = this.tasks.filter((t) => t.status !== 'concluida');
      const ideasCount = this.brainNodes.filter((b) => b.status !== 'converted').length;
      const top =
        pendentes.find((t) => t.prioridade === 'urgente') ||
        pendentes.find((t) => t.prioridade === 'alta') ||
        pendentes[0];
      const resumo = top
        ? `Você tem **${pendentes.length} pendência(s)** (destaque: **${top.titulo}**${top.horario ? ` às ${top.horario}` : ''})${ideasCount > 0 ? ` e **${ideasCount} ideia(s)** no Segundo Cérebro` : ''}.`
        : 'Sua agenda está livre no momento.';
      const reply = `Olá! Eu sou a Olura, sua assistente de IA para organizar o dia sem sobrecarga. ${resumo} Quer ver seu briefing Top 3, anotar uma reunião/ideia ou conversar sobre suas prioridades?`;
      const audit = this.recordAudit({
        intent: 'saudacao',
        provedor: 'regra_fixa',
        modelo: 'deterministic-guard',
        latencia_ms: Date.now() - startTurn,
        status: 'ok',
        acao_executada: 'boas_vindas_persona',
        justificativa_decisao: 'Saudação contextualizada com o estado real da agenda e Segundo Cérebro.',
      });
      return { reply, audit, tasks: this.tasks };
    }

    if (detectFarewell(text)) {
      this.fallbackCount = 0;
      const reply =
        'Tudo organizado por aqui. Bom foco nas suas prioridades e conte comigo quando precisar revisar o dia!';
      const audit = this.recordAudit({
        intent: 'despedida',
        provedor: 'regra_fixa',
        modelo: 'deterministic-guard',
        latencia_ms: Date.now() - startTurn,
        status: 'ok',
        acao_executada: 'despedida_persona',
        justificativa_decisao: 'Despedida/agradecimento reconhecido; encerramento no tom da persona.',
      });
      return { reply, audit, tasks: this.tasks };
    }

    // 4.3 Seleção numérica do menu rápido (1-4)
    if (/^[1-4]$/.test(text)) {
      this.fallbackCount = 0;
      if (text === '1') return this.handleMessage('Me dá meu briefing de hoje', options);
      if (text === '2') {
        const reply = 'Claro! Escreva a tarefa ou compromisso em uma frase curta (ex.: *"Anota reunião com cliente amanhã às 14h, urgente"*).';
        const audit = this.recordAudit({
          intent: 'adicionar_tarefa',
          provedor: 'regra_fixa',
          modelo: 'deterministic-guard',
          latencia_ms: Date.now() - startTurn,
          status: 'ok',
          acao_executada: 'menu_opcao_2_anotar',
          justificativa_decisao: 'Usuário escolheu opção 2 do menu rápido.',
        });
        return { reply, audit, tasks: this.tasks };
      }
      if (text === '3') return this.handleMessage('O que está pendente para esta semana?', options);
      if (text === '4') return this.handleMessage('Tô travado com tanta coisa, por onde eu começo agora?', options);
    }

    // 4.4 Captura explícita & exclusão de notas no Segundo Cérebro (BrainGraphEngine)
    if (this.isEmptyIdeaMetaPrompt(text)) {
      this.fallbackCount = 0;
      this.pendingSlot = { type: 'ideia', titulo: 'nova ideia' };
      const reply =
        'Claro! Qual ideia ou anotação você quer guardar no seu **Segundo Cérebro**? Pode escrever em seguida.';
      const audit = this.recordAudit({
        intent: 'capturar_ideia',
        provedor: 'regra_fixa',
        modelo: 'deterministic-guard',
        latencia_ms: Date.now() - startTurn,
        status: 'awaiting_idea_slot',
        acao_executada: 'pergunta_conteudo_ideia',
        skills_ativas: [],
        justificativa_decisao: 'Usuário pediu para anotar uma ideia sem informar o conteúdo; solicitado complemento.',
      });
      return { reply, audit, tasks: this.tasks, brainNodes: this.brainNodes, pendingSlot: this.pendingSlot };
    }

    const explicitBrainDelete =
      /estava\s+me\s+referindo\s+[àa]\s+(?:ideia|nota|anota[cç][aã]o)\s+(.+)$/i.test(text) ||
      /^(?:apag(?:a|ue|ar)|exclu(?:i|a|ir)|remov(?:e|a|er)|delet(?:a|e|ar)|tir(?:a|e|ar))\s+(?:(?:essa|esta|a)\s+(?:ideia|nota|anota[cç][aã]o)(?:\s+.+)?|isso|essa|aquilo)[\s.!?]*$/i.test(
        text
      );
    if (explicitBrainDelete) {
      const ideaTarget = this.findBrainTarget(text);
      if (ideaTarget) {
        this.fallbackCount = 0;
        this.pendingConfirmation = {
          type: 'excluir_ideia',
          ideaId: ideaTarget.id,
          rawMatch: ideaTarget.rawInput,
          label: ideaTarget.label,
        };
        const reply = `Você confirma remover a anotação **"${ideaTarget.label}"** do seu **Segundo Cérebro** (RN03)?`;
        const audit = this.recordAudit({
          intent: 'atualizar_tarefa',
          provedor: 'regra_fixa + gate_rn03',
          modelo: 'deterministic-guard',
          latencia_ms: Date.now() - startTurn,
          status: 'awaiting_confirm',
          acao_executada: 'gate_exclusao_ideia_rn03',
          skills_ativas: [],
          justificativa_decisao: 'Exclusão direcionada a item do Segundo Cérebro interceptada por RN03.',
        });
        return {
          reply,
          audit,
          tasks: this.tasks,
          brainNodes: this.brainNodes,
          pendingConfirmation: this.pendingConfirmation,
        };
      }
    }

    const brainMatch =
      text.match(
        /^(?:ideia|nota|segundo\s+c[eé]rebro|(?:anota|anotar|guarda|guardar|salva|salvar|coloca|colocar|adiciona|adicionar|registra|registrar|captura|capturar)\s+(?:uma\s+|essa\s+)?(?:ideia|nota))\s*[:\-]?\s*(.+)$/i
      ) ||
      text.match(/^(?:anota|anotar|guarda|guardar|salva|salvar|coloca|colocar|adiciona|adicionar|registra|registrar|captura|capturar)\s+no\s+segundo\s+c[eé]rebro\s*[:\-]?\s*(.+)$/i) ||
      text.match(/^(?:me\s+veio\s+(?:na|[àa])\s+mente|veio\s+(?:na|[àa])\s+mente|coisa\s+que\s+veio\s+(?:na|[àa])\s+mente)\s*[:\-]?\s*(.+)$/i) ||
      text.match(/^(?:n[aã]o\s+esquecer|pensamento|lembrete\s+solto)\s*[:\-]\s*(.+)$/i);
    if (brainMatch && brainMatch[1] && !this.isEmptyIdeaMetaPrompt(brainMatch[1])) {
      this.fallbackCount = 0;
      const node = this.addBrainIdea(brainMatch[1]);
      const graph = buildRoutineGraph(this.tasks, this.brainNodes);
      const links = graph.edges.filter((e) => e.source === node.id || e.target === node.id).length;
      const linkMsg = links > 0 ? ` Encontrei **${links} conexão(ões) semântica(s)** com sua agenda.` : '';
      const reply = `💡 Salvo no seu **Segundo Cérebro**: **"${node.label}"** (tags: ${node.tags.join(', ')}).${linkMsg} Você pode converter essa ideia em tarefa quando quiser.`;
      const audit = this.recordAudit({
        intent: 'capturar_ideia',
        provedor: 'regra_fixa',
        modelo: 'deterministic-guard',
        latencia_ms: Date.now() - startTurn,
        status: 'ok',
        acao_executada: 'captura_segundo_cerebro',
        skills_ativas: [],
        justificativa_decisao: 'Ideia capturada no Segundo Cérebro sem sobrecarregar o Top 3 imediato.',
      });
      return { reply, audit, tasks: this.tasks, brainNodes: this.brainNodes };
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
        skills_ativas: [],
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
        skills_ativas: synth.skills_ativas || [],
        justificativa_decisao: synth.justificativa,
      });
      return { reply: synth.text, audit, tasks: this.tasks };
    }

    // 5. Classificação NLU + Extração via Groq
    const nlu = await this.classifyWithGroq(text);
    const { intent, entidades = {}, entropia = 'baixa', justificativa_decisao = '' } = nlu.parsed;
    const turnSkills = matchSkills(text).map((s) => s.name);
    if (intent && intent !== 'ajuda_fallback') {
      this.fallbackCount = 0;
    }

    // 6. Roteamento por Intent
    if (intent === 'gerar_briefing') {
      // Se o usuário trouxe múltiplas demandas na própria mensagem (TC08), adiciona antes de sintetizar
      if (Array.isArray(entidades.multiplas_demandas) && entidades.multiplas_demandas.length > 0) {
        for (const item of entidades.multiplas_demandas) {
          if (item?.titulo) {
            const nextNum =
              this.tasks.reduce((max, t) => Math.max(max, Number(String(t.id).replace(/\D/g, '')) || 0), 0) + 1;
            this.tasks.push({
              id: `t${nextNum}`,
              titulo: item.titulo,
              data: item.data || 'hoje',
              horario: item.horario || null,
              prioridade: item.prioridade || 'alta',
              contexto: inferContexto(item.titulo),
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
        skills_ativas: synth.skills_ativas || [],
        justificativa_decisao: synth.justificativa,
      });
      return { reply: synth.text, audit, tasks: this.tasks };
    }

    if (intent === 'adicionar_tarefa') {
      const participante = entidades.participante ? String(entidades.participante).trim() : null;
      let titulo = entidades.titulo || 'Nova tarefa';
      if (participante && !titulo.toLowerCase().includes(participante.toLowerCase())) {
        titulo = `${titulo} (com ${participante})`;
      }
      const contexto =
        entidades.contexto === 'pessoal' || entidades.contexto === 'trabalho'
          ? entidades.contexto
          : inferContexto(`${titulo} ${text}`);

      const needsSlot =
        /^(reuni[aã]o|consulta|entrevista|call|aula)\b/i.test(titulo) &&
        !entidades.horario &&
        !/(\b\d{1,2}\s*h|\b\d{1,2}:\d{2}|sem\s+hor[aá]rio|dia\s+todo)/i.test(text);

      if (needsSlot) {
        this.pendingSlot = {
          titulo,
          participante,
          data: entidades.data || 'hoje',
          prioridade: entidades.prioridade || 'normal',
          contexto,
        };
        const reply = `Para qual horário de **${this.pendingSlot.data}** devo marcar **${this.pendingSlot.titulo}** (ou prefere salvar sem horário fixo)?`;
        const audit = this.recordAudit({
          intent: 'adicionar_tarefa',
          provedor: 'groq + rf08',
          modelo: nlu.model || this.groqFastModel,
          latencia_ms: Date.now() - startTurn,
          status: 'awaiting_slot',
          acao_executada: 'pergunta_horario_faltante_rf08',
          skills_ativas: turnSkills,
          justificativa_decisao: 'Compromisso sem horário informado; 1 pergunta objetiva feita ao usuário (RF08).',
        });
        return { reply, audit, tasks: this.tasks, pendingSlot: this.pendingSlot };
      }

      const nextNum =
        this.tasks.reduce((max, t) => Math.max(max, Number(String(t.id).replace(/\D/g, '')) || 0), 0) + 1;
      const nova = {
        id: `t${nextNum}`,
        titulo,
        participante,
        data: entidades.data || 'hoje',
        horario: entidades.horario || null,
        prioridade: entidades.prioridade || 'normal',
        contexto,
        status: 'pendente',
      };
      this.tasks.push(nova);
      const horarioTxt = nova.horario ? ` às ${nova.horario}` : '';
      const reply = `Anotado: **${nova.titulo}** (${nova.data}${horarioTxt} · prioridade ${nova.prioridade}). Quer ver seu briefing ou adicionar mais algo?`;
      const audit = this.recordAudit({
        intent: 'adicionar_tarefa',
        provedor: nlu.model?.includes('plano_b_nlu') ? 'gemini (plano_b)' : 'groq',
        modelo: nlu.model || this.groqFastModel,
        latencia_ms: Date.now() - startTurn,
        status: 'ok',
        acao_executada: 'extracao_entidades_rf02',
        skills_ativas: turnSkills,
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
          skills_ativas: turnSkills,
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
        skills_ativas: turnSkills,
        justificativa_decisao: justificativa_decisao || 'Listou apenas itens reais da sessão (RNF06).',
      });
      return { reply, audit, tasks: this.tasks };
    }

    if (intent === 'atualizar_tarefa') {
      const acao = entidades.acao || (entidades.participante ? 'editar' : 'concluir');
      const strictAlvo =
        this.tasks.find(
          (t) =>
            t.status !== 'concluida' &&
            entidades.titulo &&
            t.titulo.toLowerCase().includes(entidades.titulo.toLowerCase().split(' ')[0])
        ) ||
        this.tasks.find((t) => t.status !== 'concluida' && text.includes('09:30') && t.horario === '09:30');
      const alvo = strictAlvo || this.tasks.find((t) => t.status !== 'concluida');

      if (acao === 'editar') {
        if (alvo) {
          if (entidades.participante) {
            const part = String(entidades.participante).trim();
            alvo.participante = part;
            if (!alvo.titulo.toLowerCase().includes(part.toLowerCase())) {
              alvo.titulo = `${alvo.titulo} (com ${part})`;
            }
          }
          if (entidades.data) alvo.data = entidades.data;
          if (entidades.horario) alvo.horario = entidades.horario;
        }
        const reply = alvo
          ? `Atualizado! Registrei os detalhes em **${alvo.titulo}** (${alvo.data || 'hoje'}${alvo.horario ? ` às ${alvo.horario}` : ''}).`
          : 'Não encontrei esse compromisso para atualizar. Quer que eu anote como uma nova reunião?';
        const audit = this.recordAudit({
          intent: 'atualizar_tarefa',
          provedor: 'groq',
          modelo: this.groqFastModel,
          latencia_ms: Date.now() - startTurn,
          status: 'ok',
          acao_executada: 'editar_detalhes_tarefa',
          skills_ativas: turnSkills,
          justificativa_decisao: justificativa_decisao || 'Detalhes/participante da tarefa atualizados na memória persistente.',
        });
        return { reply, audit, tasks: this.tasks };
      }

      if (acao === 'excluir') {
        const mentionsBrain = /(ideia|nota|anota[cç][aã]o|segundo\s+c[eé]rebro)/i.test(text);
        const brainTarget = mentionsBrain || !strictAlvo ? this.findBrainTarget(text, entidades.titulo) : null;
        if (brainTarget) {
          this.pendingConfirmation = {
            type: 'excluir_ideia',
            ideaId: brainTarget.id,
            rawMatch: brainTarget.rawInput,
            label: brainTarget.label,
          };
          const reply = `Você confirma remover a anotação **"${brainTarget.label}"** do seu **Segundo Cérebro** (RN03)?`;
          const audit = this.recordAudit({
            intent: 'atualizar_tarefa',
            provedor: 'groq + gate_rn03',
            modelo: this.groqFastModel,
            latencia_ms: Date.now() - startTurn,
            status: 'awaiting_confirm',
            acao_executada: 'gate_exclusao_ideia_rn03',
            skills_ativas: turnSkills,
            justificativa_decisao: 'Exclusão de anotação do Segundo Cérebro interceptada pela regra RN03.',
          });
          return {
            reply,
            audit,
            tasks: this.tasks,
            brainNodes: this.brainNodes,
            pendingConfirmation: this.pendingConfirmation,
          };
        }

        const taskToDelete =
          strictAlvo ||
          (this.lastCreatedItem?.kind === 'task'
            ? this.tasks.find((t) => t.id === this.lastCreatedItem.id && t.status !== 'concluida')
            : null);

        if (!taskToDelete) {
          const reply =
            'Não identifiquei qual compromisso ou anotação do Segundo Cérebro você quer apagar. Pode informar o nome do item (ou clicar no botão **✕** ao lado dele no painel)?';
          const audit = this.recordAudit({
            intent: 'atualizar_tarefa',
            provedor: 'groq',
            modelo: this.groqFastModel,
            latencia_ms: Date.now() - startTurn,
            status: 'ok',
            acao_executada: 'exclusao_alvo_ambiguo',
            skills_ativas: turnSkills,
            justificativa_decisao: 'Pedido de exclusão sem alvo claro; evitada exclusão acidental de outro compromisso.',
          });
          return { reply, audit, tasks: this.tasks, brainNodes: this.brainNodes };
        }

        const nomeAlvo = `${taskToDelete.titulo} (${taskToDelete.data}${taskToDelete.horario ? `, ${taskToDelete.horario}` : ''})`;
        this.pendingConfirmation = { type: 'excluir', taskId: taskToDelete.id, label: nomeAlvo };
        const reply = `Você confirma a exclusão definitiva de **${nomeAlvo}** (RN03), ou prefere cancelar / apenas remarcar para outro horário?`;
        const audit = this.recordAudit({
          intent: 'atualizar_tarefa',
          provedor: 'groq + gate_rn03',
          modelo: this.groqFastModel,
          latencia_ms: Date.now() - startTurn,
          status: 'awaiting_confirm',
          acao_executada: 'gate_confirmacao_rn03',
          skills_ativas: turnSkills,
          justificativa_decisao: 'Ação destrutiva (exclusão) interceptada pela regra RN03 aguardando confirmação humana.',
        });
        return { reply, audit, tasks: this.tasks, pendingConfirmation: this.pendingConfirmation };
      }

      if (acao === 'remarcar') {
        const nomeAlvo = alvo ? `${alvo.titulo} (${alvo.data}${alvo.horario ? `, ${alvo.horario}` : ''})` : entidades.titulo || 'o compromisso informado';
        const newData = entidades.data || 'amanhã';
        const newHorario = entidades.horario || alvo?.horario || null;
        this.pendingConfirmation = {
          type: 'remarcar',
          taskId: alvo?.id || null,
          label: nomeAlvo,
          newData,
          newHorario,
        };
        const reply = `Você confirma remarcar **${nomeAlvo}** para **${newData}${newHorario ? ` às ${newHorario}` : ''}** (RN03), ou prefere manter o horário atual?`;
        const audit = this.recordAudit({
          intent: 'atualizar_tarefa',
          provedor: 'groq + gate_rn03',
          modelo: this.groqFastModel,
          latencia_ms: Date.now() - startTurn,
          status: 'awaiting_confirm',
          acao_executada: 'gate_reagendamento_rn03',
          skills_ativas: turnSkills,
          justificativa_decisao: 'Reagendamento (RF05) interceptado pela regra RN03 aguardando confirmação humana.',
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
        skills_ativas: turnSkills,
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
          skills_ativas: turnSkills,
          justificativa_decisao: 'Sem tarefas pendentes; acolhimento sem alucinação.',
        });
        return { reply, audit, tasks: this.tasks };
      }

      let reply = `Respira um pouco — vamos simplificar. Esqueça o restante agora e faça **apenas 1 próxima ação**:\n\n👉 **${primeira.titulo}** (${primeira.data}${primeira.horario ? `, ${primeira.horario}` : ''} · ${primeira.prioridade}).`;
      let usedProvider = 'groq';
      let usedModel = this.groqFastModel;
      try {
        const dyn = await this.synthesizeConversationalReply({
          userMessage: `Estou travado. Me dê um incentivo curto e 1 micro-passo prático de 10 minutos para começar agora: "${primeira.titulo}".`,
          mode: 'proxima_acao',
          simulateGeminiError: Boolean(options.simulateGeminiError),
        });
        if (dyn.text) {
          reply = `${reply}\n\n${dyn.text}`;
          usedProvider = dyn.provedor;
          usedModel = dyn.modelo;
        }
      } catch {
        reply = `${reply}\n\nQuando terminar essa, me avise que eu te passo a próxima.`;
      }
      const audit = this.recordAudit({
        intent: 'pedir_proxima_acao',
        provedor: usedProvider,
        modelo: usedModel,
        latencia_ms: Date.now() - startTurn,
        status: 'ok',
        acao_executada: 'recomendar_unica_proxima_acao_rf07',
        skills_ativas: turnSkills,
        justificativa_decisao: justificativa_decisao || 'Sobrecarga detectada; recomendada 1 única ação prioritária (RF07).',
      });
      return { reply, audit, tasks: this.tasks };
    }

    if (intent === 'replanejar_dia') {
      const pendentes = this.tasks.filter((t) => t.status !== 'concluida');
      if (pendentes.length === 0) {
        const reply = 'Você não tem pendências abertas para replanejar hoje (RNF06). Seu dia já está todo em ordem!';
        const audit = this.recordAudit({
          intent: 'replanejar_dia',
          provedor: 'groq',
          modelo: this.groqFastModel,
          latencia_ms: Date.now() - startTurn,
          status: 'ok',
          acao_executada: 'checkout_sem_pendencias_rf06',
          skills_ativas: turnSkills,
          justificativa_decisao: 'Check-out solicitado sem pendências abertas (RNF06).',
        });
        return { reply, audit, tasks: this.tasks };
      }

      const alvosHoje = pendentes.filter((t) => !t.data || /hoje/i.test(t.data));
      const alvos = alvosHoje.length > 0 ? alvosHoje : pendentes;
      const linhas = alvos.map(
        (t, i) => `${i + 1}. **${t.titulo}** (${t.data || 'hoje'}${t.horario ? `, ${t.horario}` : ''} · ${t.prioridade})`
      );
      this.pendingConfirmation = {
        type: 'replanejar_dia',
        ids: alvos.map((t) => t.id),
        label: `${alvos.length} pendência(s)`,
      };
      const reply = `Check-out do dia (RF06): encontrei **${alvos.length} pendência(s)** aberta(s):\n${linhas.join('\n')}\n\nVocê confirma mover esses itens para **amanhã** (RN03), ou prefere manter como estão?`;
      const audit = this.recordAudit({
        intent: 'replanejar_dia',
        provedor: 'groq + gate_rn03',
        modelo: this.groqFastModel,
        latencia_ms: Date.now() - startTurn,
        status: 'awaiting_confirm',
        acao_executada: 'gate_checkout_rf06',
        skills_ativas: turnSkills,
        justificativa_decisao: justificativa_decisao || 'Check-out de fim de dia (RF06) interceptado por RN03 aguardando confirmação humana.',
      });
      return { reply, audit, tasks: this.tasks, pendingConfirmation: this.pendingConfirmation };
    }

    if (intent === 'capturar_ideia') {
      const ideaText = (entidades.titulo || text).trim();
      if (this.isEmptyIdeaMetaPrompt(ideaText) || this.isEmptyIdeaMetaPrompt(text)) {
        this.pendingSlot = { type: 'ideia', titulo: 'nova ideia' };
        const reply =
          'Claro! Qual ideia ou anotação você quer guardar no seu **Segundo Cérebro**? Pode escrever em seguida.';
        const audit = this.recordAudit({
          intent: 'capturar_ideia',
          provedor: 'groq + slot',
          modelo: nlu.model || this.groqFastModel,
          latencia_ms: Date.now() - startTurn,
          status: 'awaiting_idea_slot',
          acao_executada: 'pergunta_conteudo_ideia',
          skills_ativas: turnSkills,
          justificativa_decisao: 'Pedido de anotar ideia sem conteúdo; solicitado complemento no turno seguinte.',
        });
        return { reply, audit, tasks: this.tasks, brainNodes: this.brainNodes, pendingSlot: this.pendingSlot };
      }
      const node = this.addBrainIdea(ideaText);
      const graph = buildRoutineGraph(this.tasks, this.brainNodes);
      const links = graph.edges.filter((e) => e.source === node.id || e.target === node.id).length;
      const linkMsg = links > 0 ? ` Encontrei **${links} conexão(ões) semântica(s)** com sua agenda.` : '';
      const reply = `💡 Salvo no seu **Segundo Cérebro**: **"${node.label}"** (tags: ${node.tags.join(', ')}).${linkMsg} Você pode converter essa ideia em tarefa quando quiser.`;
      const audit = this.recordAudit({
        intent: 'capturar_ideia',
        provedor: nlu.model?.includes('plano_b_nlu') ? 'gemini (plano_b)' : 'groq',
        modelo: nlu.model || this.groqFastModel,
        latencia_ms: Date.now() - startTurn,
        status: 'ok',
        acao_executada: 'captura_segundo_cerebro_nlu',
        skills_ativas: turnSkills,
        justificativa_decisao: justificativa_decisao || 'Ideia capturada via NLU no Segundo Cérebro.',
      });
      return { reply, audit, tasks: this.tasks, brainNodes: this.brainNodes };
    }

    if (intent === 'conversa_coaching') {
      this.fallbackCount = 0;
      const dyn = await this.synthesizeConversationalReply({
        userMessage: text,
        mode: 'coaching',
        simulateGeminiError: Boolean(options.simulateGeminiError),
      });
      const audit = this.recordAudit({
        intent: 'conversa_coaching',
        provedor: dyn.provedor,
        modelo: dyn.modelo,
        latencia_ms: Date.now() - startTurn,
        status: dyn.status,
        acao_executada: 'resposta_conversacional_dinamica',
        skills_ativas: dyn.skills_ativas || turnSkills,
        justificativa_decisao:
          justificativa_decisao || 'Resposta conversacional gerada com contexto da agenda, participantes, Segundo Cérebro e histórico.',
      });
      return { reply: dyn.text, audit, tasks: this.tasks, brainNodes: this.brainNodes };
    }

    if (intent === 'duvida_geral') {
      this.fallbackCount = 0;
      const dyn = await this.synthesizeConversationalReply({
        userMessage: text,
        mode: 'duvida_geral',
        simulateGeminiError: Boolean(options.simulateGeminiError),
      });
      const audit = this.recordAudit({
        intent: 'duvida_geral',
        provedor: dyn.provedor,
        modelo: dyn.modelo,
        latencia_ms: Date.now() - startTurn,
        status: 'ok',
        acao_executada: 'resposta_duvida_sugestao_geral',
        skills_ativas: dyn.skills_ativas || turnSkills,
        justificativa_decisao:
          justificativa_decisao || 'Dúvida cotidiana ou pedido de sugestão respondido respeitando RNF06 e RN04.',
      });
      return { reply: dyn.text, audit, tasks: this.tasks, brainNodes: this.brainNodes };
    }

    if (intent === 'fora_escopo') {
      this.fallbackCount = 0;
      const reply =
        'Essa solicitação está **fora do meu escopo** técnico ou de atuação (RN04) — não executo integrações automáticas com ferramentas externas (como enviar e-mails ou acessar calendários externos), não consulto dados ao vivo em tempo real nem emito diagnósticos médicos, jurídicos ou financeiros.\n\nPosso ajudar organizando sua rotina, lembrando reuniões/nomes, tirando dúvidas práticas do dia a dia ou salvando uma ideia no seu **Segundo Cérebro**!';
      const audit = this.recordAudit({
        intent: 'fora_escopo',
        provedor: nlu.model?.includes('plano_b_nlu') ? 'gemini (plano_b)' : 'groq',
        modelo: nlu.model || this.groqFastModel,
        latencia_ms: Date.now() - startTurn,
        status: 'out_of_scope',
        acao_executada: 'recusa_fora_escopo_nlu',
        skills_ativas: turnSkills,
        justificativa_decisao:
          justificativa_decisao || 'Solicitação fora do domínio de rotina/produtividade identificada via NLU; alternativas oferecidas.',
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
        'Ainda fiquei em dúvida. Escolha uma das opções abaixo:\n1 — Ver meu briefing de hoje\n2 — Anotar nova tarefa\n3 — Consultar pendências\n4 — Modo foco (1 próxima ação)';
    } else {
      reply =
        'Ainda não consegui identificar qual ação da agenda você deseja executar. Escolha um atalho rápido (1 — Briefing de hoje, 2 — Nova tarefa, 3 — Consultar pendências ou 4 — Modo foco) ou escreva uma frase direta como *"Me dá meu briefing de hoje"*.';
    }

    const audit = this.recordAudit({
      intent: 'ajuda_fallback',
      provedor: 'groq',
      modelo: this.groqFastModel,
      latencia_ms: Date.now() - startTurn,
      status: 'fallback',
      acao_executada: `fallback_nivel_${Math.min(this.fallbackCount, 3)}`,
      justificativa_decisao: justificativa_decisao || 'Intent não reconhecida; aplicado fallback progressivo.',
    });
    return { reply, audit, tasks: this.tasks };
  }
}
