// Das Sakura-Bäumchen: Form und Wachstum (pur, gut testbar).
//
// Idee: Der Baum wächst mit der ANZAHL gelernter Wörter (nicht mit einem Prozentsatz) –
// neue Vokabeln in der Liste ändern also nichts, erst wenn du sie lernst, wächst er.
// Jedes gelernte Wort ist eine Knospe, jedes sichere Wort eine Blüte. Vergessene Wörter
// werden wieder zu Knospen; der Baum selbst schrumpft durch Pausen nie.
//
// Die Form ist fest „vorbestimmt“: Jeder Ast bekommt seine Zufallswerte aus seinem Pfad
// im Baum (nicht aus einer fortlaufenden Zufallsfolge). Dadurch bleibt der Baum beim
// Wachsen derselbe – es kommen nur Äste dazu.

/** Bei so vielen gelernten Wörtern ist der Baum ausgewachsen (≈ Genki I + II). */
export const FULL_GROWN = 1700;
/** Höchstens so viele Knospen/Blüten werden gezeichnet (danach steht eine für mehrere Wörter). */
export const MAX_FLOWERS = 900;
const MAX_LEVEL = 8;

export const STAGES: { from: number; name: string }[] = [
  { from: 0, name: 'Samenkorn' },
  { from: 1, name: 'Keimling' },
  { from: 10, name: 'Setzling' },
  { from: 30, name: 'Bäumchen' },
  { from: 75, name: 'Junger Baum' },
  { from: 150, name: 'Kirschbaum' },
  { from: 300, name: 'Großer Kirschbaum' },
  { from: 600, name: 'Alter Kirschbaum' },
  { from: 1000, name: 'Prächtiger Sakura' },
  { from: FULL_GROWN, name: 'Meister-Sakura' },
];

export function stageOf(learned: number): { index: number; name: string; next?: number } {
  let i = 0;
  while (i + 1 < STAGES.length && learned >= STAGES[i + 1].from) i++;
  return { index: i, name: STAGES[i].name, next: STAGES[i + 1]?.from };
}

/** Wachstum 0…1 (logarithmisch: anfangs geht es schnell, später langsamer). */
export function growth(learned: number): number {
  return Math.min(1, Math.log1p(Math.max(0, learned)) / Math.log1p(FULL_GROWN));
}

/** Fester Zufallswert 0…1 aus einem Text (FNV-1a). */
function rand(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  // etwas nachmischen
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return (h >>> 0) / 0x100000000;
}

export interface Branch {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
  level: number;
}

export interface Spot {
  x: number;
  y: number;
  /** Reihenfolge, in der die Knospen erscheinen (über den ganzen Baum verteilt) */
  order: number;
  /** leichte Drehung der Blüte */
  rot: number;
}

export interface TreeShape {
  branches: Branch[];
  spots: Spot[];
}

/** Baum für ein Wachstum g (0…1) im Bild 300 × 200, Stammfuß bei (150, 186). */
export function treeShape(g: number): TreeShape {
  const branches: Branch[] = [];
  const spots: Spot[] = [];
  const maxLevel = 1 + g * (MAX_LEVEL - 1);
  const scale = 0.45 + 0.55 * g;
  const firstFlowerLevel = Math.max(1, Math.floor(maxLevel) - 3);

  function grow(path: string, x: number, y: number, angle: number, len: number, width: number, level: number) {
    const part = Math.min(1, Math.max(0, maxLevel - level));
    if (part <= 0) return;
    const l = len * part;
    const x2 = x + Math.sin(angle) * l;
    const y2 = y - Math.cos(angle) * l;
    branches.push({ x1: x, y1: y, x2, y2, width: Math.max(0.6, width * (0.6 + 0.4 * part)), level });

    if (level >= firstFlowerLevel && part > 0.5) {
      // kleine Traube aus Knospen am Astende, bei äußeren Ästen auch in der Mitte
      const n = 3;
      for (let k = 0; k < n; k++) {
        const r = 2.5 + rand(`${path}r${k}`) * 5;
        const a = rand(`${path}a${k}`) * Math.PI * 2;
        spots.push({ x: x2 + Math.cos(a) * r, y: y2 + Math.sin(a) * r, order: rand(`${path}o${k}`), rot: rand(`${path}t${k}`) * 72 });
      }
      if (level >= 3) {
        spots.push({ x: (x + x2) / 2, y: (y + y2) / 2 - 2, order: rand(`${path}om`), rot: rand(`${path}tm`) * 72 });
      }
    }
    if (part < 1 || level + 1 >= maxLevel + 0.001) return;

    const three = level >= 1 && rand(`${path}n`) < 0.3;
    const kids = three ? 3 : 2;
    // Sakura: breite, ausladende Krone – oben stärker gespreizt
    const spread = (0.32 + rand(`${path}s`) * 0.22) * (level === 0 ? 0.8 : 1);
    for (let i = 0; i < kids; i++) {
      const side = kids === 2 ? (i === 0 ? -1 : 1) : i - 1;
      const jitter = (rand(`${path}j${i}`) - 0.5) * 0.25;
      // leicht zur Mitte/nach oben ziehen, damit die Krone rund wird
      const a = angle + side * spread + jitter - angle * 0.12;
      const f = 0.72 + rand(`${path}l${i}`) * 0.12;
      grow(`${path}${i}`, x2, y2, a, len * f, width * 0.66, level + 1);
    }
  }

  grow('t', 150, 186, (rand('lean') - 0.5) * 0.08, 46 * scale, 2.5 + 9 * g, 0);
  spots.sort((a, b) => a.order - b.order);
  return { branches, spots };
}

export interface TreeView {
  shape: TreeShape;
  /** so viele Knospen/Blüten zeichnen */
  flowers: number;
  /** davon so viele als offene Blüte */
  blossoms: number;
}

/**
 * Bildausschnitt: Kleine Bäume werden herangezoomt, damit man sie gut sieht.
 * Der Stammfuß bleibt unten in der Mitte; Seitenverhältnis 300 : 165.
 */
export function viewBoxFor(shape: TreeShape): { x: number; y: number; w: number; h: number } {
  let top = 186;
  let half = 0;
  for (const b of shape.branches) {
    top = Math.min(top, b.y2);
    half = Math.max(half, Math.abs(b.x2 - 150));
  }
  for (const s of shape.spots) {
    top = Math.min(top, s.y);
    half = Math.max(half, Math.abs(s.x - 150));
  }
  // Platz für Boden und etwas Luft; nie kleiner als ein Drittel des vollen Bildes
  const height = Math.max(55, Math.max(186 - top + 14, ((half + 12) * 2 * 165) / 300) + 8);
  const h = height;
  const w = (h * 300) / 165;
  return { x: 150 - w / 2, y: 195 - h, w, h };
}

/** Was gezeichnet wird: gelernte Wörter → Knospen, sichere → Blüten. */
export function treeView(learned: number, sicher: number): TreeView {
  const shape = treeShape(growth(learned));
  const flowers = Math.min(learned, shape.spots.length, MAX_FLOWERS);
  let blossoms = learned > 0 ? Math.round((flowers * Math.min(sicher, learned)) / learned) : 0;
  if (sicher > 0 && blossoms === 0 && flowers > 0) blossoms = 1;
  return { shape, flowers, blossoms };
}
