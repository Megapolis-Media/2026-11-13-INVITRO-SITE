export default function RegistrationCounter({count}: {count: number | null}) {
  const digits = count === null ? '—————' : String(count).padStart(5, '0');

  return (
    <div className="registration-counter">
      <div className="ticket-score-preview" aria-hidden="true">
        <img src="/models-brand/LOTTO_BALL_23.png" alt="" />
        <div className="ticket-score-panel">
          <span>Уже в игре</span>
          <div className="ticket-score-digits">
            {Array.from(digits, (digit, index) => <b key={index}>{digit}</b>)}
          </div>
          <span>Билетов в игре</span>
        </div>
      </div>
      <span className="sr-only" role="status" aria-live="polite">
        Билетов: {count === null ? 'загрузка' : count.toLocaleString('ru-RU')}
      </span>
    </div>
  );
}
