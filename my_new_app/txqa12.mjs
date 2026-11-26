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
  await page.getByRole("button", { name: /Upload/ }).click();
  await page.waitForTimeout(25000);
  const res = await page.evaluate(() => {
    const msgs = [...document.querySelectorAll("p")]
      .map((p) => p.textContent?.trim())
      .filter(
        (t) =>
          t &&
          (t.includes("Done") ||
            t.includes("rows") ||
            t.includes("Scored") ||
            t.includes("fail")),
      );
    const lib = [...document.querySelectorAll("li")]
      .map((l) => l.textContent?.trim())
      .filter((t) => t && (t.includes("anomalies") || t.includes("csv")));
    const btns = [...document.querySelectorAll("button")].map((b) => ({
      text: b.textContent?.trim(),
      disabled: b.disabled,
    }));
    return { msgs, lib, btns };
  });
  return res;
}
