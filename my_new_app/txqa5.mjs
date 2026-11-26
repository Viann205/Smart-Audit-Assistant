export default async function run(page, ui) {
  await page.goto("http://localhost:3000/transactions");
  await page.waitForTimeout(2000);
  const csv = "Date,Amount\n2026-01-01,-50\n2026-01-02,-1200\n";
  // dispatch change event manually with a real DataTransfer file, like a real picker would
  const r = await page.evaluate(async (csv) => {
    const input = document.querySelector("input[type=file]");
    const dt = new DataTransfer();
    dt.items.add(new File([csv], "test.csv", { type: "text/csv" }));
    input.files = dt.files;
    const ev = new Event("change", { bubbles: true });
    input.dispatchEvent(ev);
    await new Promise((res) => setTimeout(res, 800));
    const btns = [...document.querySelectorAll("button")].map((b) => ({
      text: b.textContent?.trim(),
      disabled: b.disabled,
    }));
    const lis = [...document.querySelectorAll("ul li")]
      .map((l) => l.textContent?.trim())
      .filter((t) => t?.includes("csv") || t?.includes("KB"));
    return { btns, lis };
  }, csv);
  return r;
}
