import type { Metadata } from "next";
import { getCustomerSiteUrl } from "@/lib/site";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: getCustomerSiteUrl(),
  title: "NHÀ HẠT DẺ | Món ngon, ngày thêm vui",
  description: "Khám phá thực đơn NHÀ HẠT DẺ. Menu và giá được tải trực tiếp từ hệ thống cửa hàng.",
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    locale: "vi_VN",
    siteName: "NHÀ HẠT DẺ",
    title: "NHÀ HẠT DẺ | Món ngon, ngày thêm vui",
    description: "Khám phá thực đơn NHÀ HẠT DẺ. Menu và giá được tải trực tiếp từ hệ thống cửa hàng.",
    url: "/",
  },
  twitter: { card: "summary" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="vi">
      <body>{children}</body>
    </html>
  );
}
