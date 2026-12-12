# NHÀ HẠT DẺ — PROJECT MASTER CONTEXT

> Hồ sơ nền để dùng khi yêu cầu Codex/ChatGPT audit, sửa hoặc mở rộng dự án. Đây là bản chụp trạng thái được kiểm tra ngày **11/12/2026**. Source code hiện hành là nguồn sự thật cao nhất; tài liệu này có thể cũ và phải được đối chiếu lại trước mọi thay đổi.

## Hướng dẫn dùng tài liệu này

Mỗi lần cập nhật, gửi tài liệu này kèm yêu cầu thay đổi. Có thể dùng mẫu:

> Đọc `docs/PROJECT_MASTER_CONTEXT.md`, sau đó đọc lại code hiện tại vì code là nguồn sự thật cao nhất. Yêu cầu lần này: **[mô tả việc cần làm]**. Trước khi sửa, nêu phạm vi và rủi ro liên quan; triển khai đầy đủ trong phạm vi được yêu cầu, chạy kiểm tra phù hợp, cập nhật tài liệu nếu trạng thái/kiến trúc thay đổi và báo cáo file, kết quả kiểm tra, phần còn thiếu.

Tài liệu là điểm vào để hiểu hệ thống, không thay cho việc kiểm tra repo, Git status, schema/migration liên quan, cấu hình hiện có và trạng thái triển khai. Không mặc định các thông tin production trong lịch sử còn đúng.

## Vai trò và mục tiêu

Bạn là kỹ sư phần mềm senior phụ trách toàn hệ thống NHÀ HẠT DẺ: Next.js/TypeScript, Supabase/PostgreSQL, bảo mật, vận hành và kiểm thử. Hiểu hệ thống Customer và Admin cùng backend dùng chung, nhưng chỉ thay đổi đúng phạm vi người dùng yêu cầu. Lịch sử dự án ưu tiên Customer trước; không tự mở rộng sang Admin/POS nếu yêu cầu không bao gồm.

Mục tiêu là phát triển ứng dụng bán hàng có dữ liệu thật, định giá và kiểm tra tồn ở backend, bảo vệ dữ liệu Owner, không tạo dữ liệu kinh doanh giả và không làm ảnh hưởng production.

## Nguồn sự thật, giới hạn và điều cấm

Thứ tự ưu tiên: **code và trạng thái Git hiện tại → schema/migration hiện hành → bằng chứng môi trường được đọc trực tiếp → tài liệu này → lịch sử chat**. Phân biệt rõ “đã có trong code” với “đã chạy/đã áp dụng/đã triển khai”. Migration local không chứng minh migration hosted đã chạy.

- Không tự bịa món, giá, mô tả/nguyên liệu, địa chỉ, ngân hàng, giờ mở cửa, số tồn, ngưỡng cảnh báo hay thông tin Owner. Chỉ dùng dữ liệu có bằng chứng; nếu thiếu thì để trống/đánh dấu chưa xác minh.
- Không đưa secret, token, password, service-role key hoặc giá trị env vào chat, log, commit hay tài liệu. Chỉ báo tên biến và trạng thái có/thiếu.
- Không tạo Owner, đơn, thanh toán, dữ liệu mẫu trên production; không tự chạy migration, đổi RLS/quyền, env, Vercel, Supabase, DNS/domain, deploy, push hoặc commit nếu chưa được yêu cầu rõ.
- File `supabase/migrations/20261211000900_grant_web_application_access.sql` đã được ghi nhận là **untracked** và cần giữ nguyên; không sửa, stage hay commit khi chưa được yêu cầu cụ thể.
- Không bật nhận đơn khi chưa có cấu hình nghiệp vụ, recipe, quy đổi đơn vị và tồn kho thực tế.
- Không dùng dữ liệu/dòng tiền giả để làm dashboard có vẻ hoàn thiện. Không cho client quyết định tổng tiền hoặc trạng thái thanh toán.
- Nếu sửa Next.js, đọc quy tắc tại `apps/customer/AGENTS.md` hoặc `apps/admin/AGENTS.md` và tài liệu Next.js cài trong `node_modules/next/dist/docs/` theo phạm vi app.

## Kiến trúc và công nghệ

- Monorepo pnpm `pnpm@11.25.0`, workspace `apps/*`, `packages/*`.
- Node yêu cầu trong README: 24+.
- `apps/customer`: Next.js 16.5.1 App Router, React 19.3.1, TypeScript, Tailwind 4.
- `apps/admin`: Next.js 16.5.1 App Router, React 19.3.1, TypeScript, Tailwind 4.
- `packages/shared`: `@nha-hat-de/shared`, Supabase SSR/JS clients, schema/types và helper dùng chung.
- Backend được code nhắm tới: Supabase PostgreSQL, Auth, PostgREST/RPC, Storage, RLS. Hosting dự kiến Vercel.
- Root scripts: `pnpm dev`, `pnpm dev:customer` (3000), `pnpm dev:admin` (3001), `pnpm build`, `pnpm lint`. Mỗi app còn script test riêng.
- Repo tại `C:\Projects\Nha_Hat_De`; branch đã kiểm tra `main`; HEAD tại audit là `c085535` (`Complete customer storefront`), khớp `origin/main` theo status local.

## Cấu trúc thư mục

```text
apps/customer/src/app/             Customer route, layout, metadata, robots/sitemap
apps/customer/src/components/      Storefront, checkout, order tracker
apps/customer/src/lib/             Catalog, cart, image, order lookup, accessibility, tests
apps/admin/src/app/                Login, setup/unauthorized và nhóm route Owner
apps/admin/src/app/(owner)/        Dashboard, POS, orders, catalog, tables, inventory, customers, reports, settings, actions/components
apps/admin/src/lib/                VietQR validation và tests
packages/shared/src/supabase/      Browser/server client, env, session proxy, Owner auth
packages/shared/src/schemas/       Zod schemas
supabase/migrations/               SQL schema, RLS, RPC, seed và thay đổi nghiệp vụ
supabase/tests/                    pgTAP security/workflow test suites
supabase/config.toml               Cấu hình Supabase CLI local
 docs/                             Runbook, thiết kế DB, launch docs
```

Lưu ý `README.md`, `apps/customer/README.md` còn nội dung boilerplate/cũ ở một số chỗ. Root README nói chưa cấu hình database/dịch vụ ngoài, trong khi source hiện đã có Supabase; Admin README còn nói POS/options/combo/chi phí đang chờ backend, nhưng source và migration local có nhiều luồng. Đối chiếu code mới nhất trước khi tin các README. Runbook hiện ghi chuỗi local 001–012; staging được apply thủ công, Production có lịch sử riêng và không được suy ra từ source.

## Customer: route và trạng thái

| Route / file | Hành vi code hiện có | Đánh giá |
|---|---|---|
| `/` — `apps/customer/src/app/page.tsx` | Server load public bank transfer config và danh sách bàn, dựng public QR URL, render `Storefront`. | Đã triển khai trong code; runtime/production cần xác minh riêng. |
| Storefront — `src/components/storefront.tsx` | Catalog, card món, biến thể/option, giỏ, đối chiếu giá/catalog thay đổi, checkout, tra cứu đơn, accessibility cho dialog, placeholder ảnh. | UI và logic client hiện có; việc đặt đơn phụ thuộc backend/migration/config và dữ liệu. |
| Checkout/tracker — `src/components/online-checkout.tsx` | Gọi RPC `place_online_order`, gửi idempotency key và dữ liệu khách/fulfillment; hiển thị hướng dẫn chuyển khoản theo snapshot; tra cứu qua `get_public_order_status`. | Tích hợp code có; không chứng minh RPC hosted hoạt động. Không gửi đơn production để thử. |
| `src/lib/catalog.ts` | Đọc public store settings, categories, active products, variants/options/combos/combo items từ Supabase. | Có trong code; cần schema/PostgREST public grants phù hợp. |
| `src/lib/cart.ts` | Tính giá từ catalog, ràng buộc option và số lượng, reconcile cart khi catalog/giá đổi. | Có unit tests; không thay vai trò định giá server. |
| `src/lib/product-image.ts` | Phân tích URL hoặc tham chiếu Storage; storefront thử public URL, signed URL và placeholder. | Hỗ trợ render tham chiếu ảnh; không có Admin UI upload ảnh sản phẩm trong các route đã kiểm tra. |
| `src/lib/order-lookup.ts` | Idempotency/tra cứu token helpers. | Có code; tra cứu thực tế cần RPC hosted. |
| `/robots.txt`, `/sitemap.xml` | `src/app/robots.ts`, `sitemap.ts`. | Được tạo bởi Next metadata routes. Production response 200 chỉ được ghi nhận trong lịch sử trước, chưa kiểm tra lại phiên này. |

Production Customer từng được báo cáo tại `https://nhahatde.vercel.app`, deploy commit `c085535`, HTTP 200. Lịch sử phiên trước ghi menu production có 6 món có giá xác nhận (3 mì cay, 3 đồ ăn vặt), giỏ/checkout UI/tra cứu hiện diện, không gửi đơn. Thông tin đó là bằng chứng lịch sử, không phải kiểm tra production trong đợt audit này. Menu đầy đủ chưa có bằng chứng: chưa đủ đồ uống/topping/combo có giá xác nhận. Không khẳng định storefront sẵn sàng nhận đơn thật.

## Admin: route, nghiệp vụ và trạng thái

Tất cả trang trong `(owner)` gọi guard server-side `getStoreOwnerClient()`; layout kiểm tra Owner trước khi render navigation. Server actions kiểm tra Owner lại và backend/RLS/RPC là lớp bảo vệ bổ sung.

| Route | File / khả năng | Giới hạn hiện tại |
|---|---|---|
| `/` | `src/app/page.tsx` chuyển `/dashboard`. | Không phải dashboard độc lập. |
| `/login` | `src/app/login/page.tsx`, password sign-in Supabase, không có signup. | Cần Auth user đã provision. |
| `/setup-required` | `src/app/setup-required/page.tsx`, báo không xác minh quyền vì Supabase chưa sẵn sàng hoặc profile Owner chưa khả dụng. | Trang lỗi an toàn, không phải lỗi UI chính. |
| `/unauthorized` | Profile hợp lệ nhưng role khác Owner. | Liên kết trở lại login. |
| `/dashboard` | Đơn gần đây, doanh thu, chi phí/COGS từ truy vấn trực tiếp. | Chưa có chart; lợi nhuận cố ý “chưa đủ dữ liệu”; truy vấn/range cần rà soát khi mở rộng. |
| `/pos` | Chọn biến thể, bàn, pickup/dine-in, cash/transfer, gọi `create_pos_order`. | Backend đòi recipe, stock, conversion hợp lệ; không thể coi đã vận hành nếu dữ liệu/backend hosted chưa xác minh. |
| `/orders` | Danh sách đơn/trạng thái; transition order và đối soát chuyển khoản pending thủ công. | RPC hosted cần có; không tự xác nhận chuyển khoản. |
| `/catalog` | Tạo category, sản phẩm/giá (ẩn ban đầu), nhóm option, lựa chọn/trạng thái, combo nháp/cấu hình. Toggle active có kiểm tra variant. | Chưa có chỉnh sửa đầy đủ tên/slug/mô tả/category; không thấy UI/action xóa sản phẩm, upload/thay/xóa ảnh. Không đồng nghĩa CRUD hoàn chỉnh. |
| `/tables` | Liệt kê bàn/phiên, mở, gộp, tách, chuyển và đóng phiên qua RPC. | Bàn cần được cấu hình; RPC hosted chưa xác minh. |
| `/inventory` | Nguyên liệu, conversion, append-only inventory ledger, recipe phiên bản, tồn khả dụng/đang giữ, ngưỡng Owner, lịch sử. | Đòi dữ liệu đúng và RPC/schema. Không có số tồn seeded theo tài liệu DB. |
| `/customers` | Danh sách 100 hồ sơ gần đây. | Lịch sử mua hiển thị placeholder “chưa có truy vấn”. |
| `/reports` | 30 ngày: doanh thu đơn completed, COGS ledger, expenses; ghi chi phí. | Không có tổng hợp/biểu đồ/xuất CSV; lợi nhuận luôn chưa đủ dữ liệu. |
| `/settings` | Cửa hàng/giờ/timezone, bật nhận đơn, tài khoản chuyển khoản, upload QR VietQR đã xác thực, bật/tắt transfer. | Không nhập thông tin ngân hàng nếu Owner chưa cung cấp. DB/RPC/Storage hosted cần xác minh. |

### Cách vào Admin hợp lệ và chẩn đoán lỗi đã chụp

1. Mở `https://<admin-domain>/login` (deployment URL cũng được nếu là deployment Admin đúng), đăng nhập bằng Auth user đã tồn tại do chủ dự án tạo/invite. App không có đăng ký Owner công khai.
2. Supabase project phải đúng với cấu hình Admin. Code yêu cầu `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`; local `.env.local` của cả Customer và Admin tồn tại và hai biến này có giá trị theo kiểm tra chỉ trạng thái, không đọc giá trị. Vercel env chưa được kiểm tra.
3. Auth user cần profile trong `public.profiles` với `role='owner'`; role lấy từ DB/RLS, không lấy từ metadata do client đặt. Không tự tạo hoặc nâng quyền.
4. Luồng code: proxy refresh cookie → `getStoreOwnerAccess()` gọi `auth.getUser()` → đọc `profiles.role` → Owner mới được vào `/dashboard`.
5. Trạng thái `unauthenticated` chuyển `/login`; `forbidden` chuyển `/unauthorized`; lỗi thiếu env/exception, lỗi `getUser()` hoặc lỗi đọc profile trả `unavailable` và layout chuyển `/setup-required`.
6. Vì thế nội dung ảnh phù hợp với nhánh `unavailable`; chưa thể kết luận là thiếu Owner hay Supabase hỏng. Kiểm tra tiếp theo hợp lệ là xác minh URL project và hai biến env trong Vercel Admin (chỉ người có quyền xem), deployment/project root đúng `apps/admin`, sau đó kiểm tra Auth user/profile Owner trong đúng Supabase project bằng quyền quản trị được cấp. Chỉ xem dữ liệu, không sửa cấu hình/quyền. Đăng nhập tài khoản thường sẽ dẫn `/unauthorized`, không phải setup-required.

Trong bối cảnh người dùng nêu: Admin project Vercel từng được gọi `nhahatde-admin`, Admin URL kết thúc `/setup-required`, Supabase ref được nêu là `gzskvmhgillocxzifjxb`, domain dự kiến `admin.nhahatde.vn`. Đây là thông tin người dùng/lịch sử, chưa được kết nối dashboard để xác nhận trong audit.

## Shared package và tích hợp

`packages/shared/src/supabase/env.ts` chỉ đọc hai biến public Supabase nêu trên. `client.ts` dùng `createBrowserClient`, `server.ts` dùng cookie-aware `createServerClient`, `proxy.ts` refresh session. `auth.ts` kiểm tra `auth.getUser()` rồi select role từ `profiles`; các trạng thái phân biệt owner/unauthenticated/forbidden/unavailable. Không thấy service-role key được dùng trong source đã kiểm tra.

`packages/shared/src/schemas/schema.ts` định nghĩa validation schema dùng chung; `types/brand.ts`, `utils/assert-never.ts` chứa type/helper. Shared package không phải backend riêng: cả hai app gọi cùng project Supabase; Customer chỉ đọc public catalog và gọi checkout/tracking RPC, Admin đọc/ghi qua Owner session, RLS và các RPC.

## Supabase schema, migration, RLS, RPC, Storage

SQL local hiện có 13 file theo thứ tự:

1. `20261210000100_initial_store_schema.sql`
2. `20261211000100_order_and_inventory_workflows.sql`
3. `20261211000200_confirmed_menu_seed.sql`
4. `20261211000300_harden_order_write_permissions.sql`
5. `20261211000400_restrict_owner_order_rpc_exec.sql`
6. `20261211000500_restrict_owner_rpc_exec.sql`
7. `20261211000600_save_product_recipes.sql`
8. `20261211000700_bank_transfer_settings.sql`
9. `20261211000800_storefront_operational_settings.sql`
10. `20261211000900_grant_web_application_access.sql` — untracked, giữ nguyên.
11. `20261211001000_secure_table_qr_and_anonymous_checkout.sql` — staging đã apply.
12. `20261211001100_basic_sellability_and_optional_recipes.sql` — staging đã apply.
13. `20261211001200_restore_optional_combo_component_recipes.sql` — staging đã apply.

Bảng khởi tạo trong migration 1: `profiles`, `store_settings`, `categories`, `products`, `product_variants`, `option_groups`, `options`, `product_option_groups`, `combos`, `combo_items`, `customers`, `dining_tables`, `table_sessions`, `table_session_tables`, `orders`, `order_items`, `order_status_events`, `payments`, `payment_events`, `promotions`, `promotion_redemptions`, `idempotency_keys`, `ingredients`, `recipes`, `recipe_items`, `inventory_ledger`, `expenses`, `audit_logs`. Các migration workflow/config bổ sung `order_stock_reservations`, `ingredient_unit_conversions`, `bank_transfer_settings`, cùng cấu hình ngưỡng stock/storefront fields/views theo migration cụ thể. Kiểm tra SQL migration trước khi dựa vào chi tiết cột.

Enums chính: order channel/status, fulfillment, payment method/status, session status, inventory movement type, promotion discount type. Tiền là VND integer/bigint; order item giữ snapshot tên/option/giá. Đơn online dùng token hash cho tracking; không lộ ID tuần tự hoặc token thô. Inventory ledger append-only; tồn là tổng movement trừ reservation. Migration seed dùng dữ liệu giá đã xác nhận; không suy diễn món chưa có giá. `docs/database-design.md` mô tả invariants và các workflow chi tiết.

RPC cốt lõi trong SQL: `place_online_order`, `get_public_order_status`, `create_pos_order`, `_create_order_core`, `transition_order`, `transition_payment`, `open_table_session`, `transition_table_session`, `merge_table_sessions`, `split_table_from_session`, `move_table_between_sessions`, `post_inventory_movement`, `save_product_recipe`, `save_bank_transfer_settings`, `set_bank_transfer_enabled`, `create_combo_draft`, `save_combo_configuration`, cùng helper inventory/private functions. Đọc migration cụ thể để xác nhận chữ ký và quyền trước khi gọi.

RLS được bật trong migration và policy dựa trên helper Owner `is_store_owner()`; public catalog chỉ đọc dữ liệu active, còn operational tables bị giới hạn. Ghi order/ledger/state qua RPC transaction/idempotency thay vì direct browser writes. Production đã được kiểm tra read-only cho `profiles`, Auth user và migration history; các object/grants khác chưa được rà toàn bộ. Migration 009 có trong migration ledger Production nhưng file local vẫn untracked; giữ nguyên, không stage hoặc sửa.

Views công khai theo migration: `storefront_settings`, `storefront_bank_transfer`, `storefront_tables`; không expose private store settings. Storage migration có bucket `payment-qr` đọc public cho ảnh hướng dẫn thanh toán nhưng mutation Owner-only và giới hạn MIME/2MB theo tests/migration. Ảnh sản phẩm không có CRUD Admin đã xác minh; không suy ra có bucket sản phẩm.

Business flow trong code/schema: checkout guest → server RPC kiểm tra catalog/giá, tạo order snapshot/idempotency, reservation/payment pending, tokenized tracking; Owner nhận/chuyển trạng thái; accept tiêu thụ stock theo recipe; cancellation tạo reversal; chuyển khoản chỉ captured khi Owner đối soát; dine-in gắn table session; POS dùng cùng catalog/backend. Các luồng chỉ được khẳng định đã chạy nếu có kiểm tra thực tế riêng.

## Dữ liệu nghiệp vụ có căn cứ và chưa có

Tài liệu migration/DB design ghi menu có sáu món giá xác nhận: mì cay hải sản 45.000đ, mì cay bò 42.000đ, mì cay xúc xích 38.000đ, khoai tây chiên 25.000đ, cá viên chiên 25.000đ, phô mai que 30.000đ. Combo 2 ly trà sữa 60.000đ được biết trong lịch sử nhưng local seed giữ inactive đến khi cấu hình thành phần/recipe. Tên 6 đồ uống và 2 topping từng được nêu, nhưng chưa có giá được xác minh trong lịch sử truy xuất. Không đưa chúng vào giá bán.

Docs local ghi giờ 10:00–23:00 và phone 0373000300 là dữ liệu đã cung cấp; verify database/runtime trước khi dùng. Chưa được cung cấp/xác minh địa chỉ cửa hàng, chi tiết tài khoản ngân hàng, recipe/nguyên liệu/định mức, quy đổi, opening stock/cost, threshold, thuế/phí, provider thanh toán/webhook. Store seed nhận đơn online off; không bật cho đến khi Owner xác nhận và cấu hình đủ.

## Deploy, môi trường và kiểm chứng

Repo target apps phù hợp với cấu hình Vercel dự kiến: project Customer root `apps/customer`; project Admin được lịch sử nêu `nhahatde-admin` và cần root `apps/admin`. Project ref Supabase người dùng nêu: `gzskvmhgillocxzifjxb`. Domain dự kiến customer `nhahatde.vn`, admin `admin.nhahatde.vn`; Customer Vercel `nhahatde.vercel.app` từng báo Ready. Các mục này chưa được kiểm tra trực tiếp trong Vercel/DNS/Supabase trong audit; không tuyên bố trạng thái hiện tại.

Hai `.env.local` tồn tại, biến URL và publishable key được khai báo có giá trị cho cả app. Giá trị tuyệt đối không đọc/ghi ra. `.env.local` được ignore theo lịch sử; kiểm tra `git check-ignore` trước khi thay đổi.

Scripts tests hiện có:
- Customer: `pnpm --filter @nha-hat-de/customer test` — `src/lib/customer.test.mjs` (cart/catalog/image/order helper tests).
- Admin: `pnpm --filter @nha-hat-de/admin test:bank-transfer` — `src/lib/vietqr.test.mjs`.
- Supabase: `supabase/tests/database_security.test.sql` và `business_workflows.test.sql` (pgTAP; local Supabase/database cần thiết).
- Lint/build: `pnpm lint`, `pnpm build` ở root.

Không chạy build/test trong audit này. Trạng thái Git có `node_modules` và `pnpm-lock.yaml`. Lịch sử phiên trước báo Customer lint, TypeScript, build và 8/8 unit tests đạt trước commit `c085535`; đây không phải lượt chạy độc lập audit hiện tại. Chưa kiểm tra Admin build/test, DB pgTAP hiện tại, production flows, responsive, browser console, hosted migrations/RLS/Storage, Vercel settings, domain/DNS, profile Owner hay credentials. Không chạy test database trên production.

## Các tồn đọng đã xác minh từ code/repo

1. Admin `/setup-required` chỉ phân loại chung `unavailable`; không ghi diagnostic cụ thể ra UI (đúng hướng an toàn, nhưng gây khó phân biệt lỗi env/Auth/profile). Chưa có dữ liệu đủ để chẩn đoán nguyên nhân production.
2. Admin Catalog chưa phải CRUD đầy đủ: tạo món/giá, toggle active, nhóm option/option và combo có code; thiếu sửa thông tin đầy đủ, xóa có kiểm soát và quản lý/upload ảnh sản phẩm.
3. Customer menu production từng chỉ có 6 món theo lịch sử; dữ liệu menu đầy đủ và giá đồ uống/topping chưa xác minh.
4. Order/POS yêu cầu recipe, unit conversion, cost/stock ledger. Không có recipe hay opening stock seed; đơn thật có thể bị backend từ chối cho đến khi cấu hình đúng.
5. Reports chưa có chart, nhóm theo kỳ, export hoặc truy vấn lịch sử mua; lợi nhuận chưa tính đầy đủ và được báo “chưa đủ dữ liệu”.
6. Production ledger đã xác nhận kết thúc ở 009; 010–012 chưa apply. Chưa xác minh đầy đủ backup/PITR, mọi RPC/Storage grants, Vercel env hoặc deployment target.
7. README/docs có dấu hiệu không đồng bộ với source mới.
8. Không có bằng chứng Admin đã deploy/đăng nhập được hoặc Owner đã provision.

## Quy trình bắt buộc trước khi sửa

1. Đọc yêu cầu, xác nhận phạm vi; chỉ hỏi khi thiếu quyết định nghiệp vụ cần thiết. Không dừng ở kế hoạch nếu người dùng đã yêu cầu thực hiện.
2. `git status --short --branch`, `git diff`, xem untracked và giữ nguyên thay đổi người dùng. Tuyệt đối giữ migration 009 nguyên trạng; không stage/commit.
3. Đọc AGENTS.md trong app liên quan, route/action/component/hook/service hiện hành, shared package và migration/RLS/RPC liên quan. Kiểm tra version/docs cài đặt Next trước khi thay API.
4. Lập luồng dữ liệu Customer/Admin → shared → Supabase; xác định quyền truy cập và ảnh hưởng production. Phân biệt repo/local/hosted.
5. Nếu thiếu giá, recipe, ngân hàng, địa chỉ, tồn hay quy tắc nghiệp vụ, không tự đoán; xây giao diện/config có trạng thái trống hoặc hỏi rõ nếu cần để hoàn thiện an toàn.
6. Thực hiện thay đổi tối thiểu đủ yêu cầu, kiểm tra authorization ở server action và database/RPC/RLS; không dựa vào UI để bảo vệ.
7. Không chạy hành động production có side effect khi chưa được yêu cầu. Không apply migration, seed, tạo đơn hoặc thanh toán để “thử”.

## Kiểm tra và báo cáo sau sửa

Chọn kiểm tra theo phần thay đổi: lint/build TypeScript cho app đã sửa; unit tests Customer/Admin; pgTAP chỉ trên local database; kiểm tra route/UI bằng dữ liệu không ghi production nếu cần. Không tuyên bố test nào đạt nếu chưa chạy; báo nguyên văn phạm vi, kết quả, lệnh, phần bị chặn và lý do. Sau thay đổi schema/RPC, nêu migration và hướng dẫn apply riêng; không tự apply hosted nếu không được yêu cầu.

Báo cáo cuối gồm: thay đổi và file chính; luồng/chức năng đã hoàn thiện; kiểm tra đã chạy và kết quả; thay đổi Git hiện còn; rủi ro/giới hạn và việc cần Owner cung cấp; trạng thái deploy chỉ khi đã xác minh. Cập nhật tài liệu này khi chức năng/route/schema/env/status thay đổi đáng kể, nhưng không ghi secret hay tuyên bố runtime chưa kiểm chứng.

---

**Ngày audit:** 11/12/2026. **Phạm vi:** đọc source, docs, migration, test files, Git status và tên/trạng thái env local; không sửa logic, không kết nối/ghi production, không chạy migration, build hoặc tests.

## Kiểm tra Staging/Production có kiểm soát — 11/12/2026

- Owner đã tạo project Supabase Free `nhahatde-staging`, ref `fhrzlhgmbhwyjhneiosj`, vùng Singapore. Không nâng gói trả phí.
- Staging ban đầu trống. Đã chạy lần lượt migration 001–012 trong SQL Editor, chỉ trên staging. Dashboard SQL Editor không ghi migration ledger; `supabase_migrations.schema_migrations` không tồn tại ở staging. Không dùng `db push` hoặc chạy lại chuỗi migration trên schema này cho đến khi có baseline hợp lệ.
- Migration 011 làm mất nhánh cộng định lượng recipe của các variant thành phần combo. Migration mới `20261211001200_restore_optional_combo_component_recipes.sql` khôi phục reservation của recipe đã cấu hình nhưng vẫn cho phép mặt hàng BASIC không recipe. Đã chạy migration 012 trên staging.
- Test DB đã chạy trong transaction rollback trên staging: `business_workflows.test.sql` 68/68; `database_security.test.sql` 53/53. Test workflow được sửa để kiểm tra đúng quyền SELECT của anon, cô lập assertion đếm POS khỏi đơn BASIC khác, và sửa biểu thức QR sai cú pháp. Không lưu Auth user/order/fixture nào từ test.
- Production ref `gzskvmhgillocxzifjxb` được truy vấn chỉ đọc. Auth user Owner đã tồn tại, email xác minh, có `last_sign_in_at`; profile hiện chưa có dòng nào. `public.profiles` có đúng các cột `id`, `display_name`, `role`, `created_at`, `updated_at`, RLS bật với các policy Owner/self-select. Migration ledger hiện kết thúc ở `20261211000900`; 010–012 chưa áp dụng.
- Admin Production mở `/login`; phiên browser hiện chuyển tới `/unauthorized` với thông báo tài khoản chưa có quyền Owner. Điều này phù hợp với việc profile chưa được tạo, nhưng đường dẫn deployed khác nhánh local hiện tại vốn phân biệt thiếu profile qua `/setup-required`; cần kiểm tra lại sau khi Owner liên kết profile/deploy đúng commit. Không nhập mật khẩu trong lần kiểm tra.
- Production storefront có 13 sản phẩm, 6 đang active; 6/6 variants active. Chưa có cột `is_available`; migration 011 sẽ mặc định cả 6 variant này thành `true`. Nhận đơn online đang tắt; giờ, tên và điện thoại đã cấu hình; chưa có dòng cấu hình chuyển khoản. Không thay đổi dữ liệu Production.
- Chưa thấy backup/PITR restore point được xác minh, nên không apply migration, tạo profile Owner, thay env, push hoặc deploy. Runbook/checklist đã được cập nhật để phản ánh trạng thái thật và tác động 011.

## Cập nhật Owner Authentication — 11/12/2026

Sau audit trên, source local đã được cập nhật để phân biệt:

- Chưa đăng nhập → `/login`.
- Có profile nhưng role không phải Owner → `/unauthorized`.
- Auth user hợp lệ nhưng profile chưa tồn tại → `/setup-required?reason=missing_profile`.
- Lỗi cấu hình, Supabase Auth hoặc truy vấn profile → `/setup-required` với reason cụ thể, không lộ lỗi database/secret ra màn hình.

`profiles` trong migration local có `profiles_single_owner_uq` (partial unique index trên role `owner`), `is_store_owner()` kiểm tra role trong database, và RLS chỉ cho Owner insert/update profile. Không có signup hoặc endpoint bootstrap Owner công khai. Bootstrap an toàn được hướng dẫn qua Supabase Dashboard: mời đúng Auth user, xác minh UUID tại Authentication → Users, xác nhận chưa có Owner và chạy SQL tạo profile trong SQL Editor của đúng project. Không tạo user/role trong code và không gửi password qua chat. Migration/RLS hosted chưa được xác minh.

Thêm helper thuần `packages/shared/src/supabase/owner-access.ts` và unit tests. `apps/admin/src/app/setup-required/page.tsx` hiển thị bước bootstrap khi profile thiếu; trang khác biệt lỗi Auth/cấu hình/query. Không thực hiện bootstrap production.

Kiểm tra sau thay đổi: Owner helper tests 3/3; Customer tests 8/8; Admin VietQR tests 5/5; Admin ESLint và TypeScript đạt; Admin build đạt. pgTAP chưa chạy vì Supabase CLI không có trong PATH. `database_security.test.sql` được bổ sung assertion tự nâng role và chặn Owner thứ hai, nhưng chưa thực thi.

QR bàn được triển khai trong migration 010 local/staging: database lưu hash token, Owner RPC rotate/revoke, resolver xác minh token và checkout không nhận UUID bàn làm bằng chứng. Production chưa apply migration 010; không khẳng định QR đã hoạt động trên production.

Thay đổi vẫn chưa stage/commit. Migration `20261211000900_grant_web_application_access.sql` được giữ nguyên. Không deploy, không push, không thay đổi production.

## Tiếp tục hoàn thiện local — 11/12/2026

Yêu cầu vận hành mới yêu cầu BASIC inventory, menu editable, QR bàn an toàn, ẩn danh và order/payment operations. Giữ nguyên các thay đổi đã có trước lượt này. Audit xác nhận branch `main`, HEAD `c085535`, không có staged diff. SHA-256 hiện tại: migration 009 `99E9F3C6A85933B1EE7585F1DD54917892170C1719F1B675D85071C20F38C013`, migration 010 `C7190F450DE214BE0931522E982FB71275B6C1ECDB65788299310F01C5A04ED2`, migration 011 `4EEE8C3318459B7A1CC83452FA064DCC835862E59A19A35B1F3BA4003C962294`. Nội dung 009 chỉ cấp grants cho bảng/view; RLS/policies hiện có là ranh giới. File vẫn untracked, không sửa/stage.

Migration 010 local thêm hash token QR, Owner RPC rotate/revoke, resolver công khai, chuyển order API khỏi table UUID và bỏ contact bắt buộc. Audit source phát hiện order `_create_order_core` yêu cầu recipe toàn phần, và dine-in order bị constraint check trước khi wrapper gắn phiên bàn. Migration 011 local-proposed thêm variant `is_available`, giữ recipe/reservation cho những món đã cấu hình nhưng không bắt buộc recipe cho BASIC, giữ invariant dine-in bằng constraint trigger trì hoãn đến cuối transaction, kiểm tra menu/contact khi nhận đơn online và để mọi thanh toán pending đến lúc Owner xác nhận.

Admin local đã có chỉnh tên/mô tả/slug/category sản phẩm, thêm/sửa phiên bản, giá, trạng thái bán/hết hàng; POS bỏ món hết hàng. Trang đơn có filter trạng thái/ngày và phân trang 100 hàng. Customer loại khỏi catalog các variant hết hàng và scrub QR hash khỏi URL sau khi backend trả lời. Chưa triển khai upload ảnh sản phẩm; migration/storage hiện xác nhận bucket `payment-qr` chứ chưa đủ căn cứ cho bucket ảnh sản phẩm.

Kiểm tra thực chạy trong lượt này: `pnpm lint` đạt; Customer TypeScript đạt; Admin TypeScript đạt; `pnpm build` đạt cho Customer/Admin; Customer unit tests 8/8; Admin VietQR tests 5/5; Shared Owner auth tests 3/3. Ban đầu Customer tests phát hiện fixtures thiếu cờ `isAvailable`; đã cập nhật fixture và chạy lại thành công. `supabase`, `docker`, `psql`, `pg_prove`, `sqlfluff` và `vercel` CLI không có trong PATH, nên Supabase migration lint/dry-run, pgTAP và staging E2E chưa chạy được. Không có `.vercel/project.json` trong repo. Local env name check: Supabase URL/key có trong cả hai `.env.local`; `NEXT_PUBLIC_CUSTOMER_SITE_URL` thiếu trong Admin. Không đọc/hiển thị giá trị env. Production env chưa được kiểm tra.

Kiểm tra cuối: `git diff --check` exit 0; branch vẫn `main`; staged file rỗng. Toàn bộ thay đổi hiện vẫn là local modified/untracked, bao gồm cả các thay đổi đã có từ trước audit và `.codex_write_probe` được bảo toàn. Chưa commit, push, apply migration, gọi dashboard, tạo dữ liệu production, hay deploy. Launch checklist/runbook nêu migration list 009–011 cần review hash/history trước production. Production preflight không đạt do CLI/dashboard/database evidence không có; vì vậy chưa lập migration/deployment approval list.

## Checkout web khách — 12/12/2026

Customer checkout tách khỏi drawer giỏ để biên nhận đơn/QR chuyển khoản không chiếm form của đơn tiếp theo. Storefront hiển thị Giỏ hàng + Thanh toán luôn hiện (header desktop, action bar mobile); phần checkout chọn nơi thanh toán: tại bàn hoặc mang đi. Bàn mặc định theo QR và có thể đổi qua danh sách dạng group box. Đơn mang đi dùng chuyển khoản đã cấu hình và chỉ hiện QR/số tiền/nội dung đơn sau khi gửi; không có cấu hình chuyển khoản thì hiển thị rõ trả tiền khi nhận. Form yêu cầu ít nhất số điện thoại hoặc email theo ràng buộc online order. Tổng unpaid table chỉ đọc qua RPC aggregate; không tự capture payment hay chỉnh order.

Migration `20261212000800_storefront_table_balance.sql` được áp dụng trên Supabase Production ngày 12/12/2026 theo chỉ đạo của Owner: cập nhật resolver QR trả `table_id`, thêm RPC tổng unpaid theo phiên bàn; không ghi dữ liệu đơn hàng/thanh toán/menu/kho. Dashboard SQL Editor báo Success; `NOTIFY pgrst, 'reload schema'` chạy thành công; truy vấn kiểm tra xác nhận online-order/QR/balance RPC cùng quyền execute của anon/authenticated. Dashboard báo project Free và không có backup; không có điểm khôi phục được xác minh trước khi chạy. Migration ledger mới nhất quan sát được vẫn là `20261212000700` vì SQL Editor không tự ghi migration history; đối chiếu ledger/schema trước khi chạy `db push`, tuyệt đối không replay 008.

Customer build và TypeScript đạt sau khi sửa checkout; lint/E2E trình duyệt chưa chạy. Source checkout và migration còn thay đổi local cho tới khi commit/push/deploy Vercel hoàn tất.
