/**
 * The verification QR code on the certificate (same code, same position as the server PDF: backend modules/certificates/qr.ts).
 * It encodes the public verification link for the certificate number.
 */
import qrcode from "qrcode-generator";

/** Grid px on the 1055 x 813 artwork grid. Keep in step with the backend. */
export const QR_LAYOUT = { cardX: 858, cardY: 626, card: 100, symbol: 80, caption: "SCAN TO VERIFY", captionBaseline: 745 } as const;

/** Medium error correction: about 15% of the code can be damaged and it still scans. */
export function qrPath(text: string): string {
  const qr = qrcode(0, "M");
  qr.addData(text, "Byte");
  qr.make();
  const n = qr.getModuleCount();
  const module = QR_LAYOUT.symbol / n;
  const x0 = QR_LAYOUT.cardX + (QR_LAYOUT.card - QR_LAYOUT.symbol) / 2;
  const y0 = QR_LAYOUT.cardY + (QR_LAYOUT.card - QR_LAYOUT.symbol) / 2;
  const parts: string[] = [];
  for (let r = 0; r < n; r += 1) {
    let start = -1;
    for (let c = 0; c <= n; c += 1) {
      if (c < n && qr.isDark(r, c)) {
        if (start < 0) start = c;
      } else if (start >= 0) {
        const x = (x0 + start * module).toFixed(3);
        const y = (y0 + r * module).toFixed(3);
        parts.push(`M${x} ${y}h${((c - start) * module).toFixed(3)}v${(module + 0.1).toFixed(3)}h-${((c - start) * module).toFixed(3)}z`);
        start = -1;
      }
    }
  }
  return parts.join("");
}
