import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "EditPDF — Editor PDF Gratis ala Microsoft Word & Adobe Acrobat",
  description:
    "Edit teks PDF secara langsung, atur folder dokumen, simpan koleksi tanda tangan, dan konversi Word (.docx) ↔ PDF gratis di browser dengan Rust & WebAssembly.",
  icons: {
    icon: [
      { url: "/favicon.svg", type: "image/svg+xml" },
    ],
    shortcut: "/favicon.svg",
    apple: "/favicon.svg",
  },
};

export const viewport: Viewport = {
  themeColor: "#2b579a",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id" suppressHydrationWarning>
      <body className="antialiased selection:bg-blue-500/20 selection:text-[#1b5ebe] dark:selection:text-blue-300">
        {children}
      </body>
    </html>
  );
}
