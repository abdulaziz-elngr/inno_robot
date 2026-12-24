/**
 * Prints a payment receipt right away, without leaving the page and without
 * opening a new tab: the receipt page is loaded in a hidden iframe
 * (`?print=1&embed=1`), prints itself, tells us when it is done and the iframe
 * is removed. Reprinting only re-renders the ORIGINAL payment (GET) — it never
 * creates or changes a payment.
 *
 * NOTE: a browser always shows its print dialog unless it is started in kiosk
 * printing mode (Chrome/Edge flag `--kiosk-printing`); that is the only way to
 * make the paper come out with no click at all.
 */
export function printReceiptSilently(paymentId: string): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;

  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.tabIndex = -1;
  iframe.style.cssText =
    "position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none;";
  iframe.src = `/dashboard/finance/payments/${encodeURIComponent(paymentId)}?print=1&embed=1`;

  let timer: ReturnType<typeof setTimeout> | undefined;
  const cleanup = () => {
    window.removeEventListener("message", onMessage);
    if (timer) clearTimeout(timer);
    iframe.remove();
  };
  function onMessage(event: MessageEvent) {
    const data = event.data as { type?: string; id?: string } | null;
    if (event.origin === window.location.origin && data?.type === "receipt-printed" && data.id === paymentId) {
      cleanup();
    }
  }

  window.addEventListener("message", onMessage);
  // Safety net: never leave the hidden frame behind.
  timer = setTimeout(cleanup, 120_000);
  document.body.appendChild(iframe);
}

/**
 * Prints ONE receipt element in its own isolated, minimal document (hidden
 * iframe) instead of printing the whole app page. This removes every
 * dependency on the dashboard layout (sidebar, main padding, RTL overflow,
 * dark mode, Tailwind) which was cutting the left side of the receipt on the
 * POS80 thermal printer.
 *
 * The receipt is laid out at a fixed 68mm — narrower than the ~72mm printable
 * width of an 80mm roll — and centred, so nothing can fall outside the paper.
 * After printing, an `afterprint` event is dispatched on the current window so
 * the existing "receipt-printed" notification keeps working.
 */
export function printReceiptElement(source: HTMLElement | null): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  if (!source) {
    window.print();
    return;
  }

  const clone = source.cloneNode(true) as HTMLElement;
  const css = `
    @page { size: 80mm auto; margin: 0; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: #fff; color: #000; }
    body {
      width: 68mm; margin: 0 auto; padding: 2mm 0 6mm;
      direction: rtl; text-align: right;
      font-family: Tahoma, "Segoe UI", Arial, sans-serif;
      font-size: 13px; line-height: 1.4; font-weight: 700;
      -webkit-print-color-adjust: exact; print-color-adjust: exact;
    }
    p { margin: 0; }
    dl { margin: 0; padding: 0; }
    dt, dd { margin: 0; color: #000; font-weight: 700; }
    dl > div { display: flex; justify-content: space-between; align-items: flex-start; gap: 2mm; margin: 0 0 1mm; }
    dt { flex: 0 0 auto; }
    dd { flex: 1 1 auto; min-width: 0; text-align: left; overflow-wrap: anywhere; word-break: break-word; }
    hr { border: 0; border-top: 2px dashed #000; margin: 2mm 0; opacity: 1; }
    img { display: block; margin: 0 auto 1mm; max-width: 100%; height: 14mm; width: auto; object-fit: contain; }
    .text-center { text-align: center; }
    .text-base { font-size: 14px; }
    .text-xs { font-size: 11px; }
    .font-bold { font-weight: 900; }
    .font-semibold { font-weight: 800; }
    * { color: #000 !important; opacity: 1 !important; text-shadow: none !important; }
  `;

  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.tabIndex = -1;
  iframe.style.cssText = "position:fixed;right:0;bottom:0;width:80mm;height:1px;border:0;opacity:0;pointer-events:none;";
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument;
  const win = iframe.contentWindow;
  if (!doc || !win) {
    iframe.remove();
    window.print();
    return;
  }

  doc.open();
  doc.write(
    `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title></title><style>${css}</style></head><body>${clone.innerHTML}</body></html>`
  );
  doc.close();

  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    window.dispatchEvent(new Event("afterprint"));
    setTimeout(() => iframe.remove(), 500);
  };

  const run = () => {
    try {
      win.focus();
      win.addEventListener("afterprint", finish, { once: true });
      win.print();
      // Some browsers never fire afterprint on iframes — don't leave it behind.
      setTimeout(finish, 60_000);
    } catch {
      finish();
    }
  };

  const images = Array.from(doc.images);
  const pending = images.filter((img) => !img.complete);
  if (pending.length === 0) {
    setTimeout(run, 150);
  } else {
    let left = pending.length;
    const one = () => {
      left -= 1;
      if (left <= 0) setTimeout(run, 150);
    };
    pending.forEach((img) => {
      img.addEventListener("load", one, { once: true });
      img.addEventListener("error", one, { once: true });
    });
    setTimeout(() => {
      if (left > 0) {
        left = 0;
        run();
      }
    }, 3000);
  }
}
