import {escapeHtml} from './templates';
import snowMail from '../assets/postcards/snow-mail.jpg?inline';
import warmRadio from '../assets/postcards/warm-radio.jpg?inline';
import spaceNewYear from '../assets/postcards/space-new-year.jpg?inline';
import holidayTv from '../assets/postcards/holiday-tv.jpg?inline';
import giftDelivery from '../assets/postcards/gift-delivery.jpg?inline';
import winterWarmth from '../assets/postcards/winter-warmth.jpg?inline';

const artwork: Record<string, string> = {
  'snow-mail': snowMail,
  'warm-radio': warmRadio,
  'space-new-year': spaceNewYear,
  'holiday-tv': holidayTv,
  'gift-delivery': giftDelivery,
  'winter-warmth': winterWarmth,
};

type Postcard = {to: string; recipient: string; body: string; sender: string; position: string};
type Artwork = {id: string; title: string};

export function postcardMail(
  {to, recipient, body, sender, position}: Postcard,
  {id, title}: Artwork,
  messageId: string,
) {
  const jpeg = artwork[id];
  if (!jpeg?.startsWith('data:image/jpeg;base64,')) throw new Error('Missing postcard JPEG');
  const cid = `postcard-${messageId}@invitrotv.ru`;
  const html = `<!doctype html>
<html lang="ru">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#e9f8fa;font-family:'Code Next',Arial,sans-serif;color:#005564">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#e9f8fa">
    <tr><td align="center" style="padding:28px 14px">
      <!--[if mso]><table role="presentation" width="560" cellspacing="0" cellpadding="0"><tr><td><![endif]-->
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#ffffff" style="max-width:560px;border-radius:20px;overflow:hidden">
        <tr><td>
          <img width="560" style="width:100%;max-width:560px;height:auto;display:block" src="cid:${escapeHtml(cid)}" alt="${escapeHtml(title)}">
        </td></tr>
        <tr><td style="padding:30px;text-align:left;color:#005564;font-family:'Code Next',Arial,sans-serif;overflow-wrap:anywhere">
          <p style="font-size:12px;letter-spacing:2px">УТРЕННЯЯ ПОЧТА · НОВОГОДНИЙ ТЕЛЕЦЕНТР</p>
          <h1 style="font-size:28px">${escapeHtml(recipient)}, с Новым годом!</h1>
          <p style="font-size:18px;line-height:1.65">${escapeHtml(body).replace(/\r?\n/g, '<br>')}</p>
          <p style="border-top:1px solid #c9e9ee;padding-top:20px">С теплом, ${escapeHtml(sender)}<br><small>${escapeHtml(position)}</small></p>
          <p style="font-size:12px">Открытка отправлена коллегой через «НОВОГОДНИЙ ТЕЛЕЦЕНТР».</p>
        </td></tr>
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
    </td></tr>
  </table>
</body>
</html>`;
  return {
    to,
    subject: 'Новогодняя открытка от ' + sender,
    html,
    attachments: [{
      filename: id + '.jpg',
      content: jpeg.split(',')[1],
      contentType: 'image/jpeg',
      cid,
    }],
    text: `${recipient}, с Новым годом!\n\n${body}\n\nС теплом, ${sender}\n${position}\nУтренняя почта — НОВОГОДНИЙ ТЕЛЕЦЕНТР`,
  };
}
