import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "NHÀ HẠT DẺ | Món ngon, ngày thêm vui",
  description: "Khám phá thực đơn NHÀ HẠT DẺ. Menu và giá được tải trực tiếp từ hệ thống cửa hàng.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="vi">
      <body>{children}</body>
    </html>
  );
}
