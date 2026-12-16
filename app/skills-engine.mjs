/**
 * Motor de Skills Modulares da Olura (inspirado em MiahSkillsEngine)
 * Carrega diretrizes em app/skills/<nome>/SKILL.md e ativa automaticamente por gatilhos.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILLS_DIR = path.join(__dirname, 'skills');

function parseSkillFile(folderName, filePath) {
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    const lines = content.split(/\r?\n/);
    let title = folderName;
    const triggers = [folderName.toLowerCase()];

    for (const line of lines) {
      if (line.startsWith('# ')) {
        title = line.slice(2).trim();
      } else if (/^(?:gatilhos|triggers)\s*:/i.test(line)) {
        const raw = line.split(':').slice(1).join(':');
        for (const item of raw.split(',')) {
          const clean = item.trim().toLowerCase();
          if (clean && !triggers.includes(clean)) {
            triggers.push(clean);
          }
        }
      }
    }

    return {
      name: folderName,
      title,
      triggers,
      instructions: content.trim(),
      filePath,
    };
  } catch {
    return null;
  }
}

export function loadSkills(skillsDir = SKILLS_DIR) {
  const skills = [];
  if (!fs.existsSync(skillsDir)) return skills;

  const entries = fs.readdirSync(skillsDir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const mdPath = path.join(skillsDir, entry.name, 'SKILL.md');
    if (!fs.existsSync(mdPath)) continue;
    const parsed = parseSkillFile(entry.name, mdPath);
    if (parsed) skills.push(parsed);
  }
  return skills;
}

const CACHED_SKILLS = loadSkills();

export function matchSkills(text, tasks = []) {
  const pendingTitles = Array.isArray(tasks)
    ? tasks.filter((t) => t.status !== 'concluida').map((t) => t.titulo || '')
    : [];
  const query = [text || '', ...pendingTitles].join(' ').toLowerCase();

  return CACHED_SKILLS.filter((skill) =>
    skill.triggers.some((trigger) => query.includes(trigger))
  );
}

export function formatSkillsPrompt(matchedSkills = []) {
  if (!Array.isArray(matchedSkills) || matchedSkills.length === 0) return '';
  const blocks = matchedSkills.map(
    (s) => `[Skill: ${s.name} — ${s.title}]\n${s.instructions}`
  );
  return `\n=== SKILLS DE QUALIDADE ATIVADAS ===\n${blocks.join('\n\n')}\n====================================`;
}
