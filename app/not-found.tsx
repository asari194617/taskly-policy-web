import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "ページが見つかりません",
};

export default function NotFound() {
  return (
    <main id="main" className="home-main">
      <div className="eyebrow">404</div>
      <h1>ページが見つかりません</h1>
      <p>URL を確認してください。</p>
      <p>
        <a href="/">ポリシー一覧に戻る</a>
      </p>
    </main>
  );
}
