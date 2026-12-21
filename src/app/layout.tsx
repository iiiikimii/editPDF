import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "EditPDF Studio — Free Web PDF Editor & Document Workspace",
  description:
    "Modern, fast, free Adobe Acrobat alternative powered by Rust & WebAssembly. Edit PDFs, organize folders, write Word-like documents, and convert DOCX ↔ PDF right in your browser.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="antialiased selection:bg-indigo-500/20 selection:text-indigo-700 dark:selection:text-indigo-300">
        {children}
      </body>
    </html>
  );
}
