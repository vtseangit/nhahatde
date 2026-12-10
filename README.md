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

Chưa cấu hình dịch vụ ngoài, cơ sở dữ liệu hay nghiệp vụ sản phẩm.
