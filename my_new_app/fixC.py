import pathlib
p = pathlib.Path("components/dashboard/DocumentIntelligence.tsx")
t = p.read_bytes().decode("utf-8-sig").replace("\r\n", "\n")
a = '{status !== "failed" && status !== "completed" && ('
assert a in t, "guard missing"
t = t.replace(a, '{(status === "queued" || status === "processing") && (', 1)
b = "disabled={reprocessBusy}>"
assert b in t, "btn missing"
t = t.replace(b, "disabled={reprocessBusy}>\n                <EyeIcon className=\"h-3.5 w-3.5\" />", 1)
p.write_bytes(t.replace("\n", "\r\n").encode("utf-8"))
print("C OK")
