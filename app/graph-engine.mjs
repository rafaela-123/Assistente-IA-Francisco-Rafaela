/**
 * Motor de Grafo Semântico de Rotina da Olura (inspirado em GraphContextEngine & BrainGraphEngine)
 * Conecta Foco Diário, Top 3, Fila Secundária e Ideias do Segundo Cérebro sem dependências externas.
 */

const STOPWORDS = new Set([
  'para', 'hoje', 'amanha', 'esta', 'este', 'essa', 'esse', 'semana', 'sobre',
  'como', 'mais', 'muito', 'muita', 'entre', 'antes', 'depois', 'quero', 'preciso',
  'minha', 'meu', 'seus', 'suas', 'isso', 'pelo', 'pela', 'aqui', 'ideia', 'nota',
  'anota', 'marca', 'fazer', 'tudo', 'nada', 'coisa', 'coisas', 'agora', 'onde',
  'qual', 'quais', 'quem', 'porque', 'sobre', 'nosso', 'nossa',
]);

function normalizeText(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function extractTokens(value) {
  const words = normalizeText(value)
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOPWORDS.has(w));
  return new Set(words);
}

function priorityWeight(p) {
  if (p === 'urgente') return 0;
  if (p === 'alta') return 1;
  return 2;
}

export function buildRoutineGraph(tasks = [], brainNodes = []) {
  const safeTasks = Array.isArray(tasks) ? tasks : [];
  const safeIdeas = (Array.isArray(brainNodes) ? brainNodes : []).filter(
    (b) => b.status !== 'converted'
  );

  const nodes = [
    {
      id: 'hub-foco',
      label: 'Foco Diário',
      kind: 'hub',
      group: 'hub',
    },
  ];
  const edges = [];

  const pendentes = safeTasks
    .filter((t) => t.status !== 'concluida')
    .slice()
    .sort((a, b) => priorityWeight(a.prioridade) - priorityWeight(b.prioridade));
  const concluidas = safeTasks.filter((t) => t.status === 'concluida');

  pendentes.forEach((t, idx) => {
    const kind = idx < 3 ? 'top3' : 'queue';
    nodes.push({
      id: t.id,
      label: t.titulo,
      kind,
      prioridade: t.prioridade || 'normal',
      contexto: t.contexto || 'trabalho',
      data: t.data || 'hoje',
      horario: t.horario || null,
    });
    edges.push({
      id: `edge-hub-${t.id}`,
      source: 'hub-foco',
      target: t.id,
      label: idx < 3 ? 'TOP_PRIORITY' : 'SECONDARY_QUEUE',
    });
  });

  concluidas.forEach((t) => {
    nodes.push({
      id: t.id,
      label: t.titulo,
      kind: 'done',
      prioridade: t.prioridade || 'normal',
      contexto: t.contexto || 'trabalho',
      data: t.data || 'hoje',
      horario: t.horario || null,
    });
  });

  safeIdeas.forEach((idea) => {
    nodes.push({
      id: idea.id,
      label: idea.label,
      rawInput: idea.rawInput,
      kind: 'idea',
      tags: Array.isArray(idea.tags) ? idea.tags : [],
      viabilityScore: Number(idea.viabilityScore ?? 80),
    });
  });

  // Conexões semânticas entre tarefas
  const taskTokens = new Map();
  for (const t of safeTasks) {
    taskTokens.set(t.id, extractTokens(t.titulo));
  }

  for (let i = 0; i < safeTasks.length; i++) {
    for (let j = i + 1; j < safeTasks.length; j++) {
      const a = safeTasks[i];
      const b = safeTasks[j];
      const setA = taskTokens.get(a.id);
      const setB = taskTokens.get(b.id);
      const sharedToken = [...setA].some((tok) => setB.has(tok));
      const samePersonal = a.contexto === 'pessoal' && b.contexto === 'pessoal';
      if (sharedToken || samePersonal) {
        edges.push({
          id: `edge-rel-${a.id}-${b.id}`,
          source: a.id,
          target: b.id,
          label: 'RELATED_TO',
        });
      }
    }
  }

  // Conexões semânticas entre ideias do Segundo Cérebro e tarefas
  for (const idea of safeIdeas) {
    const ideaText = `${idea.rawInput || idea.label || ''} ${(idea.tags || []).join(' ')}`;
    const ideaTokens = extractTokens(ideaText);
    for (const t of safeTasks) {
      const tTokens = taskTokens.get(t.id);
      const shared = [...ideaTokens].some((tok) => tTokens.has(tok));
      if (shared) {
        edges.push({
          id: `edge-ins-${idea.id}-${t.id}`,
          source: idea.id,
          target: t.id,
          label: 'INSPIRES_TASK',
        });
      }
    }
  }

  return {
    nodes,
    edges,
    stats: {
      totalNodes: nodes.length,
      totalEdges: edges.length,
      activeFocusCount: Math.min(pendentes.length, 3),
      queueCount: Math.max(0, pendentes.length - 3),
      ideasCount: safeIdeas.length,
    },
  };
}

export function formatGraphContextPrompt(tasks = [], brainNodes = []) {
  const graph = buildRoutineGraph(tasks, brainNodes);
  const semanticEdges = graph.edges.filter(
    (e) => e.label === 'RELATED_TO' || e.label === 'INSPIRES_TASK'
  );
  const activeIdeas = graph.nodes.filter((n) => n.kind === 'idea');

  if (semanticEdges.length === 0 && activeIdeas.length === 0) return '';

  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  const lines = ['=== GRAFO SEMÂNTICO & SEGUNDO CÉREBRO ==='];

  if (activeIdeas.length > 0) {
    const ideaLabels = activeIdeas.slice(0, 3).map((n) => `"${n.label}"`).join(', ');
    lines.push(`Ideias guardadas (não são tarefas obrigatórias): ${ideaLabels}`);
  }
  for (const edge of semanticEdges.slice(0, 4)) {
    const src = nodeMap.get(edge.source)?.label || edge.source;
    const tgt = nodeMap.get(edge.target)?.label || edge.target;
    lines.push(`Conexão (${edge.label}): "${src}" <-> "${tgt}"`);
  }
  lines.push('Nota: NUNCA transforme ideias em tarefas inventadas (RNF06); apenas mencione conexões úteis se relevante.');

  return `\n${lines.slice(0, 8).join('\n')}`;
}
