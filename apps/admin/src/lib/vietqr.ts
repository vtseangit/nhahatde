import sharp from "sharp";
import { BinaryBitmap, HybridBinarizer, QRCodeReader, RGBLuminanceSource } from "@zxing/library";

export type VietQrAccount = { bankBin: string; accountNumber: string };

export function parseTlv(payload: string): Map<string, string> {
  const fields = new Map<string, string>();
  for (let offset = 0; offset < payload.length;) {
    if (offset + 4 > payload.length) throw new Error("QR sai cấu trúc TLV.");
    const tag = payload.slice(offset, offset + 2), lengthText = payload.slice(offset + 2, offset + 4);
    if (!/^\d{2}$/.test(tag) || !/^\d{2}$/.test(lengthText) || fields.has(tag)) throw new Error("QR có trường TLV không hợp lệ.");
    const end = offset + 4 + Number(lengthText);
    if (end > payload.length) throw new Error("Độ dài trường QR không hợp lệ.");
    fields.set(tag, payload.slice(offset + 4, end)); offset = end;
  }
  return fields;
}

export function crc16Ccitt(text: string): string {
  let crc = 0xffff;
  for (const byte of Buffer.from(text, "utf8")) { crc ^= byte << 8; for (let bit = 0; bit < 8; bit++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff; }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

export function validateVietQr(payload: string, expected: VietQrAccount): void {
  const fields = parseTlv(payload);
  if (fields.get("00") !== "01" || fields.get("01") !== "11" || fields.get("53") !== "704" || fields.get("58") !== "VN") throw new Error("Chỉ nhận QR chuyển khoản VietQR tĩnh bằng VND.");
  const crc = fields.get("63");
  if (!crc || !/^[0-9A-Fa-f]{4}$/.test(crc) || !payload.endsWith(`6304${crc}`) || crc16Ccitt(payload.slice(0, -4)) !== crc.toUpperCase()) throw new Error("Mã CRC của QR không hợp lệ.");
  const napas = fields.get("38");
  if (!napas) throw new Error("QR không chứa thông tin tài khoản NAPAS.");
  const merchant = parseTlv(napas), beneficiary = merchant.get("01");
  if (merchant.get("00") !== "A000000727" || !beneficiary || merchant.get("02") !== "QRIBFTTA") throw new Error("QR không phải mã VietQR chuyển khoản tới tài khoản ngân hàng.");
  const account = parseTlv(beneficiary);
  if (account.get("00") !== expected.bankBin || account.get("01") !== expected.accountNumber) throw new Error("Ngân hàng hoặc số tài khoản trong QR không khớp cấu hình.");
  if (fields.has("54")) throw new Error("Hãy tải QR chuyển khoản không khóa số tiền để dùng cho nhiều đơn hàng.");
}

export async function decodeVietQrImage(bytes: Buffer, expected: VietQrAccount, contentType?: string): Promise<string> {
  if (!bytes.length || bytes.length > 2 * 1024 * 1024) throw new Error("Ảnh QR tối đa 2 MB.");
  const image = sharp(bytes, { limitInputPixels: 20_000_000, failOn: "error" }), metadata = await image.metadata();
  if (!metadata.format || !["png", "jpeg", "webp"].includes(metadata.format) || !metadata.width || !metadata.height) throw new Error("Chỉ nhận ảnh PNG, JPEG hoặc WebP hợp lệ.");
  const actualType=metadata.format==="jpeg"?"image/jpeg":`image/${metadata.format}`;
  if(contentType&&contentType!==actualType)throw new Error("Định dạng ảnh không khớp kiểu tệp được gửi lên.");
  if (metadata.width > 6000 || metadata.height > 6000) throw new Error("Kích thước ảnh quá lớn.");
  const { data, info } = await image.rotate().resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: true }).flatten({ background: "white" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const rgba = new Uint8Array(data), rgb = new Uint8ClampedArray(info.width * info.height * 3);
  for (let src = 0, dst = 0; src < rgba.length; src += 4) { rgb[dst++] = rgba[src]!; rgb[dst++] = rgba[src + 1]!; rgb[dst++] = rgba[src + 2]!; }
  let payload: string;
  try { payload = new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(rgb, info.width, info.height)))).getText(); }
  catch { throw new Error("Không tìm thấy hoặc không đọc được mã QR trong ảnh."); }
  validateVietQr(payload, expected); return payload;
}
