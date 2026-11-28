"use client";

/**
 * The official "Certificate of Completion", on screen and for printing.
 *
 * It is the same design, grid and fonts as the PDF the server issues (backend: modules/certificates/pdf.ts): a
 * 1055 x 813 sheet drawn as inline SVG, so every line sits on an exact baseline and the whole certificate scales to
 * any width without being re-laid out. Positions are measurements of the artwork the client supplied. If you change
 * a position or size here, change it in pdf.ts too (and the other way round).
 *
 * The text is real text (selectable, accessible); the signature is the image stored with the certificate's signer.
 */
import "@fontsource/fraunces/600.css";
import "@fontsource/fraunces/700.css";
import "@fontsource/fraunces/600-italic.css";
import "@fontsource/work-sans/400.css";
import "@fontsource/work-sans/500.css";
import "@fontsource/work-sans/600.css";
import "@fontsource/libre-baskerville/700-italic.css";

import { useEffect, useMemo, useState } from "react";

import { QR_LAYOUT, qrPath } from "./qr";

export interface CertificateDocumentData {
  learnerName: string;
  /** Course title, or module title for a module certificate. */
  title: string;
  certificateNumber: string;
  issuedAt: string;
  trainingMinutes: number | null;
  signer: { name: string; title: string; signatureUrl: string | null } | null;
  /** Where the certificate number links to (the public verification page). */
  verifyHref?: string;
}

const W = 1055;
const H = 813;
const COLOR = { page: "#fbfaf5", green: "#2a5025", gold: "#cfb112", slate: "#3f4a3c", muted: "#5a6b55", powered: "#8a7508" } as const;
const SERIF = "'Fraunces', Georgia, 'Times New Roman', serif";
const SANS = "'Work Sans', 'Segoe UI', Arial, sans-serif";
const BASKERVILLE = "'Libre Baskerville', Georgia, serif";

const NAME_SIZE = 48;
const NAME_MAX_WIDTH = 700;
const COURSE_SIZE = 26.4;
const COURSE_MIN_SIZE = 22;
const COURSE_MAX_WIDTH = 800;
const COURSE_LINE_GAP = 30;

// ---- wording (identical to the PDF) ---------------------------------------------------------------------------------
export function formatCompletionDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export function formatTrainingTime(minutes: number | null): string | null {
  if (minutes === null || !Number.isFinite(minutes) || minutes <= 0) return null;
  if (minutes < 60) return `${Math.round(minutes)} training ${Math.round(minutes) === 1 ? "minute" : "minutes"}`;
  const hours = Math.round(minutes / 60);
  return `${hours} training ${hours === 1 ? "hour" : "hours"}`;
}

export function completionLine(minutes: number | null, issuedAt: string): string {
  const time = formatTrainingTime(minutes);
  const completed = `Completed ${formatCompletionDate(issuedAt)}`;
  return time ? `${time} · ${completed}` : completed;
}

// ---- measuring (canvas, same font files as the PDF) -----------------------------------------------------------------
let measureCtx: CanvasRenderingContext2D | null = null;
function textWidth(text: string, font: string): number {
  if (typeof document === "undefined") return text.length * 14;
  measureCtx ??= document.createElement("canvas").getContext("2d");
  if (!measureCtx) return text.length * 14;
  measureCtx.font = font;
  return measureCtx.measureText(text).width;
}

function clip(text: string, font: (size: number) => string, size: number, maxWidth: number): string {
  if (textWidth(text, font(size)) <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && textWidth(`${out}…`, font(size)) > maxWidth) out = out.slice(0, -1);
  return `${out.trimEnd()}…`;
}

function wrap(text: string, font: (size: number) => string, size: number, maxWidth: number, maxLines: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const trial = line ? `${line} ${word}` : word;
    if (line && textWidth(trial, font(size)) > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = trial;
    }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const head = lines.slice(0, maxLines - 1);
    head.push(clip(lines.slice(maxLines - 1).join(" "), font, size, maxWidth));
    return head;
  }
  return lines.map((l) => clip(l, font, size, maxWidth));
}

const nameFont = (size: number) => `italic 600 ${size}px Fraunces`;
const courseFont = (size: number) => `700 ${size}px Fraunces`;

function plan(name: string, title: string) {
  const nameText = name.trim() || "Learner";
  let nameSize = NAME_SIZE;
  const nameWidth = textWidth(nameText, nameFont(nameSize));
  if (nameWidth > NAME_MAX_WIDTH) nameSize = Math.max(26, Math.floor((nameSize * NAME_MAX_WIDTH) / nameWidth));

  const courseText = title.trim() || "Certification Program";
  let courseSize = COURSE_SIZE;
  let courseLines = [courseText];
  const courseWidth = textWidth(courseText, courseFont(courseSize));
  if (courseWidth > COURSE_MAX_WIDTH) {
    courseSize = Math.max(COURSE_MIN_SIZE, Math.floor((COURSE_SIZE * COURSE_MAX_WIDTH) / courseWidth));
    if (textWidth(courseText, courseFont(courseSize)) > COURSE_MAX_WIDTH) courseLines = wrap(courseText, courseFont, courseSize, COURSE_MAX_WIDTH, 2);
  }
  return { nameText: clip(nameText, nameFont, nameSize, 880), nameSize, courseLines, courseSize };
}

export function CertificateDocument({ data, className }: { data: CertificateDocumentData; className?: string }) {
  // The fonts load asynchronously; measure again once they are ready so long names/titles are fitted correctly.
  const [fontsReady, setFontsReady] = useState(false);
  useEffect(() => {
    let alive = true;
    const wanted = ["italic 600 48px Fraunces", "700 26px Fraunces", "600 46px Fraunces", "400 16px 'Work Sans'", "500 15px 'Work Sans'", "600 14px 'Work Sans'", "italic 700 14px 'Libre Baskerville'"];
    void Promise.all(wanted.map((f) => document.fonts.load(f).catch(() => []))).then(() => alive && setFontsReady(true));
    return () => {
      alive = false;
    };
  }, []);

  // The QR code points at this site's verification page, so it is drawn after mount (the server does not know the origin).
  const [origin, setOrigin] = useState<string | null>(null);
  useEffect(() => setOrigin(window.location.origin), []);
  const qr = useMemo(() => (origin ? qrPath(`${origin}/verify?number=${encodeURIComponent(data.certificateNumber)}`) : null), [origin, data.certificateNumber]);

  // Until the fonts are loaded (and always on the server) the text is laid out unfitted, so the server HTML and the first
  // browser render are identical; the fitted layout replaces it a moment later.
  const layout = useMemo(
    () =>
      fontsReady
        ? plan(data.learnerName, data.title)
        : { nameText: data.learnerName.trim() || "Learner", nameSize: NAME_SIZE, courseLines: [data.title.trim() || "Certification Program"], courseSize: COURSE_SIZE },
    [data.learnerName, data.title, fontsReady],
  );
  const shift = (layout.courseLines.length - 1) * COURSE_LINE_GAP;
  const numberText = `Certificate No. ${data.certificateNumber}`;
  // Certificates issued before signers were stored still show the institute's signature block (without an image).
  const signer = data.signer ?? { name: "Sheena Thomas", title: "Founder & Principal, Lengo Strategic Partners", signatureUrl: null };

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`Certificate of Completion for ${data.learnerName}: ${data.title}`}
      className={className}
      style={{ display: "block", width: "100%", height: "auto", background: COLOR.page }}
      xmlns="http://www.w3.org/2000/svg"
    >
      <rect x="0" y="0" width={W} height={H} fill={COLOR.page} />
      {/* Frame: a 10 px green band, then page, then a 1 px gold line */}
      <rect x="29" y="29" width="1001" height="757" fill="none" stroke={COLOR.green} strokeWidth="10" />
      <rect x="44.5" y="44.5" width="966" height="726" fill="none" stroke={COLOR.gold} strokeWidth="1" />

      {/* Wordmark */}
      <text x="517" y="129" textAnchor="middle" fontFamily={SERIF} fontWeight={700} fontSize="58" fill={COLOR.green}>CPM</text>
      <polygon points="595,85 609,85 609,131 602,124 595,131" fill={COLOR.gold} />
      <rect x="312" y="140" width="432" height="2" fill={COLOR.gold} />
      <text x={527.5 + 1.22} y="162" textAnchor="middle" fontFamily={SANS} fontWeight={600} fontSize="12" letterSpacing="2.44" fill={COLOR.green}>
        CERTIFICATION PROFESSIONALS MASTERY INSTITUTE
      </text>

      <text x="527.5" y="236" textAnchor="middle" fontFamily={SERIF} fontWeight={600} fontSize="45.5" fill={COLOR.green}>Certificate of Completion</text>
      <text x={527.5 + 1.45} y="280" textAnchor="middle" fontFamily={SANS} fontWeight={600} fontSize="14" letterSpacing="2.9" fill={COLOR.muted}>THIS CERTIFIES THAT</text>

      <text x="527.5" y="342.5" textAnchor="middle" fontFamily={SERIF} fontStyle="italic" fontWeight={600} fontSize={layout.nameSize} fill={COLOR.green}>{layout.nameText}</text>
      <rect x="224" y="365" width="608" height="1" fill={COLOR.gold} />

      <text x="527.5" y="399" textAnchor="middle" fontFamily={SANS} fontWeight={400} fontSize="16" fill={COLOR.slate}>has successfully completed the requirements of</text>
      {layout.courseLines.map((line, i) => (
        <text key={i} x="527.5" y={436 + i * COURSE_LINE_GAP} textAnchor="middle" fontFamily={SERIF} fontWeight={700} fontSize={layout.courseSize} fill={COLOR.green}>{line}</text>
      ))}
      <text x="527.5" y={465 + shift} textAnchor="middle" fontFamily={SANS} fontWeight={500} fontSize="15" fill={COLOR.slate}>{completionLine(data.trainingMinutes, data.issuedAt)}</text>
      {data.verifyHref ? (
        <a href={data.verifyHref}>
          <text x={527.5 + 0.42} y={486 + shift} textAnchor="middle" fontFamily={SANS} fontWeight={500} fontSize="12" letterSpacing="0.84" fill={COLOR.muted}>{numberText}</text>
        </a>
      ) : (
        <text x={527.5 + 0.42} y={486 + shift} textAnchor="middle" fontFamily={SANS} fontWeight={500} fontSize="12" letterSpacing="0.84" fill={COLOR.muted}>{numberText}</text>
      )}

      {/* Signature block */}
      {signer?.signatureUrl ? <image href={signer.signatureUrl} x="397.5" y="573" width="260" height="84" preserveAspectRatio="xMidYMax meet" /> : null}
      {qr ? (
        <g>
          <rect x={QR_LAYOUT.cardX} y={QR_LAYOUT.cardY} width={QR_LAYOUT.card} height={QR_LAYOUT.card} fill="#ffffff" stroke={COLOR.gold} strokeWidth="1" />
          <path d={qr} fill="#1d3a1a" />
          <text x={QR_LAYOUT.cardX + QR_LAYOUT.card / 2 + 0.8} y={QR_LAYOUT.captionBaseline} textAnchor="middle" fontFamily={SANS} fontWeight={600} fontSize="9.5" letterSpacing="1.6" fill={COLOR.muted}>{QR_LAYOUT.caption}</text>
        </g>
      ) : null}
      <rect x="368" y="654" width="320" height="2" fill={COLOR.green} />
      {signer ? (
        <>
          <text x="527.5" y="679" textAnchor="middle" fontFamily={SANS} fontWeight={600} fontSize="15" fill={COLOR.green}>{signer.name}</text>
          <text x="527.5" y="699" textAnchor="middle" fontFamily={SANS} fontWeight={500} fontSize="12" fill={COLOR.slate}>{signer.title}</text>
        </>
      ) : null}
      <text x="527.5" y="736" textAnchor="middle" fontFamily={BASKERVILLE} fontStyle="italic" fontWeight={700} fontSize="14" fill={COLOR.powered}>Powered by LSP</text>
    </svg>
  );
}
