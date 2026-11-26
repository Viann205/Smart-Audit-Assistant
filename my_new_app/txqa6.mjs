export default async function run(page, ui) {
  await page.goto("http://localhost:3000/transactions");
  await page.waitForTimeout(2000);
  const csv = "Date,Amount\n2026-01-01,-50\n2026-01-02,-1200\n";
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser", { timeout: 5000 }).catch(() => null),
    page.getByRole("button", { name: /Choose files/ }).click(),
  ]);
  if (!chooser)
    return {
      error: "filechooser event never fired — React onClick not working",
    };
  await chooser.setFiles({
    name: "test.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv, "utf8"),
  });
  await page.waitForTimeout(2000);
  const res = await page.evaluate(() => {
    const btns = [...document.querySelectorAll("button")].map((b) => ({
      text: b.textContent?.trim(),
      disabled: b.disabled,
    }));
    const items = [...document.querySelectorAll("ul li")].map((l) =>
      l.textContent?.trim(),
    );
    return { btns, items: items.slice(0, 6) };
  });
  // if upload enabled, click it and wait for analysis
  const up = res.btns.find((b) => b.text?.startsWith("Upload"));
  let result = null;
  if (up && !up.disabled) {
    await page.getByRole("button", { name: /Upload/ }).click();
    await page.waitForTimeout(8000);
    result = await page.evaluate(() =>
      [...document.querySelectorAll("p, li")]
        .map((e) => e.textContent?.trim())
        .filter(
          (t) =>
            t &&
            (t.includes("rows") ||
              t.includes("Done") ||
              t.includes("fail") ||
              t.includes("csv")),
        ),
    );
  }
  return { chooserFired: true, afterPick: res, afterUpload: result };
}
