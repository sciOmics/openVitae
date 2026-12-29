import type { Block, OutlineEntry, Technique, TechniqueKind, TechniqueLevel } from "../api/client";

export const KINDS: { value: TechniqueKind; label: string }[] = [
  { value: "position", label: "Position" },
  { value: "submission", label: "Submission" },
  { value: "sweep", label: "Sweep" },
  { value: "escape", label: "Escape" },
  { value: "pass", label: "Guard pass" },
  { value: "takedown", label: "Takedown" },
  { value: "transition", label: "Transition" },
  { value: "control", label: "Control" },
  { value: "defense", label: "Defense" },
  { value: "drill", label: "Drill" },
  { value: "movement", label: "Movement" },
  { value: "other", label: "Other" },
];

export const LEVELS: { value: TechniqueLevel; label: string; color: string }[] = [
  { value: "basic", label: "Basic", color: "teal" },
  { value: "intermediate", label: "Intermediate", color: "blue" },
  { value: "advanced", label: "Advanced", color: "grape" },
];

export const BLOCKS: { value: Block; label: string }[] = [
  { value: "warmup", label: "Warm-up" },
  { value: "drill", label: "Drill" },
  { value: "technique", label: "Technique" },
  { value: "positional", label: "Positional sparring" },
  { value: "rolling", label: "Rolling" },
  { value: "other", label: "Other" },
];

export function kindLabel(kind: TechniqueKind | null | undefined): string | null {
  return KINDS.find((k) => k.value === kind)?.label ?? null;
}

export function levelOf(level: TechniqueLevel | null | undefined) {
  return LEVELS.find((l) => l.value === level) ?? null;
}

export function blockLabel(block: Block): string {
  return BLOCKS.find((b) => b.value === block)?.label ?? block;
}

/** Entries under each parent (null: the top), in their order. */
export function childrenOf(techniques: Technique[]): Map<string | null, Technique[]> {
  const ids = new Set(techniques.map((t) => t.id));
  const map = new Map<string | null, Technique[]>();
  for (const technique of techniques) {
    const parent = technique.parent_id && ids.has(technique.parent_id) ? technique.parent_id : null;
    map.set(parent, [...(map.get(parent) ?? []), technique]);
  }
  for (const list of map.values()) list.sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
  return map;
}

/** "Standing wrestling › Collar tie": the entries above it, top first. */
export function pathOf(technique: Technique, byId: Map<string, Technique>): string[] {
  const path: string[] = [];
  let parent = technique.parent_id ? byId.get(technique.parent_id) : undefined;
  while (parent && path.length < 20) {
    path.unshift(parent.name);
    parent = parent.parent_id ? byId.get(parent.parent_id) : undefined;
  }
  return path;
}

/** Entries as a flat list in outline order, each with its depth: for pickers. */
export function flatten(techniques: Technique[]): { technique: Technique; depth: number }[] {
  const children = childrenOf(techniques);
  const out: { technique: Technique; depth: number }[] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const technique of children.get(parent) ?? []) {
      out.push({ technique, depth });
      walk(technique.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

/** The ids of an entry and everything beneath it. */
export function subtree(id: string, techniques: Technique[]): Set<string> {
  const children = childrenOf(techniques);
  const ids = new Set<string>();
  const walk = (current: string) => {
    ids.add(current);
    for (const child of children.get(current) ?? []) walk(child.id);
  };
  walk(id);
  return ids;
}

/** Text with its links split out, so they can be shown as links. */
export function splitLinks(text: string): { text: string; url?: string }[] {
  const parts: { text: string; url?: string }[] = [];
  let last = 0;
  for (const match of text.matchAll(/https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"]/g)) {
    if (match.index > last) parts.push({ text: text.slice(last, match.index) });
    parts.push({ text: match[0], url: match[0] });
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

/** Links typed one to a line, as the API takes them. */
export function readLinks(text: string): string[] {
  return [...new Set(text.split(/\s+/).filter((part) => /^https?:\/\/\S+$/.test(part)))].slice(0, 20);
}

/** A YouTube video's id, for its thumbnail. */
export function youtubeId(url: string): string | null {
  const match =
    /youtube\.com\/(?:shorts\/|watch\?(?:.*&)?v=|embed\/)([\w-]{11})/.exec(url) ?? /youtu\.be\/([\w-]{11})/.exec(url);
  return match ? match[1] : null;
}

// --- Reading pasted notes ----------------------------------------------------------------------

const BULLET = /^(?:[-*•·–]+|\d+[.)])\s*/;
const LEVEL_TAG = /\[(basic|intermediate|advanced)\]/i;
const URL_LINE = /^https?:\/\/\S+$/;

type Line = { indent: number; text: string; blank: boolean };

function readLines(text: string): Line[] {
  return text.split(/\r?\n/).map((raw) => {
    const leading = /^[\t ]*/.exec(raw)![0];
    const indent = [...leading].reduce((n, c) => n + (c === "\t" ? 4 : 1), 0);
    return { indent, text: raw.trim().replace(BULLET, "").trim(), blank: raw.trim() === "" };
  });
}

function words(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

type Draft = OutlineEntry & { children: Draft[]; links: string[] };
type Frame = { indent: number; heading: boolean; entry: Draft | null; scopeLevel: TechniqueLevel | null };

/** A library written as an outline, the way notes are kept:
 *
 * - a line ending in ":" is a heading ("Side Control Top:"), and the lines after it go under it;
 *   indenting nests further, and without indents headings are side by side;
 * - "Name: a few words of description" keeps the description as the entry's notes, while a short
 *   tail stays in the name ("Defense: Head Push");
 * - [BASIC], [INTERMEDIATE] or [ADVANCED] sets the level, on a line of its own for everything
 *   under the heading above it;
 * - a link on its own line goes with the entry above it;
 * - bullets, numbers and stray "*" are dropped, and a name repeated under the same heading is
 *   kept once.
 */
export function parseOutline(text: string): { entries: OutlineEntry[]; count: number } {
  const root: Draft[] = [];
  const stack: Frame[] = [{ indent: -1, heading: true, entry: null, scopeLevel: null }];
  let last: Draft | null = null;
  let count = 0;

  const siblingsOf = (frame: Frame) => (frame.entry ? frame.entry.children : root);
  const inherited = () => {
    for (let i = stack.length - 1; i >= 0; i--) if (stack[i].scopeLevel) return stack[i].scopeLevel;
    return null;
  };
  const place = (name: string, frame: Frame, fields: Partial<Draft>): Draft => {
    const siblings = siblingsOf(frame);
    const existing = siblings.find((s) => s.name.toLowerCase() === name.toLowerCase());
    if (existing) return existing;
    const entry: Draft = { name, children: [], links: [], ...fields };
    siblings.push(entry);
    count += 1;
    return entry;
  };

  for (const line of readLines(text)) {
    if (line.blank || !line.text) continue;
    let content = line.text;
    const tag = LEVEL_TAG.exec(content);
    const level = tag ? (tag[1].toLowerCase() as TechniqueLevel) : null;
    if (tag) content = content.replace(LEVEL_TAG, "").replace(/\s+/g, " ").trim();
    content = content.replace(/^\*+\s*/, "");
    if (!content) {
      const scope = [...stack].reverse().find((frame) => frame.heading);
      if (level && scope) scope.scopeLevel = level;
      continue;
    }
    if (URL_LINE.test(content)) {
      if (last && !last.links.includes(content) && last.links.length < 20) last.links.push(content);
      continue;
    }
    const heading = content.endsWith(":");
    if (heading) {
      const name = content.slice(0, -1).trim();
      while (stack.length > 1 && stack[stack.length - 1].indent >= line.indent) stack.pop();
      const entry = place(name.slice(0, 200), stack[stack.length - 1], { level: level ?? inherited() });
      stack.push({ indent: line.indent, heading: true, entry, scopeLevel: level });
      last = entry;
      continue;
    }
    // An entry goes under the nearest heading at its indent or less, or under an entry
    // indented less than it.
    while (
      stack.length > 1 &&
      (stack[stack.length - 1].indent > line.indent ||
        (!stack[stack.length - 1].heading && stack[stack.length - 1].indent >= line.indent))
    ) {
      stack.pop();
    }
    let name = content;
    let notes: string | null = null;
    const colon = content.indexOf(": ");
    if (colon > 0) {
      const tail = content.slice(colon + 2).trim();
      if (words(tail) > 4 || /[,;.]/.test(tail)) {
        name = content.slice(0, colon).trim();
        notes = tail;
      }
    }
    const entry = place(name.slice(0, 200), stack[stack.length - 1], { level: level ?? inherited(), notes });
    stack.push({ indent: line.indent, heading: false, entry, scopeLevel: null });
    last = entry;
  }
  return { entries: root, count };
}

export type PlanDraftBlock = { title: string; notes: string };

/** A class plan from notes like "Collar Tie:" followed by its points: each heading with a blank
 * line after it starts a block (when there are none, every heading does), the lines up to the
 * next one are its notes, and links on their own lines become the plan's links. */
export function parsePlanNotes(text: string): { blocks: PlanDraftBlock[]; notes: string; links: string[] } {
  const lines = readLines(text);
  const isHeading = (i: number) => !lines[i].blank && lines[i].text.endsWith(":") && !URL_LINE.test(lines[i].text);
  const followedByBlank = (i: number) => i + 1 < lines.length && lines[i + 1].blank;
  const anySpaced = lines.some((_, i) => isHeading(i) && followedByBlank(i));
  const starts = (i: number) => isHeading(i) && (!anySpaced || followedByBlank(i));

  const blocks: { title: string; notes: string[] }[] = [];
  const before: string[] = [];
  const links: string[] = [];
  lines.forEach((line, i) => {
    if (line.blank || !line.text) return;
    const content = line.text.replace(/^\*+\s*/, "");
    if (URL_LINE.test(content)) {
      if (!links.includes(content)) links.push(content);
    } else if (starts(i)) {
      blocks.push({ title: content.slice(0, -1).trim(), notes: [] });
    } else {
      (blocks.at(-1)?.notes ?? before).push(content);
    }
  });
  return {
    blocks: blocks.map((b) => ({ title: b.title.slice(0, 200), notes: b.notes.join("\n") })),
    notes: before.join("\n"),
    links: links.slice(0, 20),
  };
}
