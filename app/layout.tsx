import type { ReactNode } from "react";

export const metadata = { title: "Wnusio" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pl">
      <body>{children}</body>
    </html>
  );
}
