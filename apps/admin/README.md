# Nha_Hat_De Admin

Ứng dụng quản trị Owner-only tại cổng 3001. Chạy từ repository root bằng `pnpm dev:admin` (hoặc chạy cả workspace bằng `pnpm dev`). Cần cấu hình `apps/admin/.env.local` với `NEXT_PUBLIC_SUPABASE_URL` và `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Luồng đăng ký Owner còn cần `SUPABASE_SERVICE_ROLE_KEY` ở môi trường server riêng; không dùng tiền tố `NEXT_PUBLIC_` và không đưa khóa vào client bundle.

Tài khoản Owner mới phải bấm liên kết xác nhận gửi tới email gốc của quán trước khi hệ thống gửi lời mời tới email đăng ký. POS tạo đơn, mở bàn, quản lý options/combo và ghi chi phí đang chờ backend contract tương ứng.
