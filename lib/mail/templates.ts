export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]!));

function participantMailHtml(title: string, value: string, details: string, note: string) {
  const font = 'Arial, Helvetica, sans-serif';
  const siteUrl = 'https://invitrotv.ru/';
  const noteHtml = escapeHtml(note).replace(siteUrl, `<a href="${siteUrl}" style="color:#005564">${siteUrl}</a>`);
  return `<!doctype html>
<html lang="ru">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background:#e9f8fa;color:#0b2231;font-family:${font}">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#e9f8fa">
    <tr><td align="center" style="padding:24px 12px">
      <!--[if mso]><table role="presentation" width="560"><tr><td><![endif]-->
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="max-width:560px;border:1px solid #c9e9ee;border-radius:16px">
        <tr><td bgcolor="#005564" style="padding:16px 24px;border-radius:15px 15px 0 0;color:#ffffff;font:700 14px/21px ${font}">
          НОВОГОДНИЙ ТЕЛЕЦЕНТР
        </td></tr>
        <tr><td style="padding:24px;font-family:${font};color:#0b2231">
          <h1 style="margin:0 0 16px;font-size:26px;line-height:32px">${escapeHtml(title)}</h1>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            <tr><td bgcolor="#e9f8fa" style="padding:14px 18px;border-left:4px solid #ff5601;border-radius:8px;color:#0b2231;font:700 34px/44px ${font};letter-spacing:3px">${escapeHtml(value)}</td></tr>
          </table>
          <p style="margin:18px 0 0;font-size:16px;line-height:24px">${escapeHtml(details)}</p>
          <p style="margin:16px 0 0;padding-top:16px;border-top:1px solid #c9e9ee;font-size:16px;line-height:24px;color:#34535c">${noteHtml}</p>
        </td></tr>
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
    </td></tr>
  </table>
</body>
</html>`;
}

export function codeMail(to: string, code: string) {
  const details = 'Введите этот код на сайте. Он действует 10 минут. Никому не сообщайте его.';
  const note = 'Если вы не запрашивали вход, пропустите это письмо и перейдите на сайт Новогоднего Телецентра https://invitrotv.ru/, чтобы принять участие в праздничной лотерее!';
  return {
    to,
    subject: 'Код входа — НОВОГОДНИЙ ТЕЛЕЦЕНТР',
    text: `Ваш код: ${code}\n${details} ${note}`,
    html: participantMailHtml('Ваш код входа', code, details, note),
  };
}

export function ticketMail(to: string, first: string, number: string) {
  const details = 'Ваш билет уже в розыгрыше! Ждём вас на эфире 23 декабря в 12:00 МСК.';
  const note = 'Билет во вложении. Просто включите эфир: печатать билет, отмечать или вводить цифры не нужно.';
  return {
    to,
    subject: `Ваш билет ${number} — НОВОГОДНИЙ ТЕЛЕЦЕНТР`,
    text: `${first}, ваш билет: ${number}.\n${details}\n${note}`,
    html: participantMailHtml(`${first}, ваш билет`, number, details, note),
  };
}

type Postcard = {to: string; recipient: string; body: string; sender: string; position: string};
type Artwork = {title: string; image: string};

export function postcardMail(
  {to, recipient, body, sender, position}: Postcard,
  {title, image}: Artwork,
  imageSource = `https://invitrotv.ru${image}`,
) {
  const html = `<!doctype html><html lang="ru"><body style="margin:0;background:#e9f8fa;font-family:'Code Next',sans-serif;color:#005564"><table role="presentation" width="100%"><tr><td align="center" style="padding:28px 14px"><table role="presentation" width="560" style="max-width:100%;background:white;border-radius:20px;overflow:hidden"><tr><td><img width="560" style="width:100%;display:block" src="${escapeHtml(imageSource)}" alt="${escapeHtml(title)}"></td></tr><tr><td style="padding:30px"><p style="font-size:12px;letter-spacing:2px">УТРЕННЯЯ ПОЧТА · НОВОГОДНИЙ ТЕЛЕЦЕНТР</p><h1 style="font-size:28px">${escapeHtml(recipient)}, с Новым годом!</h1><p style="font-size:18px;line-height:1.65;white-space:pre-wrap">${escapeHtml(body)}</p><p style="border-top:1px solid #c9e9ee;padding-top:20px">С теплом, ${escapeHtml(sender)}<br><small>${escapeHtml(position)}</small></p><p style="font-size:12px">Открытка отправлена коллегой через «НОВОГОДНИЙ ТЕЛЕЦЕНТР».</p></td></tr></table></td></tr></table></body></html>`;
  return {
    to,
    subject: 'Новогодняя открытка от ' + sender,
    html,
    text: `${recipient}, с Новым годом!\n\n${body}\n\nС теплом, ${sender}\n${position}\nУтренняя почта — НОВОГОДНИЙ ТЕЛЕЦЕНТР`,
  };
}
