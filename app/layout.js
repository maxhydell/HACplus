"use client";

import { Suspense } from "react";
import { Inter } from "next/font/google";
import { usePathname } from "next/navigation";
import Footer from "@/components/Footer";
import Header from "@/components/Header";
import ScrollToTop from "@/components/ScrollToTop";
import Loader from "@/components/ui/Loader";
import { Providers } from "./providers";
import "../styles/index.css";

const inter = Inter({ subsets: ["latin"] });

export default function RootLayout({ children }) {
  const pathname = usePathname();
  const isPrototypeRoute = pathname === "/prototype" || pathname.startsWith("/prototype/");

  return (
    <html suppressHydrationWarning lang="en">
      <head />

      <body className={`bg-[#FCFCFC] dark:bg-black ${inter.className}`}>
        <Providers>
          <Suspense fallback={<Loader />}>
            {!isPrototypeRoute && !pathname.includes("/dashboard") ? <Header /> : null}
            {children}
            {!isPrototypeRoute && !pathname.includes("/dashboard") ? <Footer /> : null}
            {!isPrototypeRoute ? <ScrollToTop /> : null}
          </Suspense>
        </Providers>
      </body>
    </html>
  );
}
