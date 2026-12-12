import { createSupabaseAdminClient } from "@nha-hat-de/shared/supabase/admin";
import { createSupabaseServerClient } from "@nha-hat-de/shared/supabase/server";

const APPROVER_EMAIL = "trfvws@gmail.com";

function json(message: string, status: number) {
  return Response.json({ message }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) {
    return json("Yêu cầu không hợp lệ. Vui lòng tải lại trang rồi thử lại.", 403);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json("Thông tin đăng ký không hợp lệ.", 400);
  }

  const email = typeof body === "object" && body !== null && "email" in body
    ? String((body as { email: unknown }).email).trim().toLowerCase()
    : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return json("Nhập địa chỉ email hợp lệ.", 400);
  }
  if (email === APPROVER_EMAIL) {
    return json("Email xác nhận không thể dùng làm tài khoản Admin mới.", 400);
  }

  const sessionClient = await createSupabaseServerClient();
  const { data: { user }, error: userError } = await sessionClient.auth.getUser();
  if (userError || user?.email?.toLowerCase() !== APPROVER_EMAIL || !user.email_confirmed_at) {
    return json("Mã xác nhận chưa được kiểm tra. Hãy xác minh mã gửi tới email gốc rồi thử lại.", 403);
  }

  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceRoleKey) {
    return json("Tính năng đăng ký chưa được cấu hình trên máy chủ. Vui lòng báo chủ dự án.", 503);
  }

  const admin = createSupabaseAdminClient(serviceRoleKey);
  const redirectTo = new URL("/set-password", request.url).toString();
  const { data, error } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo });
  if (error || !data.user) {
    if (error?.code === "email_exists" || error?.code === "user_already_exists") {
      return json("Email này đã có tài khoản. Hãy đăng nhập hoặc dùng email khác.", 409);
    }
    return json("Chưa gửi được lời mời. Kiểm tra cấu hình email và thử lại.", 502);
  }

  const { error: profileError } = await admin
    .from("profiles")
    .upsert({ id: data.user.id, role: "owner" }, { onConflict: "id" });
  if (profileError) {
    await admin.auth.admin.deleteUser(data.user.id);
    return json("Chưa hoàn tất tạo quyền Admin. Vui lòng thử lại sau.", 500);
  }

  return json("Đã gửi email mời. Hãy mở email của tài khoản mới để xác nhận và đặt mật khẩu.", 200);
}
