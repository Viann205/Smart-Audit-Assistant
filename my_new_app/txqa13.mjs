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
  await page.waitForTimeout(20000);
  const url = page.url();
  const tree = await ui.snapshot({ full: true });
  return { url, tree: tree.slice(0, 2500) };
}
