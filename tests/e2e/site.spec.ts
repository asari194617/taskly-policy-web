import { readFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { expect, type Locator, test } from "@playwright/test";

const catalog = JSON.parse(readFileSync("content/catalog.json", "utf8")) as {
  current: Record<string, string>;
  documents: Record<string, { title: string; versions: Record<string, object> }>;
};

const slugs = ["terms", "privacy", "security", "continuity"] as const;

test("home lists all four policies and excludes indexing", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Taskly の規約とポリシー" })).toBeVisible();
  for (const slug of slugs) {
    await expect(page.locator(`a[href="/${slug}/"]`).first()).toBeVisible();
  }
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await expect(page.locator("main h1")).toHaveCount(1);
});

test("account data guide is accessible from the policy home", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: /退会後のデータ取扱い/ }).click();
  await expect(page).toHaveURL(/\/account-data\/$/);
  await expect(page.getByRole("heading", { name: "退会後のデータ取扱い", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "保存と消去" })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "開示・訂正・利用停止・消去の請求" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Account closure and data requests" }),
  ).toBeVisible();
  await expect(page.locator("section[lang=en]")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page
    .getByRole("navigation", { name: "パンくずリスト" })
    .getByRole("link", { name: "ポリシー一覧" })
    .click();
  await expect(page.getByRole("heading", { name: "Taskly の規約とポリシー" })).toBeVisible();
});

test("current privacy policy links to the account guide after its text", async ({ page }) => {
  await page.goto("/privacy/");
  const related = page.getByRole("region", { name: "関連情報" });
  await expect(related).toBeVisible();
  await expect(page.locator('.policy-content a[href="/account-data/"]')).toHaveCount(0);
  await related.getByRole("link", { name: "退会後のデータ取扱い" }).click();
  await expect(page).toHaveURL("/account-data/");
  await expect(page.getByRole("heading", { name: "退会後のデータ取扱い", level: 1 })).toBeVisible();
});

test("account guide keeps all four section links when reflowed", async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/account-data/");
  if (isMobile) {
    const summary = page.locator(".mobile-toc summary");
    await expect(summary).toBeVisible();
    await summary.press("Enter");
  }
  const links = page.locator('main a[href^="#"]:visible');
  await expect(links).toHaveCount(4);
  for (const id of ["closure", "retention", "requests", "english"]) {
    const link = page.locator(`a[href="#${id}"]:visible`);
    const heading = page.locator(`h2#${id}`);
    await expect(link).toHaveText(await heading.innerText());
    if (id === "english") await expect(link).toHaveAttribute("lang", "en");
    await link.press("Enter");
    await expect(page).toHaveURL(`/account-data/#${id}`);
    await expect(heading).toBeInViewport();
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

for (const slug of slugs) {
  test(`current ${slug} route has a readable document and TOC`, async ({ page, isMobile }) => {
    await page.goto(`/${slug}/`);
    await expect(
      page.getByRole("heading", { name: catalog.documents[slug].title, level: 1 }),
    ).toBeVisible();
    await expect(page.getByText(`版 ${catalog.current[slug]}`)).toBeVisible();
    await expect(page.getByRole("navigation", { name: "パンくずリスト" })).toBeVisible();
    if (isMobile) {
      const toc = page.locator("details.mobile-toc");
      await expect(toc.locator("summary")).toBeVisible();
      await toc.locator("summary").click();
      await expect(toc.locator("a").first()).toBeVisible();
    } else {
      await expect(
        page.getByRole("complementary", { name: "ページ内目次" }).locator("a").first(),
      ).toBeVisible();
    }
    await expect(page.getByRole("link", { name: "Markdown で読む" })).toHaveAttribute(
      "href",
      `/${slug}/${catalog.current[slug]}.md`,
    );
  });

  for (const version of Object.keys(catalog.documents[slug].versions)) {
    test(`fixed ${slug} ${version} HTML and Markdown routes`, async ({ page, request }) => {
      await page.goto(`/${slug}/${version}/`);
      await expect(
        page.getByRole("heading", { name: catalog.documents[slug].title, level: 1 }),
      ).toBeVisible();
      await expect(page.getByText(`版 ${version}`)).toBeVisible();
      await expect(page).toHaveTitle(new RegExp(catalog.documents[slug].title));
      await expect(page.getByRole("region", { name: "関連情報" })).toHaveCount(0);
      const markdown = await request.get(`/${slug}/${version}.md`);
      expect(markdown.status()).toBe(200);
      expect(markdown.headers()["content-type"]).toContain("text/markdown");
      expect(await markdown.text()).toContain(`# ${catalog.documents[slug].title}`);
      expect(await markdown.text()).not.toContain("<empty-block/>");
      expect(markdown.headers()["x-robots-tag"]).toContain("noindex");
    });
  }
}

test("theme follows the operating system", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  await expect(page.getByRole("button", { name: /テーマ/ })).toHaveCount(0);
  const dark = await page
    .locator("html")
    .evaluate((element) => getComputedStyle(element).colorScheme);
  expect(dark).toBe("dark");
  await page.emulateMedia({ colorScheme: "light" });
  const light = await page
    .locator("html")
    .evaluate((element) => getComputedStyle(element).colorScheme);
  expect(light).toBe("light");
  await expect(page.locator("img.brand-logo")).toBeVisible();
});

async function checkFocusContrast(target: Locator, text = target) {
  await target.focus();
  await expect(target).toBeFocused();
  const color = await text.evaluate((node) => getComputedStyle(node).color);
  const background = await target.evaluate((node) => getComputedStyle(node).backgroundColor);
  function luminance(rgb: string) {
    const channels = rgb.match(/^rgb\((\d+), (\d+), (\d+)\)$/);
    if (!channels) throw new Error(`Expected opaque sRGB, got ${rgb}`);
    const [red, green, blue] = channels.slice(1).map((channel) => {
      const value = Number(channel) / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  }
  const [dark, light] = [luminance(color), luminance(background)].sort((a, b) => a - b);
  expect((light + 0.05) / (dark + 0.05), `${color} on ${background}`).toBeGreaterThanOrEqual(4.5);
}

for (const colorScheme of ["dark", "light"] as const) {
  test(`focused controls have readable text in ${colorScheme} mode`, async ({ page, isMobile }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto("/");
    await page.keyboard.press("Tab");
    await checkFocusContrast(page.locator(".skip-link"));
    const link = page.getByRole("link", { name: /利用規約/ });
    await checkFocusContrast(link, link.locator(".index-copy > span"));
    await page.goto("/privacy/");
    await checkFocusContrast(page.getByRole("link", { name: "現行版" }));
    if (isMobile) await checkFocusContrast(page.locator(".mobile-toc summary"));
    await checkFocusContrast(page.locator('.policy-content a[href^="mailto:"]').first());
  });
}

test("history opens a diff against the previous version", async ({ page }) => {
  await page.goto("/privacy/");
  await page
    .getByRole("navigation", { name: "文書のリンク" })
    .getByRole("link", { name: "改定履歴" })
    .click();
  await expect(page.getByRole("heading", { name: "プライバシーポリシーの改定履歴" })).toBeVisible();
  await page.getByRole("link", { name: "前の版との差分を見る" }).click();
  await expect(page.getByRole("heading", { name: "版 2026-09-23.1 の変更" })).toBeVisible();
  await expect(page).toHaveTitle(/プライバシーポリシー 2026-09-23.1の変更/);
  await expect(
    page.getByRole("region", { name: "Markdown の変更差分" }).locator(".diff-added").first(),
  ).toBeVisible();
  const diffOverflows = await page
    .getByRole("region", { name: "Markdown の変更差分" })
    .evaluate((element) => element.scrollWidth > element.clientWidth);
  expect(diffOverflows).toBe(false);
});

test("source artifact is hidden from the security page", async ({ page }) => {
  await page.goto("/security/");
  await expect(page.getByText("<empty-block/>")).toHaveCount(0);
});

test("version query redirects to the immutable document URL", async ({ page }) => {
  await page.goto("/terms/?v=2026-09-22.1");
  await expect(page).toHaveURL(/\/terms\/2026-09-22\.1\/$/);
  await expect(page.getByRole("heading", { name: "利用規約", level: 1 })).toBeVisible();
});

test("Release history shows the current snapshot and its previous version", async ({ page }) => {
  await page.goto("/versions/");
  await expect(page).toHaveTitle("版履歴 | Taskly ポリシー");
  await expect(page.getByRole("heading", { name: "版履歴", level: 1 })).toBeVisible();
  await expect(page.getByText("v2026-09-23.1-import")).toBeVisible();
  await expect(page.getByText("v2026-09-22.1-import")).toBeVisible();
  await page.getByRole("link", { name: "この版の文書を見る" }).first().click();
  await expect(page).toHaveTitle("版 v2026-09-23.1-import の文書一覧 | Taskly ポリシー");
  await expect(page.getByRole("heading", { name: "版 v2026-09-23.1-import" })).toBeVisible();
  await expect(page.getByRole("link", { name: /プライバシーポリシー/ })).toHaveAttribute(
    "href",
    "/privacy/2026-09-23.1/",
  );
});

test("Release query selects a frozen policy snapshot", async ({ page }) => {
  await page.goto("/?v=v2026-09-22.1-import");
  await expect(page).toHaveURL(/\/versions\/v2026-09-22\.1-import\/$/);
  await expect(page).toHaveTitle("版 v2026-09-22.1-import の文書一覧 | Taskly ポリシー");
  await expect(page.getByRole("heading", { name: "版 v2026-09-22.1-import" })).toBeVisible();
  await page.goto("/privacy/?v=v2026-09-22.1-import");
  await expect(page).toHaveURL(/\/privacy\/2026-09-22\.1\/$/);
});

test("documents link to all releases containing that exact revision", async ({ page }) => {
  await page.goto("/terms/");
  const releases = page.getByRole("region", { name: "この文書を収録した公開版" });
  await expect(releases.getByRole("link")).toHaveCount(2);
  await releases.getByRole("link", { name: /v2026-09-23.1-import/ }).click();
  await expect(page).toHaveURL("/versions/v2026-09-23.1-import/");
  await page.goto("/privacy/2026-09-22.1/");
  await expect(releases.getByRole("link")).toHaveCount(1);
  await releases.getByRole("link", { name: /v2026-09-22.1-import/ }).click();
  await expect(page).toHaveURL("/versions/v2026-09-22.1-import/");
});

test("unknown route is a real 404", async ({ page }) => {
  const response = await page.goto("/does-not-exist/");
  expect(response?.status()).toBe(404);
  await expect(page).toHaveTitle("ページが見つかりません | Taskly ポリシー");
  await expect(page.getByRole("heading", { name: "ページが見つかりません" })).toBeVisible();
  await page.getByRole("link", { name: "ポリシー一覧に戻る" }).click();
  await expect(page).toHaveURL("/");
});

test("small screen has no horizontal overflow", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Mobile viewport only");
  await page.goto("/terms/");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  expect(overflow).toBe(false);
});

test("capture review screenshots", async ({ page, isMobile }) => {
  await mkdir("docs/screenshots", { recursive: true });
  await page.emulateMedia({ colorScheme: isMobile ? "dark" : "light" });
  const prefix = isMobile ? "mobile-dark" : "desktop-light";
  await page.goto("/");
  await expect(page.getByRole("link", { name: "利用規約" })).toBeVisible();
  await page.screenshot({ path: `docs/screenshots/${prefix}-home.png`, fullPage: true });
  await page.goto("/versions/");
  await expect(page.getByRole("heading", { name: "版履歴", level: 1 })).toBeVisible();
  await page.screenshot({ path: `docs/screenshots/${prefix}-releases.png`, fullPage: true });
  await page.goto("/versions/v2026-09-22.1-import/");
  await expect(page.getByRole("heading", { name: "版 v2026-09-22.1-import" })).toBeVisible();
  await page.screenshot({
    path: `docs/screenshots/${prefix}-release-snapshot.png`,
    fullPage: true,
  });
  await page.goto("/");
  await page.getByRole("link", { name: "利用規約" }).focus();
  await page.screenshot({ path: `docs/screenshots/${prefix}-focus.png`, fullPage: false });
  await page.goto("/privacy/");
  await expect(page.getByRole("heading", { name: "プライバシーポリシー", level: 1 })).toBeVisible();
  await page.screenshot({ path: `docs/screenshots/${prefix}-runtime-title.png`, fullPage: false });
  await page.goto("/terms/?v=2026-09-22.1");
  await expect(page.getByRole("heading", { name: "利用規約", level: 1 })).toBeVisible();
  await page.screenshot({ path: `docs/screenshots/${prefix}-version-query.png`, fullPage: false });
  await page.screenshot({ path: `docs/screenshots/${prefix}-privacy.png`, fullPage: true });
  await page.screenshot({ path: `docs/screenshots/${prefix}-runtime-privacy.png`, fullPage: true });
  await page.goto("/privacy/history/2026-09-23.1/");
  await expect(page.getByRole("heading", { name: "版 2026-09-23.1 の変更" })).toBeVisible();
  await page.screenshot({ path: `docs/screenshots/${prefix}-diff.png`, fullPage: false });
  await page.goto("/security/2026-09-22.1.md");
  await page.screenshot({
    path: `docs/screenshots/${prefix}-security-markdown.png`,
    fullPage: false,
  });
});
