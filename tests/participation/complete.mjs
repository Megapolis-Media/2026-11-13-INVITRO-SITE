import assert from 'node:assert/strict';
import { WORDS } from '../../lib/games/words.ts';
import { MELODIES } from '../../lib/games/melodies.ts';

export async function completeGames({sql, request, cookie, command, mailbox, json}) {
  const gamePath = '/api/games';
  const activeTickets = () => sql("SELECT count(*) FROM tickets WHERE kind='activity';");
  const page = crypto.randomUUID();
  const move = body => request(gamePath,{cookie,body:{...body,practiceSession:page}});
  const ageRounds = () => sql("UPDATE game_rounds SET created=0 WHERE \"user\" IN (SELECT id FROM participants);");
  for (const [index,question] of MELODIES.entries()) {
    const {round} = await json(await move({action:'start',game:'pelsh'}));
    assert.equal(round.cueNumber,index+1);
    const choice = round.choices.find(item=>item.title===question.title);
    const done = await json(await move({action:'answer',roundId:round.id,answer:choice.id}));
    assert.equal(done.round.solved,true);
    assert.equal(done.profile.gameProgress.pelsh.solved,index+1);
    assert.equal(done.profile.tickets.length,1);
  }
  assert.equal(activeTickets(),'0');
  await json(await command({action:'reward'}),400);

  let finalMove;
  for (let index=0; index<WORDS.length; index++) {
    if(index%10===0) ageRounds();
    const {round} = await json(await move({action:'start',game:'yak'}));
    const word = WORDS.find(item=>item.hint===round.hint);
    const letters = [...new Set([...word.answer].filter(letter=>/[А-Я]/.test(letter)))];
    for (const [position,letter] of letters.entries()) {
      const body = {action:'letter',roundId:round.id,letter};
      if (index===WORDS.length-1 && position===letters.length-1) finalMove = body;
      else {
        const progress = await json(await move(body));
        assert.equal(progress.profile.tickets.length,1);
      }
    }
  }
  assert.ok(finalMove);
  assert.equal(activeTickets(),'0');
  const prior = sql("SELECT count(*) FROM game_completions WHERE game='yak';");
  assert.equal(Number(prior),WORDS.length-1);

  // A controlled failure in the last statement of the award must also roll back the completed round.
  sql(`
    CREATE FUNCTION reject_participation_test_award() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.kind='activity' THEN RAISE EXCEPTION 'fixture_award_failure'; END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER reject_participation_test_award BEFORE INSERT ON tickets
      FOR EACH ROW EXECUTE FUNCTION reject_participation_test_award();
  `);
  try {
    assert.equal((await move(finalMove)).status,503);
    assert.equal(activeTickets(),'0');
    assert.equal(sql("SELECT count(*) FROM game_completions WHERE game='yak';"),prior);
    assert.equal((await json(await move({action:'resume',roundId:finalMove.roundId}))).round.solved,false);
  } finally {
    sql('DROP TRIGGER reject_participation_test_award ON tickets; DROP FUNCTION reject_participation_test_award();');
  }
  const replays = await Promise.all(Array.from({length:8},()=>move(finalMove)));
  const settled = await Promise.all(replays.map(response=>json(response)));
  for (const answer of settled) {
    assert.equal(answer.round.solved,true);
    assert.equal(answer.profile.tickets.length,2);
    assert.equal(answer.profile.tickets[1].kind,'activity');
    assert.equal(answer.profile.gameProgress.yak.solved,WORDS.length);
  }
  assert.equal(new Set(settled.map(value=>value.profile.tickets[1].id)).size,1);
  assert.equal(activeTickets(),'1');
  assert.deepEqual((await json(await command({action:'reward'}))).tickets,settled[0].profile.tickets);
  assert.equal(sql("SELECT count(*) FROM ticket_mail WHERE state='sent';"),'2');
  assert.equal((await mailbox()).filter(m=>m.idempotencyKey?.startsWith('ticket-')).length,2);

  return settled[0].profile;
}
