export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]!));

export function codeMail(to: string, code: string) {
  return {
    to,
    subject: 'Код входа в Телецентр ИНВИТРО',
    text: `ваш код: ${code}\nОн действует 10 минут. Никому не сообщайте код. Если вы не запрашивали вход, пропустите это письмо.`,
  };
}

export function ticketMail(to: string, first: string, number: string) {
  return {
    to,
    subject: `ваш билет ${number} — Новогодний телецентр`,
    text: `${first}, ваш билет: ${number}.\nВаш билет уже участвует. вам остаётся только смотреть эфир 23 декабря в 12:00 МСК.\nПечатать билет, отмечать или вводить числа не нужно. Если номер выиграет, организаторы определят вас по кабинету и свяжутся по этой почте.`,
  };
}

type Postcard = {to: string; recipient: string; body: string; sender: string; position: string};
type Artwork = {title: string; image: string};

export function postcardMail(
  {to, recipient, body, sender, position}: Postcard,
  {title, image}: Artwork,
  imageSource = `https://invitro-telecenter.megapolismedia.chatgpt.site${image}`,
) {
  const html = `<!doctype html><html lang="ru"><body style="margin:0;background:#e9f8fa;font-family:'Code Next',sans-serif;color:#005564"><table role="presentation" width="100%"><tr><td align="center" style="padding:28px 14px"><table role="presentation" width="560" style="max-width:100%;background:white;border-radius:20px;overflow:hidden"><tr><td><img width="560" style="width:100%;display:block" src="${escapeHtml(imageSource)}" alt="${escapeHtml(title)}"></td></tr><tr><td style="padding:30px"><p style="font-size:12px;letter-spacing:2px">УТРЕННЯЯ ПОЧТА · ИНВИТРО</p><h1 style="font-size:28px">${escapeHtml(recipient)}, с Новым годом!</h1><p style="font-size:18px;line-height:1.65;white-space:pre-wrap">${escapeHtml(body)}</p><p style="border-top:1px solid #c9e9ee;padding-top:20px">С теплом, ${escapeHtml(sender)}<br><small>${escapeHtml(position)}</small></p><p style="font-size:12px">Открытка отправлена коллегой через Телецентр ИНВИТРО. Копия поздравления сохранена для редактора радио; выход в эфир — по выбору редакции.</p></td></tr></table></td></tr></table></body></html>`;
  return {
    to,
    subject: 'Новогодняя открытка от ' + sender,
    html,
    text: `${recipient}, с Новым годом!\n\n${body}\n\nС теплом, ${sender}\n${position}\nУтренняя почта — Телецентр ИНВИТРО`,
  };
}
