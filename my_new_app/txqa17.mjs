export default async function run(page, ui) {
  // fresh context (headless default has no storage from prior runs)
  await page.goto("http://localhost:3000/transactions");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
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
  await page.waitForTimeout(15000);
  const res = await page.evaluate(() => {
    const body = document.body.innerText;
    const lib = JSON.parse(localStorage.getItem("tx-analysis-library") || "[]");
    const trs = document.querySelectorAll("tbody tr").length;
    const showing = body.match(/Showing \d+ of \d+ rows/)?.[0];
    const msg = [...document.querySelectorAll("p")]
      .map((p) => p.textContent?.trim())
      .find(
        (t) =>
          t?.includes("Done") || t?.includes("Scored") || t?.includes("failed"),
      );
    return {
      crashed: body.includes("couldn’t load"),
      tableRows: trs,
      showing,
      msg,
      libCount: lib.length,
    };
  });
  return res;
}
