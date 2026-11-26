export default async function run(page, ui) {
  await page.goto("http://localhost:3000/transactions");
  await page.waitForTimeout(2000);
  const r = await page.evaluate(() => {
    const input = document.querySelector("input[type=file]");
    const keys = Object.keys(input);
    const propsKey = keys.find((k) => k.startsWith("__reactProps"));
    const props = propsKey ? input[propsKey] : null;
    // count events listeners firing
    let changeFired = 0;
    input.addEventListener("change", () => changeFired++);
    const dt = new DataTransfer();
    dt.items.add(
      new File(["Date,Amount\n2026,-50\n"], "test.csv", { type: "text/csv" }),
    );
    input.files = dt.files;
    if (props && props.onChange) {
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
          keys,
          hasProps: !!props,
          hasOnChange: !!props?.onChange,
          changeFired,
          btns,
        });
      }, 800),
    );
  });
  return r;
}
