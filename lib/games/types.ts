export type GameRound={id:string;game:'yak'|'pelsh';category:string;hint:string;mask:string;letters:string;attempts:number;solved:boolean;finished:boolean;answer?:string;choices?:{id:string,title:string}[];audio?:string;guest:boolean;played?:number;cueNumber?:number;clips?:string[]};

export function hasCompletedBothGames(progress: Record<GameRound['game'], {solved:number;total:number}>) {
  return [progress.yak, progress.pelsh].every(game => game.total > 0 && game.solved === game.total);
}
