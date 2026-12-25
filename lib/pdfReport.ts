import type { IgUser } from "./followStats";

export type PdfReportData = {
  accountName: string;
  syncedAt: string;
  followersCount: number;
  followingCount: number;
  notFollowingBack: IgUser[];
  youDontFollowBack: IgUser[];
  mutuals: IgUser[];
  newUnfollowers?: string[];
  newFollowers?: string[];
  followBackRate?: number;
  reciprocityScore?: number;
  fanRatio?: number;
};

type RGB = [number, number, number];

const PAGE_W = 595;
const PAGE_H = 842;

const C = {
  bg: [0.961, 0.941, 1.0] as RGB,
  blobLight: [0.922, 0.886, 0.996] as RGB,
  blobSoft: [0.902, 0.855, 0.992] as RGB,
  white: [1.0, 1.0, 1.0] as RGB,
  cardFill: [0.988, 0.978, 1.0] as RGB,
  cardBorder: [0.765, 0.678, 0.933] as RGB,
  divider: [0.855, 0.80, 0.965] as RGB,
  pillBg: [0.906, 0.855, 0.996] as RGB,
  pillBorder: [0.788, 0.698, 0.957] as RGB,
  tabPurple: [0.341, 0.145, 0.722] as RGB,
  tabPurpleDark: [0.271, 0.106, 0.608] as RGB,
  deepPurple: [0.149, 0.075, 0.298] as RGB,
  midPurple: [0.431, 0.220, 0.863] as RGB,
  mutedPurple: [0.353, 0.275, 0.522] as RGB,
  softSparkle: [0.698, 0.565, 0.953] as RGB,
  tableHeaderBg: [0.933, 0.894, 0.996] as RGB,
  tableRowAlt: [0.976, 0.961, 1.0] as RGB,
  tableBorder: [0.694, 0.588, 0.894] as RGB,
  gold: [0.988, 0.827, 0.302] as RGB,
  goldDark: [0.918, 0.686, 0.125] as RGB,
  skin: [0.992, 0.894, 0.847] as RGB,
  skinShadow: [0.953, 0.796, 0.733] as RGB,
  cheek: [0.976, 0.694, 0.718] as RGB,
  hair: [0.180, 0.122, 0.173] as RGB,
  hairHi: [0.310, 0.212, 0.298] as RGB,
  hoodie: [0.086, 0.075, 0.118] as RGB,
  hoodieFold: [0.165, 0.145, 0.216] as RGB,
  roseAlert: [0.780, 0.180, 0.420] as RGB,
  emeraldNote: [0.086, 0.545, 0.345] as RGB,
  flame: [0.984, 0.573, 0.235] as RGB,
  verifiedBlue: [0.0, 0.584, 0.965] as RGB,
};

function sanitizePdfText(input: string): string {
  return String(input || "")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

// Convert top-down Y (0 = top of page) to PDF Y (0 = bottom of page)
function py(topY: number): number {
  return PAGE_H - topY;
}

function fmtColor(c: RGB): string {
  return `${c[0].toFixed(3)} ${c[1].toFixed(3)} ${c[2].toFixed(3)}`;
}

// Approximate width in points for standard Helvetica / Helvetica-Bold
function estimateTextWidth(text: string, fontSize: number, bold = false): number {
  let units = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if ("ilI1.,:;|!' ".includes(ch)) units += 0.28;
    else if ("fjrt()[]{}-/".includes(ch)) units += 0.35;
    else if ("mwMW@%".includes(ch)) units += 0.84;
    else if (ch >= "A" && ch <= "Z") units += 0.67;
    else if (ch >= "0" && ch <= "9") units += 0.56;
    else units += 0.52;
  }
  return units * fontSize * (bold ? 1.05 : 1.0);
}

function truncateToWidth(text: string, maxWidth: number, fontSize: number, bold = false): string {
  const clean = sanitizePdfText(text);
  if (estimateTextWidth(clean, fontSize, bold) <= maxWidth) return clean;
  let out = clean;
  while (out.length > 1 && estimateTextWidth(out + "...", fontSize, bold) > maxWidth) {
    out = out.slice(0, -1);
  }
  return out + "...";
}

class PdfCanvas {
  cmds: string[] = [];

  raw(cmd: string) {
    this.cmds.push(cmd);
  }

  save() {
    this.cmds.push("q");
  }

  restore() {
    this.cmds.push("Q");
  }

  fill(c: RGB) {
    this.cmds.push(`${fmtColor(c)} rg`);
  }

  stroke(c: RGB, width = 1) {
    this.cmds.push(`${fmtColor(c)} RG ${width.toFixed(2)} w`);
  }

  rect(x: number, top: number, w: number, h: number, mode: "f" | "S" | "B" = "f") {
    this.cmds.push(`${x.toFixed(2)} ${py(top + h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re ${mode}`);
  }

  roundRectPath(x: number, top: number, w: number, h: number, r: number) {
    const rr = Math.min(r, w / 2, h / 2);
    const k = 0.55228475 * rr;
    const x0 = x;
    const x1 = x + w;
    const yTop = py(top);
    const yBot = py(top + h);

    const p: string[] = [];
    p.push(`${(x0 + rr).toFixed(2)} ${yTop.toFixed(2)} m`);
    p.push(`${(x1 - rr).toFixed(2)} ${yTop.toFixed(2)} l`);
    p.push(
      `${(x1 - rr + k).toFixed(2)} ${yTop.toFixed(2)} ${x1.toFixed(2)} ${(yTop - rr + k).toFixed(
        2
      )} ${x1.toFixed(2)} ${(yTop - rr).toFixed(2)} c`
    );
    p.push(`${x1.toFixed(2)} ${(yBot + rr).toFixed(2)} l`);
    p.push(
      `${x1.toFixed(2)} ${(yBot + rr - k).toFixed(2)} ${(x1 - rr + k).toFixed(2)} ${yBot.toFixed(
        2
      )} ${(x1 - rr).toFixed(2)} ${yBot.toFixed(2)} c`
    );
    p.push(`${(x0 + rr).toFixed(2)} ${yBot.toFixed(2)} l`);
    p.push(
      `${(x0 + rr - k).toFixed(2)} ${yBot.toFixed(2)} ${x0.toFixed(2)} ${(yBot + rr - k).toFixed(
        2
      )} ${x0.toFixed(2)} ${(yBot + rr).toFixed(2)} c`
    );
    p.push(`${x0.toFixed(2)} ${(yTop - rr).toFixed(2)} l`);
    p.push(
      `${x0.toFixed(2)} ${(yTop - rr + k).toFixed(2)} ${(x0 + rr - k).toFixed(2)} ${yTop.toFixed(
        2
      )} ${(x0 + rr).toFixed(2)} ${yTop.toFixed(2)} c h`
    );
    this.cmds.push(p.join(" "));
  }

  roundRect(x: number, top: number, w: number, h: number, r: number, mode: "f" | "S" | "B" = "f") {
    this.roundRectPath(x, top, w, h, r);
    this.cmds.push(mode);
  }

  circle(cx: number, topCy: number, r: number, mode: "f" | "S" | "B" = "f") {
    this.ellipse(cx, topCy, r, r, mode);
  }

  ellipse(cx: number, topCy: number, rx: number, ry: number, mode: "f" | "S" | "B" = "f") {
    const cy = py(topCy);
    const kx = 0.55228475 * rx;
    const ky = 0.55228475 * ry;
    this.cmds.push(
      `${(cx + rx).toFixed(2)} ${cy.toFixed(2)} m ` +
        `${(cx + rx).toFixed(2)} ${(cy + ky).toFixed(2)} ${(cx + kx).toFixed(2)} ${(cy + ry).toFixed(2)} ${cx.toFixed(2)} ${(cy + ry).toFixed(2)} c ` +
        `${(cx - kx).toFixed(2)} ${(cy + ry).toFixed(2)} ${(cx - rx).toFixed(2)} ${(cy + ky).toFixed(2)} ${(cx - rx).toFixed(2)} ${cy.toFixed(2)} c ` +
        `${(cx - rx).toFixed(2)} ${(cy - ky).toFixed(2)} ${(cx - kx).toFixed(2)} ${(cy - ry).toFixed(2)} ${cx.toFixed(2)} ${(cy - ry).toFixed(2)} c ` +
        `${(cx + kx).toFixed(2)} ${(cy - ry).toFixed(2)} ${(cx + rx).toFixed(2)} ${(cy - ky).toFixed(2)} ${(cx + rx).toFixed(2)} ${cy.toFixed(2)} c h ${mode}`
    );
  }

  line(x1: number, topY1: number, x2: number, topY2: number) {
    this.cmds.push(`${x1.toFixed(2)} ${py(topY1).toFixed(2)} m ${x2.toFixed(2)} ${py(topY2).toFixed(2)} l S`);
  }

  poly(pts: [number, number][], mode: "f" | "S" | "B" = "f") {
    if (pts.length === 0) return;
    const segs = [`${pts[0][0].toFixed(2)} ${py(pts[0][1]).toFixed(2)} m`];
    for (let i = 1; i < pts.length; i++) {
      segs.push(`${pts[i][0].toFixed(2)} ${py(pts[i][1]).toFixed(2)} l`);
    }
    segs.push("h " + mode);
    this.cmds.push(segs.join(" "));
  }

  sparkle(cx: number, topCy: number, r: number, color: RGB) {
    const cy = py(topCy);
    const inner = r * 0.24;
    this.fill(color);
    this.cmds.push(
      `${cx.toFixed(2)} ${(cy + r).toFixed(2)} m ` +
        `${(cx + inner).toFixed(2)} ${(cy + inner).toFixed(2)} ${(cx + inner).toFixed(2)} ${(cy + inner).toFixed(2)} ${(cx + r).toFixed(2)} ${cy.toFixed(2)} c ` +
        `${(cx + inner).toFixed(2)} ${(cy - inner).toFixed(2)} ${(cx + inner).toFixed(2)} ${(cy - inner).toFixed(2)} ${cx.toFixed(2)} ${(cy - r).toFixed(2)} c ` +
        `${(cx - inner).toFixed(2)} ${(cy - inner).toFixed(2)} ${(cx - inner).toFixed(2)} ${(cy - inner).toFixed(2)} ${(cx - r).toFixed(2)} ${cy.toFixed(2)} c ` +
        `${(cx - inner).toFixed(2)} ${(cy + inner).toFixed(2)} ${(cx - inner).toFixed(2)} ${(cy + inner).toFixed(2)} ${cx.toFixed(2)} ${(cy + r).toFixed(2)} c h f`
    );
  }

  star5(cx: number, topCy: number, outerR: number, color: RGB) {
    const innerR = outerR * 0.43;
    const pts: [number, number][] = [];
    for (let i = 0; i < 10; i++) {
      const ang = -Math.PI / 2 + (i * Math.PI) / 5;
      const rad = i % 2 === 0 ? outerR : innerR;
      pts.push([cx + Math.cos(ang) * rad, topCy + Math.sin(ang) * rad]);
    }
    this.fill(color);
    this.poly(pts, "f");
  }

  heart(cx: number, topCy: number, size: number, color: RGB, strokeOnly = false) {
    const cy = py(topCy);
    const s = size;
    if (strokeOnly) this.stroke(color, 1.0);
    else this.fill(color);
    this.cmds.push(
      `${cx.toFixed(2)} ${(cy - s * 0.45).toFixed(2)} m ` +
        `${(cx - s * 0.95).toFixed(2)} ${(cy + s * 0.15).toFixed(2)} ${(cx - s * 0.65).toFixed(2)} ${(cy + s * 0.85).toFixed(2)} ${cx.toFixed(2)} ${(cy + s * 0.35).toFixed(2)} c ` +
        `${(cx + s * 0.65).toFixed(2)} ${(cy + s * 0.85).toFixed(2)} ${(cx + s * 0.95).toFixed(2)} ${(cy + s * 0.15).toFixed(2)} ${cx.toFixed(2)} ${(cy - s * 0.45).toFixed(2)} c h ${strokeOnly ? "S" : "f"}`
    );
  }

  text(
    str: string,
    x: number,
    topBaseline: number,
    opts: {
      size?: number;
      bold?: boolean;
      italic?: boolean;
      color?: RGB;
      align?: "left" | "center" | "right";
    } = {}
  ) {
    const clean = sanitizePdfText(str);
    if (!clean) return;
    const size = opts.size ?? 10;
    const font = opts.bold && opts.italic ? "/F4" : opts.italic ? "/F3" : opts.bold ? "/F2" : "/F1";
    const color = opts.color ?? C.deepPurple;
    const w = estimateTextWidth(clean, size, Boolean(opts.bold));
    let drawX = x;
    if (opts.align === "center") drawX = x - w / 2;
    else if (opts.align === "right") drawX = x - w;

    this.cmds.push(
      `BT ${font} ${size.toFixed(1)} Tf ${fmtColor(color)} rg ${drawX.toFixed(2)} ${py(
        topBaseline
      ).toFixed(2)} Td (${clean}) Tj ET`
    );
  }
}

function drawPageBackground(p: PdfCanvas) {
  // Base pastel lavender backdrop
  p.fill(C.bg);
  p.rect(0, 0, PAGE_W, PAGE_H, "f");

  // Soft pastel corner cloud blobs
  p.fill(C.blobLight);
  p.circle(40, 28, 75, "f");
  p.circle(555, 45, 78, "f");
  p.circle(52, 815, 72, "f");
  p.circle(550, 815, 75, "f");

  p.fill(C.blobSoft);
  p.circle(135, 16, 44, "f");
  p.circle(475, 18, 40, "f");
  p.circle(16, 410, 32, "f");
  p.circle(580, 510, 36, "f");

  // Scattered 4-point sparkles
  p.sparkle(212, 30, 5.5, C.deepPurple);
  p.sparkle(182, 54, 3.2, C.softSparkle);
  p.sparkle(418, 122, 4.5, C.midPurple);
  p.sparkle(210, 140, 3.5, C.softSparkle);
  p.sparkle(576, 152, 5.5, C.midPurple);
  p.sparkle(26, 125, 7.5, C.deepPurple);
  p.sparkle(122, 788, 6.0, C.midPurple);
  p.sparkle(485, 792, 5.5, C.midPurple);
}

function drawChibiMascot(p: PdfCanvas, ox: number, oy: number) {
  // 3 purple energy lines top-left of mascot
  p.stroke(C.tabPurple, 2.2);
  p.line(ox - 12, oy + 20, ox - 2, oy + 32);
  p.line(ox - 17, oy + 33, ox - 4, oy + 41);
  p.line(ox - 12, oy + 46, ox - 3, oy + 49);

  // Black hoodie shoulders & torso
  p.fill(C.hoodie);
  p.stroke(C.hoodieFold, 1.0);
  p.roundRect(ox + 12, oy + 92, 92, 50, 22, "B");

  // Hood collar fold
  p.fill(C.hoodieFold);
  p.ellipse(ox + 58, oy + 96, 36, 14, "f");

  // Hoodie strings
  p.stroke([0.75, 0.72, 0.85], 1.5);
  p.line(ox + 42, oy + 106, ox + 40, oy + 128);
  p.line(ox + 74, oy + 106, ox + 76, oy + 128);

  // Cute mini white crown on hoodie chest
  p.stroke(C.white, 1.3);
  p.poly(
    [
      [ox + 68, oy + 132],
      [ox + 66, oy + 123],
      [ox + 72, oy + 127],
      [ox + 75, oy + 121],
      [ox + 78, oy + 127],
      [ox + 84, oy + 123],
      [ox + 82, oy + 132],
    ],
    "S"
  );

  // Face oval
  p.fill(C.skin);
  p.stroke([0.82, 0.65, 0.60], 0.9);
  p.ellipse(ox + 58, oy + 65, 31, 29, "B");

  // Rosy cheeks
  p.fill(C.cheek);
  p.ellipse(ox + 38, oy + 72, 6.5, 3.8, "f");
  p.ellipse(ox + 78, oy + 72, 6.5, 3.8, "f");

  // Left big expressive eye
  p.fill([0.16, 0.10, 0.14]);
  p.ellipse(ox + 44, oy + 64, 5.2, 6.4, "f");
  p.fill(C.white);
  p.circle(ox + 42.5, oy + 61.5, 1.9, "f");
  p.circle(ox + 46, oy + 66.5, 0.9, "f");

  // Right winking eye
  p.stroke([0.16, 0.10, 0.14], 2.0);
  p.cmds.push(
    `${(ox + 66).toFixed(2)} ${py(oy + 64).toFixed(2)} m ${(ox + 72).toFixed(2)} ${py(
      oy + 59
    ).toFixed(2)} ${(ox + 79).toFixed(2)} ${py(oy + 64).toFixed(2)} ${(ox + 79).toFixed(
      2
    )} ${py(oy + 64).toFixed(2)} c S`
  );

  // Cute smile
  p.stroke([0.38, 0.22, 0.22], 1.4);
  p.cmds.push(
    `${(ox + 54).toFixed(2)} ${py(oy + 76).toFixed(2)} m ${(ox + 57).toFixed(2)} ${py(
      oy + 79.5
    ).toFixed(2)} ${(ox + 61).toFixed(2)} ${py(oy + 79.5).toFixed(2)} ${(ox + 64).toFixed(
      2
    )} ${py(oy + 76).toFixed(2)} c S`
  );

  // Fluffy dark hair top & bangs
  p.fill(C.hair);
  p.ellipse(ox + 58, oy + 32, 36, 23, "f");
  p.circle(ox + 32, oy + 44, 14, "f");
  p.circle(ox + 85, oy + 44, 14, "f");
  p.circle(ox + 45, oy + 20, 14, "f");
  p.circle(ox + 68, oy + 19, 15, "f");
  p.poly(
    [
      [ox + 26, oy + 46],
      [ox + 36, oy + 56],
      [ox + 46, oy + 44],
      [ox + 56, oy + 57],
      [ox + 67, oy + 44],
      [ox + 77, oy + 55],
      [ox + 89, oy + 45],
      [ox + 82, oy + 30],
      [ox + 33, oy + 30],
    ],
    "f"
  );

  // Subtle hair highlight tufts
  p.fill(C.hairHi);
  p.ellipse(ox + 50, oy + 24, 9, 4.5, "f");
  p.ellipse(ox + 68, oy + 28, 8, 4.0, "f");

  // Resting hand under chin
  p.fill(C.skin);
  p.stroke(C.skinShadow, 0.9);
  p.ellipse(ox + 43, oy + 96, 11, 7.5, "B");
  p.fill(C.hoodie);
  p.roundRect(ox + 18, oy + 98, 22, 36, 9, "f");
}

function drawCrown(p: PdfCanvas, cx: number, cy: number) {
  p.save();
  const rad = -0.22;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const px = cx;
  const ppy = py(cy);
  p.raw(`${cos.toFixed(4)} ${sin.toFixed(4)} ${(-sin).toFixed(4)} ${cos.toFixed(4)} ${px.toFixed(2)} ${ppy.toFixed(2)} cm`);

  // Crown in local coords centered at (0,0)
  p.fill(C.gold);
  p.stroke(C.deepPurple, 1.4);
  p.raw("-18 -8 m -21 10 l -9 0 l 0 13 l 9 0 l 21 10 l 18 -8 l -18 -8 l h B");

  // Tip jewels
  p.fill(C.goldDark);
  p.raw("0 14 m ");
  const tips: [number, number][] = [
    [-21, 11],
    [0, 14],
    [21, 11],
  ];
  for (const [tx, ty] of tips) {
    p.raw(`${(tx + 2.3).toFixed(2)} ${ty.toFixed(2)} m ${tx.toFixed(2)} ${(ty + 2.3).toFixed(2)} l ${(tx - 2.3).toFixed(2)} ${ty.toFixed(2)} l ${tx.toFixed(2)} ${(ty - 2.3).toFixed(2)} l h f `);
  }
  p.restore();
}

function drawHeader(p: PdfCanvas, data: PdfReportData, dateLabel: string) {
  drawChibiMascot(p, 38, 12);

  // Tilted purple orbital swoosh ring behind "Follow Matrix"
  p.save();
  const cx = 315;
  const cy = py(76);
  const ang = 0.24;
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  p.raw(`${c.toFixed(4)} ${s.toFixed(4)} ${(-s).toFixed(4)} ${c.toFixed(4)} ${cx.toFixed(2)} ${cy.toFixed(2)} cm`);
  p.stroke(C.midPurple, 2.0);
  p.raw("118 0 m 118 22 65 40 0 40 c -65 40 -118 22 -118 0 c -118 -22 -65 -40 0 -40 c 65 -40 118 -22 118 0 c S");
  p.restore();

  // Soft white glow behind title so ring appears behind text
  p.fill(C.bg);
  p.ellipse(314, 72, 88, 36, "f");

  // Crown perched top-right of "Follow"
  drawCrown(p, 396, 24);

  // Title: "Follow" + "Matrix"
  p.text("Follow", 315, 65, { size: 36, bold: true, color: C.deepPurple, align: "center" });
  // Slight offset outline effect for chunky Matrix look
  p.text("Matrix", 316.3, 102.3, { size: 36, bold: true, color: C.deepPurple, align: "center" });
  p.text("Matrix", 315, 101, { size: 36, bold: true, color: C.midPurple, align: "center" });

  // Tagline: Track · Grow · Connect with curved underline
  p.text("Track  -  Grow  -  Connect", 315, 126, {
    size: 11.5,
    bold: true,
    italic: true,
    color: C.deepPurple,
    align: "center",
  });
  p.stroke(C.midPurple, 1.3);
  p.cmds.push(
    `294 ${py(131).toFixed(2)} m 322 ${py(135).toFixed(2)} 348 ${py(132).toFixed(2)} 364 ${py(129).toFixed(2)} c S`
  );

  // Subtle account & date badge right below tagline
  const acctText = `@${data.accountName || "instagram_user"}  |  ${dateLabel}`;
  p.text(acctText, 315, 147, {
    size: 8.0,
    bold: true,
    color: C.mutedPurple,
    align: "center",
  });

  // Top-right soft circular community badge
  p.fill(C.pillBg);
  p.circle(512, 74, 52, "f");
  p.text("Build", 512, 48, { size: 9.5, bold: true, italic: true, color: C.deepPurple, align: "center" });
  p.text("Your Community", 512, 62, { size: 9.5, bold: true, italic: true, color: C.deepPurple, align: "center" });
  p.text("One Follow", 512, 76, { size: 9.5, bold: true, italic: true, color: C.deepPurple, align: "center" });
  p.text("at a Time", 506, 90, { size: 9.5, bold: true, italic: true, color: C.deepPurple, align: "center" });
  p.heart(534, 87, 5.2, C.deepPurple, true);
}

// Vector icons
function drawPeopleIcon(p: PdfCanvas, cx: number, cy: number, color: RGB) {
  p.fill(color);
  // Center person
  p.circle(cx, cy - 4.2, 3.4, "f");
  p.ellipse(cx, cy + 4.5, 6.2, 4.2, "f");
  // Left person
  p.circle(cx - 7.5, cy - 2.4, 2.6, "f");
  p.ellipse(cx - 7.5, cy + 4.8, 4.2, 3.2, "f");
  // Right person
  p.circle(cx + 7.5, cy - 2.4, 2.6, "f");
  p.ellipse(cx + 7.5, cy + 4.8, 4.2, 3.2, "f");
}

function drawRefreshIcon(p: PdfCanvas, cx: number, cy: number, color: RGB) {
  p.stroke(color, 2.3);
  const r = 7.5;
  const y = py(cy);
  // Top arc
  p.cmds.push(
    `${(cx - r).toFixed(2)} ${(y + 1).toFixed(2)} m ${(cx - r).toFixed(2)} ${(y + r).toFixed(2)} ${(cx + r * 0.7).toFixed(2)} ${(y + r).toFixed(2)} ${(cx + r * 0.85).toFixed(2)} ${(y + 2).toFixed(2)} c S`
  );
  // Bottom arc
  p.cmds.push(
    `${(cx + r).toFixed(2)} ${(y - 1).toFixed(2)} m ${(cx + r).toFixed(2)} ${(y - r).toFixed(2)} ${(cx - r * 0.7).toFixed(2)} ${(y - r).toFixed(2)} ${(cx - r * 0.85).toFixed(2)} ${(y - 2).toFixed(2)} c S`
  );
  // Arrowheads
  p.fill(color);
  p.poly(
    [
      [cx + r * 0.95, cy - 0.5],
      [cx + r * 0.35, cy - 4.2],
      [cx + r * 1.15, cy - 5.2],
    ],
    "f"
  );
  p.poly(
    [
      [cx - r * 0.95, cy + 0.5],
      [cx - r * 0.35, cy + 4.2],
      [cx - r * 1.15, cy + 5.2],
    ],
    "f"
  );
}

function drawPersonPlusIcon(p: PdfCanvas, cx: number, cy: number, color: RGB) {
  p.fill(color);
  p.circle(cx - 2, cy - 4.2, 3.8, "f");
  p.ellipse(cx - 2, cy + 4.8, 6.8, 4.4, "f");
  p.circle(cx + 6.8, cy + 3.5, 4.2, "f");
  p.stroke(C.white, 1.4);
  p.line(cx + 4.5, cy + 3.5, cx + 9.1, cy + 3.5);
  p.line(cx + 6.8, cy + 1.2, cx + 6.8, cy + 5.8);
}

function drawHandshakeIcon(p: PdfCanvas, cx: number, cy: number, color: RGB) {
  p.fill(color);
  p.save();
  p.raw(`1 0 0 1 ${cx.toFixed(2)} ${py(cy).toFixed(2)} cm`);
  p.raw("-10 2 m -4 6 l 4 1 l 10 5 l 12 -1 l 4 -6 l -4 -2 l -11 -4 l h f");
  p.restore();
  p.stroke(C.pillBg, 1.0);
  p.line(cx - 2, cy + 2, cx + 2, cy + 5);
  p.line(cx, cy + 3.5, cx + 4, cy + 6.5);
}

function drawPersonXIcon(p: PdfCanvas, cx: number, cy: number, color: RGB, badgeBg: RGB) {
  p.fill(color);
  p.circle(cx - 1.5, cy - 3.5, 3.6, "f");
  p.ellipse(cx - 1.5, cy + 4.8, 6.5, 4.0, "f");
  p.fill(badgeBg);
  p.circle(cx + 6.5, cy + 4.0, 4.2, "f");
  p.fill(color);
  p.circle(cx + 6.5, cy + 4.0, 3.3, "f");
  p.stroke(badgeBg, 1.1);
  p.line(cx + 4.9, cy + 2.4, cx + 8.1, cy + 5.6);
  p.line(cx + 8.1, cy + 2.4, cx + 4.9, cy + 5.6);
}

function drawArrowUpRight(p: PdfCanvas, x: number, topY: number, color: RGB) {
  p.stroke(color, 1.8);
  p.line(x, topY + 9, x + 9, topY);
  p.line(x + 3, topY, x + 9, topY);
  p.line(x + 9, topY, x + 9, topY + 6);
}

function drawExecutiveSummary(p: PdfCanvas, data: PdfReportData) {
  const cardX = 24;
  const cardY = 172;
  const cardW = 547;
  const cardH = 104;

  p.fill(C.cardFill);
  p.stroke(C.cardBorder, 1.1);
  p.roundRect(cardX, cardY, cardW, cardH, 14, "B");

  // Floating pill header: Executive Summary
  const pillW = 204;
  const pillH = 22;
  const pillX = (PAGE_W - pillW) / 2;
  const pillY = cardY - 11;
  p.fill(C.tabPurple);
  p.roundRect(pillX, pillY, pillW, pillH, 11, "f");
  p.sparkle(pillX + 20, pillY + 11, 4.2, C.white);
  p.sparkle(pillX + pillW - 20, pillY + 11, 4.2, C.white);
  p.text("Executive Summary", PAGE_W / 2, pillY + 15, {
    size: 11.5,
    bold: true,
    color: C.white,
    align: "center",
  });

  // Dividers
  const colW = cardW / 3;
  p.stroke(C.divider, 1.0);
  p.line(cardX + colW, cardY + 22, cardX + colW, cardY + cardH - 14);
  p.line(cardX + colW * 2, cardY + 22, cardX + colW * 2, cardY + cardH - 14);

  const followBackRate =
    typeof data.followBackRate === "number"
      ? data.followBackRate
      : data.followingCount > 0
        ? Math.round((data.mutuals.length / data.followingCount) * 1000) / 10
        : 0;
  const totalUnique = Math.max(data.followersCount + data.followingCount - data.mutuals.length, 1);
  const reciprocity =
    typeof data.reciprocityScore === "number"
      ? data.reciprocityScore
      : Math.round((data.mutuals.length / totalUnique) * 1000) / 10;
  const fanRatio =
    typeof data.fanRatio === "number"
      ? data.fanRatio
      : data.followingCount > 0
        ? Number((data.followersCount / data.followingCount).toFixed(2))
        : data.followersCount;

  const cols = [
    {
      title: "Follow Back Rate",
      value: `${followBackRate}%`,
      sub1: "People you follow who",
      sub2: "follow you back",
      icon: "people" as const,
    },
    {
      title: "Reciprocity Score",
      value: `${reciprocity}%`,
      sub1: "Balance between follows",
      sub2: "and follow backs",
      icon: "refresh" as const,
    },
    {
      title: "Fan Ratio",
      value: `${fanRatio}x`,
      sub1: fanRatio >= 1 ? "More followers than" : "Follower to following",
      sub2: fanRatio >= 1 ? "people you follow" : "ratio balance",
      icon: "star" as const,
    },
  ];

  cols.forEach((col, i) => {
    const cx = cardX + colW * i;
    const iconCx = cx + 32;
    const iconCy = cardY + 56;
    p.fill(C.pillBg);
    p.circle(iconCx, iconCy, 18, "f");

    if (col.icon === "people") drawPeopleIcon(p, iconCx, iconCy, C.tabPurple);
    else if (col.icon === "refresh") drawRefreshIcon(p, iconCx, iconCy, C.tabPurple);
    else p.star5(iconCx, iconCy, 10, C.tabPurple);

    const textCx = cx + 114;
    p.text(col.title, textCx, cardY + 33, { size: 9.2, bold: true, color: C.deepPurple, align: "center" });
    p.text(col.value, textCx, cardY + 60, { size: 21, bold: true, color: C.deepPurple, align: "center" });
    p.text(col.sub1, textCx, cardY + 76, { size: 7.4, color: C.mutedPurple, align: "center" });
    p.text(col.sub2, textCx, cardY + 86, { size: 7.4, color: C.mutedPurple, align: "center" });
  });
}

function drawKpiCards(p: PdfCanvas, data: PdfReportData) {
  const startX = 32;
  const totalW = PAGE_W - startX * 2;
  const gap = 14;
  const cardW = (totalW - gap * 2) / 3;
  const y = 288;
  const h = 52;

  const kpis = [
    {
      label: "Followers",
      val: data.followersCount.toLocaleString("en-US"),
      icon: "people" as const,
    },
    {
      label: "Following",
      val: data.followingCount.toLocaleString("en-US"),
      icon: "plus" as const,
    },
    {
      label: "Mutuals",
      val: data.mutuals.length.toLocaleString("en-US"),
      icon: "handshake" as const,
    },
  ];

  kpis.forEach((k, i) => {
    const x = startX + i * (cardW + gap);
    p.fill(C.cardFill);
    p.stroke(C.cardBorder, 1.0);
    p.roundRect(x, y, cardW, h, 10, "B");

    p.fill(C.pillBg);
    p.roundRect(x + 11, y + 10, 32, 32, 7, "f");

    if (k.icon === "people") drawPeopleIcon(p, x + 27, y + 26, C.tabPurple);
    else if (k.icon === "plus") drawPersonPlusIcon(p, x + 27, y + 26, C.tabPurple);
    else drawHandshakeIcon(p, x + 27, y + 26, C.tabPurple);

    p.text(k.label, x + 98, y + 18, { size: 8.8, bold: true, color: C.deepPurple, align: "center" });
    p.text(k.val, x + 92, y + 40, { size: 17.5, bold: true, color: C.deepPurple, align: "center" });
    drawArrowUpRight(p, x + cardW - 22, y + 28, C.midPurple);
  });
}

function drawFooter(p: PdfCanvas, pageIndex: number, totalPages: number) {
  // Bottom-left Game Controller
  p.save();
  const gx = 58;
  const gy = py(806);
  const ang = 0.20;
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  p.raw(`${c.toFixed(4)} ${s.toFixed(4)} ${(-s).toFixed(4)} ${c.toFixed(4)} ${gx.toFixed(2)} ${gy.toFixed(2)} cm`);
  p.fill([0.89, 0.84, 0.99]);
  p.stroke(C.deepPurple, 1.5);
  // Controller body
  p.raw("-20 7 m 20 7 l 26 -7 23 -15 15 -14 c 9 -13 6 -6 0 -6 c -6 -6 -9 -13 -15 -14 c -23 -15 -26 -7 -20 7 c h B");
  // D-pad
  p.fill(C.deepPurple);
  p.raw("-13 2 m -9 2 l -9 -2 l -13 -2 l h f -12 4 m -10 4 l -10 -4 l -12 -4 l h f");
  // ABXY dots
  p.raw("11 2 m 13 2 l 13 0 l 11 0 l h f 15 0 m 17 0 l 17 -2 l 15 -2 l h f 9 0 m 11 0 l 11 -2 l 9 -2 l h f 11 -2 m 13 -2 l 13 -4 l 11 -4 l h f");
  p.restore();

  // Bottom-center Dream Big • Grow Bigger pill
  const pillW = 276;
  const pillX = (PAGE_W - pillW) / 2;
  const pillY = 790;
  p.fill(C.pillBg);
  p.roundRect(pillX, pillY, pillW, 22, 11, "f");
  p.stroke(C.deepPurple, 1.0);
  p.line(pillX + 18, pillY + 11, pillX + 36, pillY + 11);
  p.line(pillX + pillW - 36, pillY + 11, pillX + pillW - 18, pillY + 11);
  p.star5(pillX + 46, pillY + 11, 4.2, C.deepPurple);
  p.text("Dream Big   -   Grow Bigger", PAGE_W / 2 + 6, pillY + 14.5, {
    size: 10.5,
    bold: true,
    color: C.deepPurple,
    align: "center",
  });

  // Page numbering & brand string
  p.text(`FOLLOWMATRIX Pro Report - Page ${pageIndex + 1} of ${totalPages}`, PAGE_W / 2, 825, {
    size: 7.8,
    bold: false,
    color: C.mutedPurple,
    align: "center",
  });

  // Bottom-right Rocket + cloud puff
  p.fill([0.93, 0.90, 0.99]);
  p.circle(512, 822, 14, "f");
  p.circle(528, 824, 12, "f");
  p.circle(497, 827, 10, "f");

  p.save();
  const rx = 540;
  const ry = py(802);
  const rang = -0.68;
  const rc = Math.cos(rang);
  const rs = Math.sin(rang);
  p.raw(`${rc.toFixed(4)} ${rs.toFixed(4)} ${(-rs).toFixed(4)} ${rc.toFixed(4)} ${rx.toFixed(2)} ${ry.toFixed(2)} cm`);
  // Exhaust flame
  p.fill(C.flame);
  p.raw("-4 -12 m 0 -22 l 4 -12 l h f");
  // Fins
  p.fill(C.tabPurple);
  p.stroke(C.deepPurple, 1.2);
  p.raw("-6 -4 m -13 -12 l -5 -10 l h B 6 -4 m 13 -12 l 5 -10 l h B");
  // Rocket body
  p.fill([0.87, 0.81, 0.99]);
  p.raw("0 18 m 8 6 8 -6 5 -12 c -5 -12 l -8 -6 -8 6 0 18 c h B");
  // Nose tip
  p.fill(C.tabPurple);
  p.raw("0 18 m 4 10 l -4 10 l h B");
  // Window
  p.fill(C.white);
  p.raw("3.5 3 m 3.5 5 1.8 6.5 0 6.5 c -1.8 6.5 -3.5 5 -3.5 3 c -3.5 1 -1.8 -0.5 0 -0.5 c 1.8 -0.5 3.5 1 3.5 3 c h B");
  p.restore();
}

function drawVerifiedBadge(p: PdfCanvas, cx: number, topCy: number) {
  // Authentic Instagram-blue verified circle with crisp white checkmark
  p.fill(C.verifiedBlue);
  p.circle(cx, topCy, 4.4, "f");
  p.save();
  p.raw("1 J 1 j");
  p.stroke(C.white, 1.25);
  p.raw(
    `${(cx - 2.0).toFixed(2)} ${py(topCy + 0.1).toFixed(2)} m ` +
      `${(cx - 0.5).toFixed(2)} ${py(topCy + 1.6).toFixed(2)} l ` +
      `${(cx + 2.2).toFixed(2)} ${py(topCy - 1.5).toFixed(2)} l S`
  );
  p.restore();
}

type TableRowItem = {
  username: string;
  name: string;
  nameColor?: RGB;
  verified?: boolean;
};

type TableSpec = {
  title: string;
  totalCount: number;
  rows: TableRowItem[];
};

function drawTableChunk(
  p: PdfCanvas,
  spec: TableSpec,
  startY: number,
  rowSlice: TableRowItem[],
  isContinuation: boolean
): number {
  const x = 24;
  const w = 547;
  const tabH = 24;
  const hdrH = 22;
  const rowH = 19.5;
  const bodyH = hdrH + rowSlice.length * rowH;

  // Angled top-left dark-purple tab
  const titleText = isContinuation ? `${spec.title} (cont.)` : spec.title;
  const tabW = Math.min(Math.max(estimateTextWidth(titleText, 11.5, true) + 64, 240), 330);
  p.fill(C.tabPurple);
  p.poly(
    [
      [x + 8, startY],
      [x + tabW - 14, startY],
      [x + tabW, startY + tabH],
      [x, startY + tabH],
      [x, startY + 8],
    ],
    "f"
  );
  // Rounded left cap for tab
  p.circle(x + 8, startY + 8, 8, "f");

  // White person-x icon inside tab
  drawPersonXIcon(p, x + 24, startY + 12.5, C.white, C.tabPurpleDark);
  p.text(titleText, x + 44, startY + 16, {
    size: 11.5,
    bold: true,
    color: C.white,
    align: "left",
  });

  // 3 cute purple ray lines outside angled tab edge
  p.stroke(C.tabPurple, 1.8);
  p.line(x + tabW + 7, startY + 10, x + tabW + 13, startY + 2);
  p.line(x + tabW + 11, startY + 14, x + tabW + 20, startY + 8);
  p.line(x + tabW + 13, startY + 19, x + tabW + 22, startY + 17);

  // Top-right Total pill
  const totalLabel = `Total: ${spec.totalCount.toLocaleString("en-US")}`;
  const pillW = Math.max(estimateTextWidth(totalLabel, 9.5, true) + 24, 78);
  const pillX = x + w - pillW;
  p.fill(C.pillBg);
  p.stroke(C.pillBorder, 0.9);
  p.roundRect(pillX, startY + 1, pillW, 19, 9.5, "B");
  p.text(totalLabel, pillX + pillW / 2, startY + 14, {
    size: 9.5,
    bold: true,
    color: C.deepPurple,
    align: "center",
  });

  // Table container box
  const boxTop = startY + tabH;
  p.fill(C.white);
  p.roundRect(x, boxTop, w, bodyH, 8, "f");

  // Header background strip
  p.fill(C.tableHeaderBg);
  p.rect(x + 0.5, boxTop + 0.5, w - 1, hdrH - 0.5, "f");

  // Subtle alternating row tint
  for (let i = 0; i < rowSlice.length; i++) {
    if (i % 2 === 1) {
      p.fill(C.tableRowAlt);
      p.rect(x + 0.5, boxTop + hdrH + i * rowH, w - 1, rowH, "f");
    }
  }

  // Column x boundary (strictly 2 columns: Username and Name)
  const colSplit = x + 265;

  // Horizontal row dividers
  p.stroke(C.tableBorder, 0.75);
  p.line(x, boxTop + hdrH, x + w, boxTop + hdrH);
  for (let i = 1; i < rowSlice.length; i++) {
    p.line(x, boxTop + hdrH + i * rowH, x + w, boxTop + hdrH + i * rowH);
  }

  // Vertical column divider
  p.line(colSplit, boxTop, colSplit, boxTop + bodyH);

  // Outer rounded table border
  p.stroke(C.tableBorder, 1.1);
  p.roundRect(x, boxTop, w, bodyH, 8, "S");

  // Header labels
  const hdrBase = boxTop + 14.5;
  p.text("Username", (x + colSplit) / 2, hdrBase, {
    size: 9.5,
    bold: true,
    color: C.deepPurple,
    align: "center",
  });
  p.text("Name", (colSplit + x + w) / 2, hdrBase, {
    size: 9.5,
    bold: true,
    color: C.deepPurple,
    align: "center",
  });

  // Row text
  rowSlice.forEach((row, idx) => {
    const base = boxTop + hdrH + idx * rowH + 13.5;
    const maxUserW = row.verified ? colSplit - x - 38 : colSplit - x - 24;
    const drawnUser = truncateToWidth(row.username, maxUserW, 9.0);
    p.text(drawnUser, x + 14, base, {
      size: 9.0,
      color: C.deepPurple,
      align: "left",
    });
    if (row.verified) {
      const userTextW = estimateTextWidth(drawnUser, 9.0, false);
      drawVerifiedBadge(p, x + 14 + userTextW + 7.5, base - 3.0);
    }
    p.text(truncateToWidth(row.name, x + w - colSplit - 24, 8.8), colSplit + 14, base, {
      size: 8.8,
      color: row.nameColor ?? C.mutedPurple,
      align: "left",
    });
  });

  return boxTop + bodyH;
}

function buildUserRows(
  users: IgUser[],
  emptyText: string,
  unfollowerSet: Set<string>,
  newFollowerSet: Set<string>
): TableRowItem[] {
  if (users.length === 0) {
    return [
      {
        username: emptyText,
        name: "All clear",
        nameColor: C.emeraldNote,
      },
    ];
  }
  return users.map((u, idx) => {
    const lower = u.username.toLowerCase();
    let name = u.full_name ? u.full_name : "";
    let nameColor: RGB = C.mutedPurple;
    if (unfollowerSet.has(lower)) {
      name = name ? `New unfollower - ${name}` : "New unfollower";
      nameColor = C.roseAlert;
    } else if (newFollowerSet.has(lower)) {
      name = name ? `New follower - ${name}` : "New follower";
      nameColor = C.emeraldNote;
    }
    return {
      username: `${idx + 1}. @${u.username}`,
      name,
      nameColor,
      verified: Boolean(u.is_verified),
    };
  });
}

export function generatePdfBytes(data: PdfReportData): Uint8Array {
  const dateObj = new Date(data.syncedAt);
  const dateLabel = isNaN(dateObj.getTime())
    ? String(data.syncedAt || "")
    : `${dateObj.toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
      })}, ${dateObj.toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      })}`;

  const unfollowerSet = new Set((data.newUnfollowers || []).map((u) => u.toLowerCase()));
  const newFollowerSet = new Set((data.newFollowers || []).map((u) => u.toLowerCase()));

  const tables: TableSpec[] = [
    {
      title: "Who Doesn't Follow You Back",
      totalCount: data.notFollowingBack.length,
      rows: buildUserRows(
        data.notFollowingBack,
        "Everyone you follow follows you back.",
        unfollowerSet,
        newFollowerSet
      ),
    },
    {
      title: "Who You Don't Follow Back",
      totalCount: data.youDontFollowBack.length,
      rows: buildUserRows(
        data.youDontFollowBack,
        "You follow back all your followers.",
        unfollowerSet,
        newFollowerSet
      ),
    },
  ];

  // Plan page layouts
  const pageCanvases: PdfCanvas[] = [];
  const maxContentBottom = 774;
  const rowH = 19.5;
  const tableOverhead = 24 + 22;

  const startNewPage = (isFirst: boolean): { canvas: PdfCanvas; y: number } => {
    const p = new PdfCanvas();
    drawPageBackground(p);
    if (isFirst) {
      drawHeader(p, data, dateLabel);
      drawExecutiveSummary(p, data);
      drawKpiCards(p, data);
      return { canvas: p, y: 356 };
    }
    // Continuation compact header
    p.text("Follow Matrix", 32, 34, { size: 15, bold: true, color: C.deepPurple });
    p.text(`@${data.accountName || "instagram_user"}  |  ${dateLabel}`, 563, 34, {
      size: 8.5,
      color: C.mutedPurple,
      align: "right",
    });
    p.stroke(C.divider, 0.9);
    p.line(24, 44, 571, 44);
    return { canvas: p, y: 58 };
  };

  let current = startNewPage(true);
  pageCanvases.push(current.canvas);

  for (let tIdx = 0; tIdx < tables.length; tIdx++) {
    const spec = tables[tIdx];
    let rowCursor = 0;
    let isContinuation = false;

    while (rowCursor < spec.rows.length) {
      const avail = maxContentBottom - current.y;
      const maxRowsHere = Math.floor((avail - tableOverhead) / rowH);

      if (maxRowsHere < 2) {
        current = startNewPage(false);
        pageCanvases.push(current.canvas);
        continue;
      }

      // If on Page 1 and both tables are small enough to fit together, let them share Page 1 cleanly
      let take = Math.min(maxRowsHere, spec.rows.length - rowCursor);
      if (tIdx === 0 && pageCanvases.length === 1 && spec.rows.length > 5 && tables[1].rows.length > 0) {
        // Check if both fit on page 1; if not, fill page 1 nicely for Table 1
        const bothNeed =
          tableOverhead * 2 + (spec.rows.length + tables[1].rows.length) * rowH + 16;
        if (bothNeed <= avail) {
          take = spec.rows.length;
        }
      }

      const slice = spec.rows.slice(rowCursor, rowCursor + take);
      const bottomY = drawTableChunk(current.canvas, spec, current.y, slice, isContinuation);
      rowCursor += take;
      isContinuation = true;
      current.y = bottomY + 16;

      if (rowCursor < spec.rows.length) {
        current = startNewPage(false);
        pageCanvases.push(current.canvas);
      }
    }
  }

  const totalPages = pageCanvases.length;
  pageCanvases.forEach((canvas, i) => {
    drawFooter(canvas, i, totalPages);
  });

  // Assemble PDF objects:
  // 1=Catalog, 2=Pages, 3=Helvetica, 4=Helvetica-Bold, 5=Helvetica-Oblique, 6=Helvetica-BoldOblique, 7..=Pages+Streams
  const objects: string[] = [];
  objects.push("<< /Type /Catalog /Pages 2 0 R >>");

  const firstPageObj = 7;
  const pageObjNums = pageCanvases.map((_, i) => firstPageObj + i * 2);
  objects.push(
    `<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(" ")}] /Count ${
      pageObjNums.length
    } >>`
  );
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>");
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique >>");
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-BoldOblique >>");

  for (let i = 0; i < pageCanvases.length; i++) {
    const pageNum = firstPageObj + i * 2;
    const contentNum = pageNum + 1;
    const stream = pageCanvases[i].cmds.join("\n");
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >> >> /Contents ${contentNum} 0 R >>`
    );
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  }

  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0];
  let byteOffset = 0;

  const append = (str: string) => {
    const bytes = encoder.encode(str);
    chunks.push(bytes);
    byteOffset += bytes.length;
  };

  append("%PDF-1.4\n");
  for (let i = 0; i < objects.length; i++) {
    offsets.push(byteOffset);
    append(`${i + 1} 0 obj\n${objects[i]}\nendobj\n`);
  }

  const xrefStart = byteOffset;
  append(`xref\n0 ${objects.length + 1}\n`);
  append("0000000000 65535 f \n");
  for (let i = 1; i < offsets.length; i++) {
    append(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  }
  append(
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`
  );

  const total = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

export function downloadFollowMatrixPdf(data: PdfReportData): void {
  const bytes = generatePdfBytes(data);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const parsedDate = new Date(data.syncedAt);
  const datePart = (isNaN(parsedDate.getTime()) ? new Date() : parsedDate)
    .toISOString()
    .slice(0, 10);
  const safeAccount = (data.accountName || "instagram").replace(/[^a-zA-Z0-9_.-]/g, "_");
  const a = document.createElement("a");
  a.href = url;
  a.download = `followmatrix-${safeAccount}-${datePart}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
