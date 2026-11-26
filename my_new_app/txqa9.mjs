export default async function run(page, ui) {
  await page.goto("http://localhost:3000/transactions");
  await page.waitForTimeout(2000);
  const r = await page.evaluate(() => {
    const input = document.querySelector("input[type=file]");
    const keys = [];
    for (const k in input) {
      keys.push(k);
    }
    const propsKey = keys.find(
      (k) => k.startsWith("__reactProps") || k.includes("reactProps"),
    );
    const props = propsKey ? input[propsKey] : null;
    if (props && props.onChange) {
      const dt = new DataTransfer();
      dt.items.add(
        new File(["Date,Amount\n2026,-50\n"], "test.csv", { type: "text/csv" }),
      );
      input.files = dt.files;
      props.onChange({
        target: input,
        preventDefault: () => {},
        stopPropagation: () => {},
      });
    }
    return new Promise((res) =>
      setTimeout(() => {
        const btns = [...document.querySelectorAll("button")].map((b) => ({
          text: b.textContent?.trim(),
          disabled: b.disabled,
        }));
        res({
          propsKey,
          hasProps: !!props,
          hasOnChange: !!props?.onChange,
          btns,
        });
      }, 800),
    );
  });
  return r;
}
