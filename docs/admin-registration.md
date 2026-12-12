# Đăng ký tài khoản Admin

Đăng ký Admin yêu cầu liên kết xác nhận gửi tới hộp thư gốc `trfvws@gmail.com`. Sau khi chủ hộp thư bấm liên kết, server dùng Supabase Admin API để mời email đăng ký và gán hồ sơ `owner`. Người nhận hoàn tất qua email mời và tự đặt mật khẩu tại `/set-password`.

## Cấu hình triển khai

1. Trong Vercel Project của ứng dụng Admin, thêm biến môi trường `SUPABASE_SERVICE_ROLE_KEY` cho môi trường cần dùng. Lấy giá trị service-role từ đúng Supabase project; chỉ để biến này ở server, không thêm tiền tố `NEXT_PUBLIC_`. Thêm cùng biến vào `apps/admin/.env.local` nếu cần chạy luồng này local.
2. Trong Supabase Auth, bảo đảm email provider gửi được liên kết sign-in tới `trfvws@gmail.com`.
3. Trong Supabase Auth URL Configuration, cho phép URL `/register/approve` và `/set-password` của domain Admin làm redirect URL.
4. Email gốc mở liên kết xác nhận duyệt. Email đăng ký nhận email mời, mở liên kết và tự đặt mật khẩu mới.

Không cần migration schema. Việc đăng ký chỉ tạo Auth user và một dòng `profiles` với role `owner` sau khi mã OTP của email gốc đã được xác minh.

## Ranh giới bảo mật

- API chỉ chấp nhận phiên Auth đã xác minh của đúng `trfvws@gmail.com`.
- Khóa service-role chỉ được đọc trong Route Handler; không gửi về trình duyệt.
- Liên kết xác nhận được gửi và kiểm tra bởi Supabase Auth; giới hạn gửi email dựa trên rate limit Auth đã cấu hình cho project.
- Email người đăng ký vẫn phải xác minh bằng email mời trước khi có thể đăng nhập.
