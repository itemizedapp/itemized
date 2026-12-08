- **Household notification timezone.** Set an IANA timezone under Settings → General so daily digests are evaluated in your local zone instead of the server's container timezone.
  Upgrade note: Adds an optional `timezone` Instance Configuration setting; leaving it blank keeps the existing container `TZ` behavior.
- **Operator-managed deployments.** The new public `itemized/app` Go package lets external applications embed isolated Itemized instances with programmatic Base URL, HTTP clients, operator-managed LLM configuration, and on-demand notification scheduling.
- **Browser-PDF-only printing.** Embedders can disable network printers entirely, restricting label printing to `browser_pdf` and blocking outbound printer connections even for legacy printer records.
