---
name: faber-cache-report
description: Write a redacted FaberSEP Cache diagnostic report, show it in full, and open a GitHub issue with it only after the developer says yes.
---

# faber-cache-report — Report a cache problem

Use this when the status band or `faber-cache status` says `Report it: faber-cache report`, or when the developer asks to report a FaberSEP Cache problem. Nothing leaves the machine without the developer's yes to the report shown here.

## Step 1: Write and show the report

Run:

```bash
faber-cache report --print
```

Show the developer the **whole** output, unchanged. The last line is `report file: <path>`; keep that path.

## Step 2: Ask

If the output has the line `sending disabled: the secret scan could not run`, say that sending is disabled because the secret scan could not run, that the file stays in the cache home and can be attached by hand after checking it, and **stop**: ask nothing and send nothing.

Otherwise ask the developer, in one line, whether to open a GitHub issue on `fabersep/cache` with exactly this report.

## Step 3: Send only on yes

- On a clear **yes** to that question, run:

  ```bash
  faber-cache report --send <report file>
  ```

  with the path from Step 1, and reply with its output (the issue link, or a prefilled link to open).
- On **any other answer**, run nothing more, and reply that nothing was sent and the report file stays in the cache home.
