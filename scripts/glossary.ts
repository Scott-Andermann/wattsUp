/**
 * Keeps the CLAUDE.md glossary honest.
 *
 * Every glossary entry cites the module and symbol it describes, e.g.
 * `game/crackDetector.ts#hasLatched`. This verifies those citations still
 * resolve, so a rename or deletion breaks the test rather than silently
 * rotting the docs. Semantic drift — the name surviving while the meaning
 * moves — is not detectable here and stays a human read.
 *
 * Pure apart from the injected reader, so it is testable without touching disk.
 */

export interface GlossaryAnchor {
  term: string;
  file: string;
  symbol: string;
}

const BLOCK = /<!--\s*glossary:start\s*-->([\s\S]*?)<!--\s*glossary:end\s*-->/;
const ENTRY = /^-\s+\*\*(.+?)\*\*[\s\S]*?`([\w./-]+\.tsx?)#([A-Za-z_$][\w$]*)`/gm;

/** The glossary body, or null when the markers are absent. */
export function extractGlossaryBlock(markdown: string): string | null {
  return BLOCK.exec(markdown)?.[1] ?? null;
}

export function parseGlossaryAnchors(markdown: string): GlossaryAnchor[] {
  const block = extractGlossaryBlock(markdown);
  if (block === null) return [];

  const anchors: GlossaryAnchor[] = [];
  for (const [, term, file, symbol] of block.matchAll(ENTRY)) {
    anchors.push({ term, file, symbol });
  }
  return anchors;
}

/**
 * Whether `symbol` is exported from `source`. Deliberately syntactic: a real
 * parse would be more correct but would pull a TS dependency into a hook that
 * has to stay fast.
 */
export function isExported(source: string, symbol: string): boolean {
  const name = symbol.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const declaration = new RegExp(
    `^\\s*export\\s+(?:default\\s+)?(?:async\\s+)?(?:function|const|let|var|class|interface|type|enum)\\s+${name}\\b`,
    "m"
  );
  const reExport = new RegExp(`^\\s*export\\s*{[^}]*\\b${name}\\b[^}]*}`, "m");

  return declaration.test(source) || reExport.test(source);
}

/** One human-readable problem per broken anchor. Empty means the glossary is clean. */
export function verifyAnchors(
  anchors: GlossaryAnchor[],
  read: (file: string) => string | null
): string[] {
  const problems: string[] = [];

  for (const { term, file, symbol } of anchors) {
    const source = read(file);

    if (source === null) {
      problems.push(`"${term}" cites ${file}, which no longer exists.`);
      continue;
    }
    if (!isExported(source, symbol)) {
      problems.push(`"${term}" cites ${file}#${symbol}, which ${file} no longer exports.`);
    }
  }

  return problems;
}
