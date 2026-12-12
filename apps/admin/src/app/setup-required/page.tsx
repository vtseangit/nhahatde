type SetupReason = "missing_profile" | "configuration" | "auth_service" | "profile_lookup";

export const instant = false;

const setupMessages: Record<SetupReason, { title: string; message: string }> = {
  missing_profile: {
    title: "Tài khoản chưa được cấp quyền Owner",
    message: "Tài khoản Auth đã đăng nhập nhưng chưa có hồ sơ trong public.profiles. Ứng dụng không tự cấp quyền và không có đăng ký Admin công khai.",
  },
  configuration: {
    title: "Chưa kết nối được Supabase",
    message: "Admin chưa khởi tạo được Supabase client. Người quản lý deployment cần xác minh cấu hình public của project Admin và Supabase trong đúng môi trường.",
  },
  auth_service: {
    title: "Chưa xác minh được phiên đăng nhập",
    message: "Supabase Auth hiện không xác minh được phiên. Hãy thử đăng nhập lại; nếu tiếp tục, người quản lý project cần kiểm tra kết nối Auth.",
  },
  profile_lookup: {
    title: "Chưa đọc được hồ sơ Owner",
    message: "Không thể đọc public.profiles. Người quản lý project cần kiểm tra migration, grants và RLS; lỗi database chi tiết không hiển thị công khai.",
  },
};

export default async function SetupRequired({ searchParams }: { searchParams: Promise<{ reason?: string }> }) {
  const { reason } = await searchParams;
  const allowedReason: SetupReason = reason === "missing_profile" || reason === "configuration" || reason === "auth_service" || reason === "profile_lookup"
    ? reason
    : "profile_lookup";
  const content = setupMessages[allowedReason];

  return <main className="login-wrap"><section className="login-card setup-card">
    <p className="eyebrow">CẦN THIẾT LẬP AN TOÀN</p>
    <h1>{content.title}</h1>
    <p className="muted">{content.message}</p>
    {allowedReason === "missing_profile" ? <>
      <ol className="setup-steps">
        <li>Người quản lý dự án mở đúng Supabase Project, vào <b>Authentication → Users</b> và mời email Owner do cửa hàng kiểm soát. Không gửi mật khẩu qua chat.</li>
        <li>Xác minh email và User ID trong danh sách Auth Users. Không dùng ID do người đăng nhập tự khai.</li>
        <li>Trong <b>SQL Editor</b> của đúng project, kiểm tra chưa có Owner và migration có unique index `profiles_single_owner_uq`:</li>
      </ol>
      <pre className="setup-sql"><code>{"select count(*) from public.profiles where role = 'owner';"}</code></pre>
      <p className="fine-print">Chỉ khi kết quả là 0 và đã xác minh đúng User ID từ Auth Users, thay placeholder bằng UUID đó rồi chạy:</p>
      <pre className="setup-sql"><code>{"insert into public.profiles (id, role)\nvalues ('REPLACE_WITH_VERIFIED_AUTH_USER_UUID'::uuid, 'owner')\non conflict (id) do update set role = excluded.role;"}</code></pre>
      <p className="fine-print">Nếu truy vấn đầu trả về khác 0, UUID không khớp tài khoản Owner, hoặc unique index báo lỗi, hãy dừng và kiểm tra. Không xóa profile để vượt giới hạn một Owner.</p>
      <p>Owner đăng nhập lại tại <a href="/login">trang đăng nhập Admin</a>.</p>
      <p className="fine-print">Không có endpoint bootstrap công khai. RLS không cho người dùng tự tạo hoặc tự nâng role của chính mình.</p>
    </> : <p className="fine-print">Không chia sẻ password, publishable key, service_role key hoặc access token để xử lý lỗi này.</p>}
  </section></main>;
}
