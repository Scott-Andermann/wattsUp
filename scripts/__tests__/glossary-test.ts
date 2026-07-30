import { readFileSync, existsSync } from "fs";
import { join } from "path";

import {
  extractGlossaryBlock,
  isExported,
  parseGlossaryAnchors,
  verifyAnchors,
} from "@/scripts/glossary";

const REPO_ROOT = join(__dirname, "..", "..");

describe("extractGlossaryBlock", () => {
  it("returns the text between the markers", () => {
    const md = "intro\n<!-- glossary:start -->\nbody\n<!-- glossary:end -->\nrest";
    expect(extractGlossaryBlock(md)).toContain("body");
    expect(extractGlossaryBlock(md)).not.toContain("intro");
  });

  it("returns null when the markers are missing", () => {
    expect(extractGlossaryBlock("no markers here")).toBeNull();
  });
});

describe("parseGlossaryAnchors", () => {
  it("pairs each term with its file and symbol", () => {
    const md = [
      "<!-- glossary:start -->",
      "- **crack** — rider fades. `game/crackDetector.ts#hasLatched`",
      "- **match** — a unit of burn. `game/effortBudget.ts#toMatches`",
      "<!-- glossary:end -->",
    ].join("\n");

    expect(parseGlossaryAnchors(md)).toEqual([
      { term: "crack", file: "game/crackDetector.ts", symbol: "hasLatched" },
      { term: "match", file: "game/effortBudget.ts", symbol: "toMatches" },
    ]);
  });

  it("ignores anchors outside the glossary block", () => {
    const md = "`game/elsewhere.ts#nope`\n<!-- glossary:start -->\n<!-- glossary:end -->";
    expect(parseGlossaryAnchors(md)).toEqual([]);
  });

  it("returns nothing when there is no block", () => {
    expect(parseGlossaryAnchors("`game/a.ts#b`")).toEqual([]);
  });
});

describe("isExported", () => {
  it.each([
    ["export function hasLatched(", "hasLatched"],
    ["export const SIM_CRR = 0.004;", "SIM_CRR"],
    ["export interface Stage {", "Stage"],
    ["export type Zone =", "Zone"],
    ["export async function load() {", "load"],
    ["export { toMatches, initBudget };", "toMatches"],
  ])("accepts %s", (source, symbol) => {
    expect(isExported(source, symbol)).toBe(true);
  });

  it.each([
    ["function hasLatched(", "hasLatched"],
    ["export const SIM_CRR_EXTRA = 1;", "SIM_CRR"],
    ["// export const Zone = 1", "Zone"],
  ])("rejects %s", (source, symbol) => {
    expect(isExported(source, symbol)).toBe(false);
  });
});

describe("verifyAnchors", () => {
  const anchor = { term: "crack", file: "game/crackDetector.ts", symbol: "hasLatched" };

  it("reports nothing when the symbol is exported", () => {
    expect(verifyAnchors([anchor], () => "export function hasLatched() {}")).toEqual([]);
  });

  it("reports a missing file", () => {
    const problems = verifyAnchors([anchor], () => null);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("game/crackDetector.ts");
  });

  it("reports a renamed or deleted symbol", () => {
    const problems = verifyAnchors([anchor], () => "export function hasCracked() {}");
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("hasLatched");
  });
});

describe("the CLAUDE.md glossary", () => {
  const markdown = readFileSync(join(REPO_ROOT, "CLAUDE.md"), "utf8");

  it("has a delimited glossary block", () => {
    expect(extractGlossaryBlock(markdown)).not.toBeNull();
  });

  it("anchors every term to a file and symbol", () => {
    const anchors = parseGlossaryAnchors(markdown);
    expect(anchors.length).toBeGreaterThan(5);

    const block = extractGlossaryBlock(markdown) ?? "";
    const terms = block.match(/^-\s+\*\*/gm) ?? [];
    expect(anchors).toHaveLength(terms.length);
  });

  it("resolves every anchor against the current source", () => {
    const problems = verifyAnchors(parseGlossaryAnchors(markdown), (file) => {
      const path = join(REPO_ROOT, file);
      return existsSync(path) ? readFileSync(path, "utf8") : null;
    });

    expect(problems).toEqual([]);
  });
});
