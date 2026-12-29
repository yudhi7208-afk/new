// Only pass a server-built summary, never the form, private links or uploads.
async function sendOrderEmail(apiKey, recipient, order) {
  const body = JSON.stringify({
    from: 'PosLoker <admin@posloker.my.id>',
    to: [recipient],
    subject: 'Pesanan baru PosLoker: ' + order.number,
    text: [
      'Pesanan baru tersimpan dan menunggu verifikasi.',
      '',
      'Nomor pesanan: ' + order.number,
      'Waktu: ' + order.localDate + ' WIB',
      'Kota: ' + order.city,
      'Paket: ' + order.packageName,
      'Total: Rp' + order.amount.toLocaleString('id-ID'),
      '',
      'Cek order (login admin):',
      order.adminUrl,
    ].join('\n'),
  });
  const headers = {
    Authorization: 'Bearer ' + apiKey,
    'Content-Type': 'application/json',
    'Idempotency-Key': 'posloker/order-created/' + order.id,
  };
  // Retry a network failure or temporary rejection once, with the same key.
  for (let attempt = 0; attempt < 2; attempt++) {
    let status;
    try {
      // This Worker's compatibility date rejects redirect: 'error' before dispatch.
      // Never forward the bearer token; treat the returned 3xx as a failed send.
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST', redirect: 'manual', headers, body, signal: AbortSignal.timeout(6000),
      });
      status = response.status;
      await response.body?.cancel();
      if (response.ok) return;
    } catch {
      status = 0;
    }
    if (attempt || (status && status < 500 && ![408, 409, 429].includes(status))) {
      // Never log credentials, recipient, provider response or customer data.
      console.error('PosLoker order notification failed', status || 'network');
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 1200));
  }
}

export function notifyNewOrder(env, ctx, order) {
  const recipient = env.ORDER_NOTIFICATION_TO;
  if (!env.RESEND_API_KEY || !recipient) return;
  if (!/^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(recipient)) {
    console.error('Invalid order notification recipient');
    return;
  }
  // Start before the receipt is returned. Email errors must never roll back
  // a committed order or prevent the customer from continuing to WhatsApp.
  try {
    ctx.waitUntil(sendOrderEmail(env.RESEND_API_KEY, recipient, order)
      .catch(() => console.error('PosLoker order notification failed')));
  } catch {
    console.error('PosLoker order notification unavailable');
  }
}
