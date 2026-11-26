export default async function run(page, ui) {
  await page.goto("http://localhost:3000/transactions");
  await page.waitForTimeout(2500);
  const csv = "Date,Amount\n2026-01-01,-50\n2026-01-02,-1200\n";
  const logs = [];
  page.on("console", (m) => logs.push(m.text()));
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser", { timeout: 5000 }).catch(() => null),
    page.getByRole("button", { name: /Choose files/ }).click(),
  ]);
  if (!chooser) return { error: "chooser never fired", logs };
  await chooser.setFiles({
    name: "test.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv, "utf8"),
  });
  await page.waitForTimeout(2000);
  const btns = await page.evaluate(() =>
    [...document.querySelectorAll("button")].map((b) => ({
      text: b.textContent?.trim(),
      disabled: b.disabled,
    })),
  );
  return { logs, btns };
}
