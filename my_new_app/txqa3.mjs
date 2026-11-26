export default async function run(page, ui) {
  await page.goto("http://localhost:3000/transactions");
  await page.waitForTimeout(1500);
  const count = await page.evaluate(
    () => document.querySelectorAll("input[type=file]").length,
  );
  const csv = "Date,Amount\n2026-01-01,-50\n2026-01-02,-1200\n";
  const inputs = await page.locator("input[type=file]").all();
  await inputs[count - 1].setInputFiles({
    name: "test.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv, "utf8"),
  });
  await page.waitForTimeout(1500);
  const res = await page.evaluate(() => {
    const btns = [...document.querySelectorAll("button")].map((b) => ({
      text: b.textContent?.trim(),
      disabled: b.disabled,
    }));
    const items = [...document.querySelectorAll("ul li")]
      .map((l) => l.textContent?.trim())
      .filter((t) => t && (t.includes(".csv") || t.includes("KB")));
    return { btns, items };
  });
  return { fileInputs: count, ...res };
}
