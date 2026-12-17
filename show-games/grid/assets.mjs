export const demoCards = [
  ['Новогоднее радио', 'media/radio-kv-2026.webp'],
  ['Зимняя почта', 'postcards/snow-mail.webp'],
  ['Шар удачи', 'hero-v84/orb23.webp'],
  ['Телецентр', 'hero-v74/tv.webp'],
  ['Космическое путешествие', 'postcards/space-new-year.webp'],
  ['В объективе', 'hero-v74/camera.webp'],
  ['Тёплый эфир', 'postcards/warm-radio.webp'],
  ['Лототрон', 'hero-v74/drum.webp'],
  ['Пьедестал победителей', 'event-studio/winners-podium.webp'],
  ['Новогодний сюрприз', 'postcards/gift-delivery.webp'],
];

export const siteAssets = Object.fromEntries(demoCards.map(([, image]) => [image, `public/${image}`]));
