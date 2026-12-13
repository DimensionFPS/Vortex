// Generate a self-contained PostgreSQL smoke test with temporary fixtures only.
// Run with node scripts/check-achievements.mjs | psql -v ON_ERROR_STOP=1 on a test DB with Supabase roles.
import {readFileSync} from 'node:fs';
const source = readFileSync(new URL('../supabase/migrations/20261213011000_vortex_achievements.sql',import.meta.url),'utf8');
const temporary = source.slice(6,source.lastIndexOf('commit;'))
  .replaceAll(/(dimension_private|public|auth)\./g,'pg_temp.')
  .replaceAll('create table pg_temp.', 'create temp table pg_temp.');
console.log(`begin;
create temp table users(id uuid primary key,created_at timestamptz default now());
create temp table member_profiles(owner_id uuid primary key, username text,published jsonb);
create temp table member_badges(member_id uuid,badge text);
create temp table social_connections(owner_id uuid);
create temp table cosmetic_grants(member_id uuid,cosmetic_id text);
create temp table cosmetic_rules(cosmetic_id text,exclusive boolean);
create function pg_temp.uid() returns uuid language sql as $$ select '00000000-0000-0000-0000-000000000001'::uuid $$;
create function pg_temp.dimension_is_invited() returns boolean language sql as $$select true$$;
create function pg_temp.require_member_owner() returns void language plpgsql as $$begin return; end;$$;
insert into pg_temp.users(id) values(pg_temp.uid());
insert into pg_temp.cosmetic_rules values('nameEffect:rainbow',true);
` + temporary + `
do $test$
declare
  config jsonb := '{"title":"Sample","metric":"links","goal":1,"description":"test","rarity":"Epic","icon":"star","enabled":true,"secret":true,"effects":["nameEffect:rainbow"]}';
  saved jsonb;
  award uuid;
  reply jsonb;
begin
  saved:=pg_temp.vortex_manage_achievements('save',config);
  award:=(saved#>>'{items,0,id}')::uuid;
  insert into pg_temp.member_profiles values(pg_temp.uid(),'sample','{}');
  reply:=pg_temp.vortex_achievements();
  if reply#>>'{items,0,title}' is not null or jsonb_array_length(reply->'locked')<>1 then raise exception 'secret'; end if;
  update pg_temp.member_profiles set published='{"customLinks":[{"label":"Track"}]}';
  reply:=pg_temp.vortex_achievements(award,true);
  if jsonb_array_length(reply->'locked')<>0 or reply#>>'{pins,0,title}' is distinct from 'Sample' then raise exception 'earn and pin'; end if;
  perform pg_temp.vortex_manage_achievements('revoke',jsonb_build_object('username','sample','id',award));
  reply:=pg_temp.vortex_achievements();
  if jsonb_array_length(reply->'locked')<>1 or jsonb_array_length(reply->'pins')<>0 then raise exception 'revoke'; end if;
  perform pg_temp.vortex_manage_achievements('grant',jsonb_build_object('username','sample','id',award));
  perform pg_temp.vortex_manage_achievements('retire',jsonb_build_object('id',award));
  perform pg_temp.vortex_manage_achievements('save',config||'{"title":"Second","backfill":true}'::jsonb);
  if jsonb_array_length(pg_temp.vortex_achievements()->'items')<>2 then raise exception 'backfill'; end if;
end;
$test$;
select 'ok' as tests;
rollback;`);
