"""Registration and number capacity use the real issuance statement."""
import sqlite3
from game_rewards_sql import issue, person, required, root, solve

db=sqlite3.connect(':memory:')
for f in sorted((root/'drizzle').glob('*.sql')):
    db.executescript(f.read_text())
person(db,'closed')
issue(db,'closed','registration')
assert db.execute('SELECT COUNT(*) FROM tickets').fetchone()[0] == 0
db.execute('INSERT INTO lottery_settings VALUES(1,1,13,0)')
for n in range(4738):
    user=str(n)
    person(db,user)
    issue(db,user,'registration')
    first = db.execute("SELECT id FROM tickets WHERE user=? AND kind='registration'", (user,)).fetchone()[0]
    assert (first-1)//1000 == (2*n)//729
    if n == 0:
        assert first != 112
    for game, questions in required.items():
        for question in questions:
            solve(db, user, game, question)
    issue(db,user)
    second = db.execute("SELECT id FROM tickets WHERE user=? AND kind='activity'", (user,)).fetchone()[0]
    assert (second-1)//1000 == (2*n+1)//729
person(db,'overflow')
issue(db,'overflow','registration')
assert db.execute('SELECT COUNT(*) FROM tickets').fetchone()[0] == 9476
assert db.execute("SELECT COUNT(*) FROM tickets WHERE kind='registration'").fetchone()[0] == 4738
assert db.execute("SELECT COUNT(*) FROM tickets WHERE printf('%03d',(id-1)%1000) LIKE '%0%'").fetchone()[0] == 0
assert db.execute('SELECT MIN(id) FROM tickets').fetchone()[0] == 112
db.execute('UPDATE lottery_settings SET groups=14')
issue(db,'overflow','registration')
last_in_group = db.execute("SELECT id FROM tickets WHERE user='overflow'").fetchone()[0]
assert (last_in_group-1)//1000 == 12
assert db.execute("SELECT COUNT(*) FROM tickets WHERE id<=13000").fetchone()[0] == 9477
for migration in ('0008_lottery_groups.sql', '0009_expand_lottery_groups.sql'):
    db.executescript((root/'drizzle'/migration).read_text())
assert db.execute('SELECT groups FROM lottery_settings').fetchone()[0] == 14
assert db.execute("SELECT id FROM tickets WHERE user='overflow'").fetchone()[0] == last_in_group
assert db.execute('SELECT MAX(n) FROM (SELECT COUNT(*) n FROM tickets GROUP BY user)').fetchone()[0] == 2
person(db,'next-group')
issue(db,'next-group','registration')
assert db.execute("SELECT (id-1)/1000 FROM tickets WHERE user='next-group'").fetchone()[0] == 13

# A cancelled number is excluded from allocation and from capacity for bonus tickets.
db.execute("INSERT INTO cancelled_tickets SELECT id,0 FROM tickets WHERE id<=1000")
db.execute("DELETE FROM tickets WHERE id<=1000")
person(db, 'after-cancellation')
issue(db, 'after-cancellation', 'registration')
assert db.execute("SELECT (id-1)/1000 FROM tickets WHERE user='after-cancellation'").fetchone()[0] == 13
# Only two deliverable numbers remain. One registration must reserve the other for its reward,
# even with historical IDs containing a zero and a full set of cancelled valid tickets.
small = sqlite3.connect(':memory:')
for f in sorted((root/'drizzle').glob('*.sql')):
    small.executescript(f.read_text())
small.execute('INSERT INTO lottery_settings VALUES(1,1,1,0)')
small.executemany('INSERT INTO cancelled_tickets(id,created) VALUES(?,0)', [
    (100*a+10*b+c+1,) for a in range(1,10) for b in range(1,10) for c in range(1,10)
    if (a,b,c) not in [(1,3,4),(1,3,5)]
] + [(1,), (2,)])
for user in ('reserved','waitlist'):
    person(small,user)
    issue(small,user,'registration')
assert small.execute("SELECT COUNT(*) FROM tickets WHERE user='waitlist'").fetchone()[0] == 0
for game,questions in required.items():
    for question in questions:
        solve(small,'reserved',game,question)
issue(small,'reserved')
assert small.execute('SELECT id FROM tickets ORDER BY id').fetchall() == [(135,), (136,)]
print('PASS: registration closed, 4738 participants, 9476 unique ticket numbers, capacity.')
