import type { Metadata } from "next";
import Image from "next/image";
import type { ReactNode } from "react";
import { Link } from "../components/dads/Link";
import "@digital-go-jp/design-tokens/dist/tokens-simple.css";
import "./styles.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://policies.taskly.iy0306.com"),
  title: { default: "Taskly ポリシー", template: "%s | Taskly ポリシー" },
  description: "Tasklyのサービスに関する規約とポリシーの公開版・保存版。",
  robots: { index: false, follow: true },
  other: {
    "agent:endpoint": "https://policies.taskly.iy0306.com/.well-known/search?q={query}",
    "agent:method": "GET",
    "agent:instructions":
      "Search the titles and descriptions of currently effective Taskly policies.",
    "agent:documentation": "https://policies.taskly.iy0306.com/",
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ja">
      <head>
        <meta name="color-scheme" content="light dark" />
      </head>
      <body>
        <a className="skip-link" href="#main">
          本文へ移動
        </a>
        <header className="site-header">
          <div className="header-inner">
            <a className="brand" href="/" aria-label="Taskly ポリシー トップ">
              <Image
                className="brand-logo"
                src="/taskly-logo.svg"
                width={558}
                height={160}
                alt=""
              />
              <span className="brand-secondary">ポリシー</span>
            </a>
          </div>
        </header>
        <noscript>
          <p>
            JavaScript を利用できない場合は、<a href="/llms.txt">Markdown 版の文書一覧</a>
            から本文を読めます。
          </p>
        </noscript>
        {children}
        <footer className="site-footer">
          <div className="footer-inner">
            <span>© Taskly</span>
            <Link href="https://taskly.iy0306.com/">課題管理サービスへ</Link>
            <Link href="https://github.com/asari194617/taskly-policy">GitHub</Link>
          </div>
        </footer>
      </body>
    </html>
  );
}
