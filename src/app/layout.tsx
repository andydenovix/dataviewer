import type { Metadata } from "next";
import { Roboto } from "next/font/google";
import "./globals.css";
import { AuthProvider } from "@/lib/AuthContext";
import { Navbar } from "@/components/Navbar";
import { ScopeProvider } from "@/lib/ScopeContext";

// CellDrop v2 type: Roboto (variable, so the design's 600 "SemiBold" renders true).
const roboto = Roboto({
  variable: "--font-roboto",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Data Vault | DeNovix",
  description: "Streamlined storage and visualization for lab spectrophotometry data.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`h-full antialiased ${roboto.variable}`}
    >
      <body className="min-h-full flex flex-col font-sans bg-surface-bg text-slate-900">
        <AuthProvider>
          <ScopeProvider>
            <Navbar />
            {children}
          </ScopeProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
