export default async function run(page, ui) {
  await page.goto("http://localhost:3000/transactions");
  await page.waitForTimeout(1500);
  const csv = "Date,Amount\n2026-01-01,-50\n2026-01-02,-1200\n";
  await page.setInputFiles("input[type=file]", {
    name: "test.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv, "utf8"),
  });
  await page.waitForTimeout(1200);
  const res = await page.evaluate(() => {
    const btns = [...document.querySelectorAll("button")].map((b) => ({
      text: b.textContent?.trim(),
      disabled: b.disabled,
    }));
    const lis = [...document.querySelectorAll("ul li")].map((l) =>
      l.textContent?.trim(),
    );
    const msgs = [...document.querySelectorAll("p")].map((p) =>
      p.textContent?.trim(),
    );
    return { btns, lis: lis.slice(0, 8), msgs: msgs.slice(0, 6) };
  });
  return res;
}
