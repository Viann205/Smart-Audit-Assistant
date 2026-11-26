export default async function run(page, ui) {
  await page.goto("http://localhost:3000/transactions");
  await page.waitForTimeout(2500);
  const csv =
    "Date,Description,Amount,Category\n2026-01-01,Store A,-50,Groceries\n2026-01-02,Store B,-1200,Electronics\n2026-01-03,ATM,-900000,Cash\n";
  const errs = [];
  page.on("pageerror", (e) => errs.push("PAGEERROR: " + e.message));
  page.on("requestfailed", (r) =>
    errs.push("REQFAIL: " + r.url() + " " + r.failure()?.errorText),
  );
  page.on("response", (r) => {
    if (r.status() >= 500) errs.push("HTTP" + r.status() + ": " + r.url());
  });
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
  await page.waitForTimeout(15000);
  const body = await page.evaluate(() => document.body.innerText.slice(0, 600));
  return { errs, body };
}
