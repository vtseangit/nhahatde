# Nha_Hat_De

Monorepo pnpm cho hệ sinh thái webapp Nha_Hat_De. Repository hiện có hai ứng dụng Next.js độc lập và package `@nha-hat-de/shared` để chia sẻ types, schema helpers và utilities.

## Yêu cầu

- Node.js 24+
- pnpm 11.25.0 (phiên bản được ghim trong các manifest)

## Cài đặt

Tại thư mục gốc của repository:

```powershell
pnpm install
```

## Chạy ứng dụng

Chạy đồng thời cả hai ứng dụng:

```powershell
pnpm dev
```

- Customer: http://localhost:3000
- Admin: http://localhost:3001

Chạy riêng từng app:

```powershell
pnpm dev:customer
pnpm dev:admin
```

## Build và lint

```powershell
pnpm build
pnpm lint
```

Các lệnh `build` và `lint` chạy trên cả hai app. Package shared hiện là TypeScript source được workspace dùng trực tiếp; Next.js transpile package này trong lúc build.

## Cấu trúc

```text
apps/
  customer/   # Next.js App Router, TypeScript, Tailwind CSS (port 3000)
  admin/      # Next.js App Router, TypeScript, Tailwind CSS (port 3001)
packages/
  shared/     # Shared types, schema helper và utilities
```

## Supabase và môi trường

Source tích hợp Supabase Auth, Postgres/RLS, Storage và RPC. Chỉ cấu hình tên biến sau trong môi trường triển khai; không ghi giá trị vào tài liệu hoặc Git:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- `NEXT_PUBLIC_CUSTOMER_SITE_URL` (Admin, dùng để tạo QR bàn; ví dụ `https://nhahatde.vercel.app`)
- `SUPABASE_SERVICE_ROLE_KEY` (chỉ Admin server, cần cho luồng đăng ký Owner có mã duyệt; tuyệt đối không dùng tiền tố `NEXT_PUBLIC_`)

Luồng đăng ký Owner qua mã duyệt và các cấu hình Supabase/Vercel cần thiết được ghi tại `docs/admin-registration.md`.

Local database/test dùng Supabase CLI theo `supabase/config.toml`. Migration trong repo là trạng thái source, không phải bằng chứng đã áp dụng lên hosted project. Xem `docs/supabase-deployment-runbook.md` và `docs/production-launch-checklist.md` trước khi triển khai.

Đơn online chỉ hoạt động khi Owner cấu hình cửa hàng, giờ, menu/giá và bật nhận đơn. Chuyển khoản cần cấu hình QR/ngân hàng hợp lệ riêng. Tồn kho cơ bản là Owner đánh dấu phiên bản còn bán/hết hàng; recipe và inventory ledger là tùy chọn và không có số dư giả được khởi tạo.
