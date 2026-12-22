export type Phase='before'|'live'|'after';
export const phases:Phase[]=['before','live','after'];
export const phaseNames={before:'До эфира',live:'В эфире',after:'После эфира'};
export type Block='hero'|'radio'|'promo'|'games'|'orders'|'tickets'|'winners';
export const blockNames:Record<Block,string>={hero:'Первый экран',radio:'Новогоднее радио',promo:'Телевизор и видео',games:'Игры',orders:'Стол заказов',tickets:'Билеты и участники',winners:'Победители'};
export type Scene={blocks:Record<Block,boolean>;title:string;intro:string;mediaTitle:string;mediaText:string;radioTitle:string;radioText:string;gamesTitle:string;ordersTitle:string;ordersText:string;ticketTitle:string;ticketText:string};
export type Winner={ticket:number;name:string;agglomeration:string;prize:string;avatar:string;place:number};
export type EventConfig={mode:Phase;scheduleEnabled:boolean;liveAt:string;afterAt:string;opener:string;liveUrl:string;replayUrl:string;radioUrl:string;scenes:Record<Phase,Scene>;winners:Winner[]};
const scene=(mode:Phase):Scene=>({blocks:{hero:true,radio:mode!=='live',promo:true,games:mode!=='live',orders:mode!=='live',tickets:true,winners:mode==='after'},title:'НОВОГОДНИЙ\nТЕЛЕЦЕНТР',intro:mode==='before'?'По волнам большого телевидения':mode==='live'?'вы в эфире.\nМы вместе.':'Праздник продолжается.',mediaTitle:mode==='before'?'ВСТРЕТИМСЯ\n23 ДЕКАБРЯ':mode==='live'?'ПРЯМОЙ\nЭФИР':'ЭТО БЫЛО\nВМЕСТЕ',mediaText:mode==='before'?'Ровно в 12:00 МСК встречаемся в традиционном новогоднем эфире! В программе — неожиданные гости, поздравления, приветы и, конечно, Новогодняя лотерея. Кто знает, может, счастливый билет уже у вас?':mode==='live'?'Смотрите шоу и передавайте приветы.':'Смотрите повтор. Вспоминайте лучшие моменты.',radioTitle:'ИНВИТРО FM',radioText:'Наше новогоднее радио снова в эфире! На ИНВИТРО FM звучат любимые хиты, поздравления от управляющей команды и приветы от коллег. Настраивайтесь на праздничную волну!',gamesTitle:'ЗИМНИЕ ИГРЫ',ordersTitle:'СТОЛ ЗАКАЗОВ',ordersText:'Закажите песню для коллег в эфире ИНВИТРО FM.',ticketTitle:'Билет — ваш.\nДальше — шоу.',ticketText:''});
export const DEFAULT_RADIO_URL = 'https://m1m128.hostingradio.ru/invitro.m1m128.mp3';
export const defaultConfig:EventConfig={mode:'before',scheduleEnabled:false,liveAt:'2026-12-23T12:00:00+03:00',afterAt:'2026-12-23T15:00:00+03:00',opener:'https://d2ol7oe51mr4n9.cloudfront.net/user_3JjVf2L0YgtzquO5jhpkfXv0KBF/c5405509-6f3b-4177-aea1-3c4a814156c2.mp4',liveUrl:'',replayUrl:'',radioUrl:DEFAULT_RADIO_URL,scenes:{before:scene('before'),live:scene('live'),after:scene('after')},winners:[]};

export function updateSavedConfig(config: EventConfig): EventConfig {
  if (config.radioUrl === 'https://m1m128.hostingradio.ru:8074/invitro.m1m128.mp3') {
    config.radioUrl = DEFAULT_RADIO_URL;
  }
  for (const phase of phases) {
    const current = config.scenes[phase];
    const defaults = defaultConfig.scenes[phase];
    if (phase === 'before' && ['Вся команда на одной волне','Вся команда.\nНа одной волне.'].includes(current.intro)) current.intro = defaults.intro;
    if (phase === 'before' && ['Две студии. Один праздник.', '23 декабря две студии встретятся в одном новогоднем эфире. Подключайтесь, чтобы увидеть коллег, вместе вспомнить яркие моменты года и поболеть за свой билет в прямом эфире.'].includes(current.mediaText)) current.mediaText = defaults.mediaText;
    if (['Слушайте. Поздравляйте. Заказывайте.', 'Включайте ИНВИТРО FM, чтобы поймать новогоднее настроение. Закажите песню, которая напоминает о хорошем, или передайте тёплый привет коллегам. Даже если мы в разных городах, любимая мелодия может собрать нас вместе.'].includes(current.radioText)) current.radioText = defaults.radioText;
    if (current.gamesTitle === 'ВАШ ВЫХОД.\nВАША ИГРА.') current.gamesTitle = defaults.gamesTitle;
    if (current.ordersTitle === 'ВАША ПЕСНЯ.\nНАШ ЭФИР.') current.ordersTitle = defaults.ordersTitle;
    if (current.ordersText === 'Сыграли? Выберите, что прозвучит дальше.') current.ordersText = defaults.ordersText;
    if (current.ticketText === 'После регистрации билет уже участвует.\nНичего печатать и отмечать не нужно.') current.ticketText = defaults.ticketText;
    for (const field of ['title','intro','mediaTitle','mediaText','radioTitle','radioText','gamesTitle','ordersTitle','ordersText','ticketTitle','ticketText'] as const) {
      if (typeof current[field] !== 'string') continue;
      current[field] = current[field].replace(/\bINVITRO\b/gi, 'ИНВИТРО').replace(
        /(?<![\p{L}\p{N}_])(?:вы|вас|вам|вами|ваш(?:а|е|и|у|ей|ею|его|ему|ем|им|их|ими)?)(?![\p{L}\p{N}_])/giu,
        word => word.toLowerCase(),
      );
    }
  }
  return config;
}
export function activePhase(c:EventConfig,now=Date.now()):Phase{if(!c.scheduleEnabled)return c.mode;if(now>=Date.parse(c.afterAt))return 'after';if(now>=Date.parse(c.liveAt))return 'live';return 'before'}

export function homeLayoutPhase(mode: Phase): 'before' | 'after' {
  return mode === 'after' ? 'after' : 'before';
}

const LIVE_POLL_MS = 5_000;
const FAST_POLL_WINDOW_MS = 2 * 60_000;

export function eventPollDelay(config: EventConfig, mode: Phase, serverTime: number) {
  if (mode === 'after') return 60_000;
  const interval = mode === 'live' ? LIVE_POLL_MS : 30_000;
  if (!config.scheduleEnabled) return interval;

  const remaining = Date.parse(mode === 'live' ? config.afterAt : config.liveAt) - serverTime;
  if (!Number.isFinite(remaining)) return interval;
  if (mode === 'live' || remaining <= FAST_POLL_WINDOW_MS) {
    return Math.max(250, Math.min(LIVE_POLL_MS, remaining));
  }
  return Math.min(interval, Math.max(250, remaining - FAST_POLL_WINDOW_MS));
}

export function mediaURL(v:string){if(!v)return true;if(v.startsWith('/api/event/media/'))return true;try{return new URL(v).protocol==='https:'}catch{return false}}
