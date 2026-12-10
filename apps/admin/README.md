# Nha_Hat_De Admin

Ứng dụng quản trị Owner-only tại cổng 3001. Chạy từ repository root bằng `pnpm dev:admin` (hoặc chạy cả workspace bằng `pnpm dev`). Cần cấu hình `apps/admin/.env.local` với `NEXT_PUBLIC_SUPABASE_URL` và `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Không đặt service-role key trong ứng dụng.

Chỉ tài khoản Owner đã được provision mới vào được khu vực quản trị. Không có đăng ký công khai. POS tạo đơn, mở bàn, quản lý options/combo và ghi chi phí đang chờ backend contract tương ứng.
