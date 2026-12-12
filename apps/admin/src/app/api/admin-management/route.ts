import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { createSupabaseAdminClient } from "@nha-hat-de/shared/supabase/admin";
import { getStoreOwnerAccess } from "@nha-hat-de/shared/supabase/auth";

const PIN_LENGTH = 8;
const PRODUCTION_ADMIN_URL = "https://nhahatde-v1vu.vercel.app";
type PinRow = { pin_salt: string; pin_hash: string };

function json(message: string, status: number) {
  return Response.json({ message }, { status, headers: { "Cache-Control": "no-store" } });
}

function pinHash(pin: string, salt: string) {
  return scryptSync(pin, salt, 64).toString("hex");
}

function pinMatches(pin: string, row: PinRow) {
  const expected = Buffer.from(row.pin_hash, "hex");
  const actual = Buffer.from(pinHash(pin, row.pin_salt), "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) {
    return json("Yêu cầu không hợp lệ. Hãy tải lại trang rồi thử lại.", 403);
  }
  const access = await getStoreOwnerAccess();
  if (access.status !== "owner") return json("Chỉ Owner đã đăng nhập mới được quản lý tài khoản Admin.", 403);

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object") return json("Thông tin không hợp lệ.", 400);
    body = parsed as Record<string, unknown>;
  } catch {
    return json("Thông tin không hợp lệ.", 400);
  }

  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceRoleKey) return json("Máy chủ chưa cấu hình quản lý tài khoản Admin.", 503);
  const admin = createSupabaseAdminClient(serviceRoleKey);
  const { data: pinRow, error: pinReadError } = await admin.from("admin_security_settings")
    .select("pin_salt,pin_hash").eq("id", 1).maybeSingle() as { data: PinRow | null; error: { code?: string } | null };
  if (pinReadError) return json("Chưa cài cấu trúc bảo mật Admin. Cần áp dụng migration quản lý PIN.", 503);

  if (body.action === "set-pin") {
    const newPin = String(body.newPin ?? "");
    if (!/^\d{8}$/.test(newPin)) return json(`PIN phải gồm đúng ${PIN_LENGTH} chữ số.`, 400);
    const currentPin = String(body.currentPin ?? "");
    if (pinRow && (!/^\d{8}$/.test(currentPin) || !pinMatches(currentPin, pinRow))) {
      return json("PIN hiện tại không đúng.", 403);
    }
    const salt = randomBytes(16).toString("hex");
    const { error } = await admin.from("admin_security_settings").upsert({
      id: 1, pin_salt: salt, pin_hash: pinHash(newPin, salt), updated_by: access.owner.id,
    }, { onConflict: "id" });
    if (error) return json("Không lưu được PIN. Vui lòng thử lại.", 500);
    return json(pinRow ? "Đã đổi PIN quản lý Admin." : "Đã tạo PIN quản lý Admin.", 200);
  }

  if (body.action !== "invite") return json("Thao tác không hợp lệ.", 400);
  const pin = String(body.pin ?? "");
  if (!pinRow) return json("Hãy tạo PIN quản lý trong Cài đặt trước.", 409);
  if (!/^\d{8}$/.test(pin) || !pinMatches(pin, pinRow)) return json("PIN xác nhận không đúng.", 403);

  const email = String(body.email ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return json("Nhập địa chỉ email hợp lệ.", 400);
  }
  if (email === access.owner.email?.toLowerCase()) return json("Email này đang là tài khoản Owner của bạn.", 400);

  const appOrigin = new URL(request.url).hostname === "localhost"
    ? new URL(request.url).origin
    : PRODUCTION_ADMIN_URL;
  const redirectTo = new URL("/set-password", appOrigin).toString();
  const { data, error } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo });
  if (error || !data.user) {
    if (error?.code === "email_exists" || error?.code === "user_already_exists") {
      return json("Email này đã có tài khoản. Hãy dùng một email khác.", 409);
    }
    return json("Chưa gửi được thư mời. Kiểm tra cấu hình email rồi thử lại.", 502);
  }
  const { error: profileError } = await admin.from("profiles")
    .upsert({ id: data.user.id, role: "owner" }, { onConflict: "id" });
  if (profileError) {
    await admin.auth.admin.deleteUser(data.user.id);
    return json("Chưa cấp được quyền Admin. Vui lòng thử lại sau.", 500);
  }
  return json("Đã gửi thư mời Admin. Người nhận mở email để xác nhận và đặt mật khẩu.", 200);
}
