export default async function run(page, ui) {
  await page.goto("http://localhost:3000/transactions");
  await page.waitForTimeout(2500);
  const csv =
    "Date,Description,Amount,Category\n2026-01-01,Store A,-50,Groceries\n2026-01-02,Store B,-1200,Electronics\n2026-01-03,ATM,-900000,Cash\n";
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser", { timeout: 5000 }).catch(() => null),
    page.getByRole("button", { name: /Choose files/ }).click(),
  ]);
  await chooser.setFiles({
    name: "tx.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv, "utf8"),
  });
  await page.waitForTimeout(500);
  // capture the analyze response directly instead of waiting for page render
  const respP = page
    .waitForResponse((r) => r.url().includes("/api/transactions/analyze"), {
      timeout: 60000,
    })
    .catch(() => null);
  await page.getByRole("button", { name: /Upload/ }).click();
  const resp = await respP;
  const respInfo = resp
    ? { status: resp.status(), body: (await resp.text()).slice(0, 800) }
    : "NO analyze request";
  const after = await page.evaluate(() =>
    [...document.querySelectorAll("p, li")]
      .map((e) => e.textContent?.trim())
      .filter(
        (t) =>
          t &&
          (t.includes("rows") ||
            t.includes("Done") ||
            t.includes("fail") ||
            t.includes("error") ||
            t.includes("csv")),
      ),
  );
  return { respInfo, after };
}
