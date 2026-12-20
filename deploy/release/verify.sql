-- Run only against a quiescent source or its isolated copy.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL TIME ZONE 'UTC';
DO $$
BEGIN
 IF EXISTS (SELECT FROM tickets t LEFT JOIN participants p ON p.id=t."user" WHERE p.id IS NULL)
 OR EXISTS (SELECT FROM tickets GROUP BY "user",kind HAVING count(*)>1)
 OR EXISTS (SELECT FROM tickets JOIN cancelled_tickets USING(id))
 OR EXISTS (SELECT FROM tickets t WHERE t.kind='activity' AND NOT EXISTS
    (SELECT FROM tickets r WHERE r.kind='registration' AND r."user"=t."user"))
 OR EXISTS (SELECT FROM tickets t FULL JOIN ticket_mail m ON m.ticket=t.id WHERE t.id IS NULL OR m.ticket IS NULL)
 OR EXISTS (SELECT FROM broadcast_posts b LEFT JOIN media m ON m.id=b.media_id
    WHERE nullif(b.media_id,'') IS NOT NULL AND m.id IS NULL)
 OR EXISTS (SELECT FROM media m LEFT JOIN media_upload_usage u ON m.key=u.object_key
    WHERE u.bytes IS DISTINCT FROM m.size OR u.owner IS DISTINCT FROM m."user")
 OR EXISTS (SELECT FROM media_upload_usage WHERE object_key='' AND (bytes<>0 OR owner IS NOT NULL))
 OR EXISTS (SELECT FROM broadcast_posts WHERE state='saving' OR delivery='sending')
 OR EXISTS (SELECT FROM ticket_mail WHERE state='sending' AND attempted>extract(epoch FROM now())*1000-120000)
 THEN RAISE EXCEPTION 'Broken relations or delivery in progress. Do not switch.'; END IF;
END $$;
-- Compare multisets including nulls, repeated rows, mail status, ID sequences and cancellation data.
SELECT format('SELECT %L,count(*),encode(sha256(convert_to(coalesce(string_agg(h, '''' ORDER BY h COLLATE "C"),''''),''UTF8'')),''hex'')
 FROM (SELECT encode(sha256(convert_to(to_jsonb(t)::text,''UTF8'')),''hex'') AS h FROM public.%I t) r',
 c.relname,c.relname)
FROM pg_class c WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p') ORDER BY c.relname COLLATE "C"
\gexec
SELECT format('SELECT %L,last_value,is_called FROM public.%I',relname,relname)
FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='S' ORDER BY relname COLLATE "C"
\gexec
COMMIT;
