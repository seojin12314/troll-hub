-- ============================================================================
-- TROLL | 증바람 모임 사이트 - Supabase 스키마
-- Supabase 대시보드 > SQL Editor 에 통째로 붙여넣고 Run 하세요. (처음 한 번)
-- 다시 실행해도 데이터가 지워지지 않게 만들었습니다(if not exists / or replace).
-- 3차 변경(운영진 관리: admin_log 테이블 + admin_* 함수), 4차 변경(배심원 질의 익명: case_records_view 함수,
-- case_records 직접 읽기 차단)도 같은 파일에 들어 있으니, 이미 실행했어도 한 번 더 Run 하세요.
-- ============================================================================

-- ───────────────────────── 테이블 ─────────────────────────

-- 모임원. 가입(auth.users) 때 트리거가 자동으로 만든다. role/status 는 본인이 못 바꾼다.
create table if not exists public.profiles (
  id              uuid primary key references auth.users(id) on delete cascade,
  nick            text not null check (nick ~ '^[0-9A-Za-z가-힣_-]{2,10}$'),
  role            text not null default 'member' check (role in ('member','admin')),
  tier            text not null default '언랭크',
  status          text not null default 'active' check (status in ('active','suspended','banned')),
  suspended_until timestamptz,
  joined_at       timestamptz not null default now()
);
create unique index if not exists profiles_nick_lower_uq on public.profiles (lower(nick));

-- 2차 변경: 최대 티어(peak_tier)·증바람 체감 티어(feel_tier). 이미 있는 회원은 현재 티어 값으로 채운다.
alter table public.profiles add column if not exists peak_tier text;
alter table public.profiles add column if not exists feel_tier text;
update public.profiles set peak_tier = tier where peak_tier is null;
update public.profiles set feel_tier = tier where feel_tier is null;
alter table public.profiles alter column peak_tier set default '언랭크';
alter table public.profiles alter column feel_tier set default '언랭크';
alter table public.profiles alter column peak_tier set not null;
alter table public.profiles alter column feel_tier set not null;

-- 모집(같이 할 사람)
create table if not exists public.parties (
  id         uuid primary key default gen_random_uuid(),
  kind       text not null check (kind in ('aram','game')),
  game       text not null check (char_length(game) between 1 and 20),
  title      text not null check (char_length(title) between 1 and 60),
  note       text not null default '' check (char_length(note) <= 500),
  starts_at  timestamptz not null,
  slots      int  not null check (slots between 2 and 20),
  host_id    uuid not null references public.profiles(id) on delete cascade,
  closed     boolean not null default false,
  created_at timestamptz not null default now()
);
-- 2차 변경: 증바람 방식(일반/내전)과 팀 결과. 예전 모집은 '일반'. (종합게임 모집에서는 mode 를 쓰지 않는다)
alter table public.parties add column if not exists mode  text not null default '일반';
alter table public.parties add column if not exists teams jsonb;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'parties_mode_chk') then
    alter table public.parties add constraint parties_mode_chk check (mode in ('일반','내전'));
  end if;
end $$;
create table if not exists public.party_members (
  party_id  uuid not null references public.parties(id) on delete cascade,
  user_id   uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (party_id, user_id)
);

-- 글 / 좋아요 / 댓글
create table if not exists public.posts (
  id         uuid primary key default gen_random_uuid(),
  board      text not null check (board in ('aram','game')),
  game       text not null default '' check (char_length(game) <= 20),
  title      text not null check (char_length(title) between 1 and 80),
  body       text not null check (char_length(body) between 1 and 5000),
  image      text,
  author_id  uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists posts_board_idx on public.posts (board, game, created_at desc);
create table if not exists public.post_likes (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  primary key (post_id, user_id)
);
create table if not exists public.comments (
  id         uuid primary key default gen_random_uuid(),
  post_id    uuid not null references public.posts(id) on delete cascade,
  body       text not null check (char_length(body) between 1 and 1000),
  author_id  uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists comments_post_idx on public.comments (post_id, created_at);

-- 사건 / 변론 기록
create table if not exists public.cases (
  id            uuid primary key default gen_random_uuid(),
  year          int  not null,
  seq           int  not null,
  no            text not null unique,                       -- 예: 2026트롤7
  title         text not null check (char_length(title) between 1 and 80),
  charge        text not null,
  body          text not null check (char_length(body) between 1 and 5000),
  plaintiff_id  uuid not null references public.profiles(id) on delete cascade,
  defendant_id  uuid not null references public.profiles(id) on delete cascade,
  status        text not null default '접수' check (status in ('접수','변론','투표','선고','기각')),
  created_at    timestamptz not null default now(),
  vote_ends_at  timestamptz,
  verdict       jsonb,                                       -- 선고 전에는 null
  unique (year, seq),
  check (plaintiff_id <> defendant_id)
);
create table if not exists public.case_records (
  id         uuid primary key default gen_random_uuid(),
  case_id    uuid not null references public.cases(id) on delete cascade,
  type       text not null check (type in ('statement','evidence','question','answer')),
  side       text not null check (side in ('plaintiff','defendant','juror')),
  author_id  uuid not null references public.profiles(id) on delete cascade,
  body       text not null check (char_length(body) between 1 and 3000),
  link       text not null default '' check (char_length(link) <= 500),
  image      text,
  created_at timestamptz not null default now()
);
create index if not exists case_records_case_idx on public.case_records (case_id, created_at);

-- 익명 투표. 본인 행만 볼 수 있다(운영진도 남의 표는 못 본다).
create table if not exists public.votes (
  case_id    uuid not null references public.cases(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  guilty     text not null check (guilty in ('plaintiff','defendant','none')),
  sentence   text not null check (sentence in ('무죄','경범죄','일반 범죄','중범죄','최고형')),
  created_at timestamptz not null default now(),
  primary key (case_id, user_id),
  check ((guilty = 'none' and sentence = '무죄')
      or (guilty in ('plaintiff','defendant') and sentence <> '무죄'))
);

-- 전과 기록(판결 함수만 쓴다)
create table if not exists public.member_records (
  id       uuid primary key default gen_random_uuid(),
  user_id  uuid not null references public.profiles(id) on delete cascade,
  case_id  uuid not null references public.cases(id) on delete cascade,
  case_no  text not null,
  sentence text not null,
  date     timestamptz not null default now()
);
create index if not exists member_records_user_idx on public.member_records (user_id, date desc);

-- 3차 변경: 운영 기록. 운영진 직접 조치가 자동으로 쌓인다(누구나 읽기, 쓰기는 아래 definer 함수 안에서만).
create table if not exists public.admin_log (
  id       uuid primary key default gen_random_uuid(),
  at       timestamptz not null default now(),
  by_nick  text not null,
  action   text not null,
  target   text not null default '',
  detail   text not null default ''
);
create index if not exists admin_log_at_idx on public.admin_log (at desc);

-- ───────────────────────── 도우미 함수 ─────────────────────────

-- 지금 글쓰기·투표 등이 가능한 사람인가(정지 기간이 끝났으면 가능으로 본다)
create or replace function public.is_active() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and (p.status = 'active'
           or (p.status = 'suspended' and p.suspended_until is not null and p.suspended_until <= now()))
  );
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin'
      and (p.status = 'active'
           or (p.status = 'suspended' and p.suspended_until is not null and p.suspended_until <= now()))
  );
$$;

-- 이 사건에 지금 내가 표를 던질 수 있는가(투표 중 + 시간 안 지남 + 당사자 아님 + 활동 가능)
create or replace function public.can_vote(p_case uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_active() and exists (
    select 1 from public.cases c
    where c.id = p_case and c.status = '투표'
      and c.vote_ends_at is not null and c.vote_ends_at > now()
      and c.plaintiff_id <> auth.uid() and c.defendant_id <> auth.uid()
  );
$$;

-- 정지 기간이 끝난 회원을 active 로 되돌린다(누구나 호출 가능, 화면이 열릴 때 부른다)
create or replace function public.release_suspensions() returns void
language sql security definer set search_path = public as $$
  update public.profiles set status = 'active', suspended_until = null
  where status = 'suspended' and suspended_until is not null and suspended_until <= now();
$$;

-- 총 표 수(누가 어디에 던졌는지는 알 수 없고 숫자만)
create or replace function public.case_vote_count(p_case uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.votes v
  join public.cases c on c.id = v.case_id
  where v.case_id = p_case and v.user_id not in (c.plaintiff_id, c.defendant_id);
$$;

create or replace function public.case_vote_counts(p_ids uuid[]) returns table (case_id uuid, n int)
language sql stable security definer set search_path = public as $$
  select v.case_id, count(*)::int from public.votes v
  join public.cases c on c.id = v.case_id
  where v.case_id = any(p_ids) and v.user_id not in (c.plaintiff_id, c.defendant_id)
  group by v.case_id;
$$;

-- 4차 변경: 법정 기록 읽기 전용 함수. case_records 테이블은 클라이언트가 직접 못 읽는다(아래 권한 정리 참고).
-- 배심원 질문(type='question')은 익명: author 는 숨기고 anon_no(그 사건에서 질문을 처음 올린 순서대로 1,2,3…)만 준다.
--   mine      = 내가 쓴 질문인가
--   real_id/real_nick = 지금 활동 중인 운영진이면서 그 사건의 당사자가 아닐 때만 채워진다
-- 당사자의 입장·증거·답변은 지금처럼 실명. 반환 형태가 바뀔 수 있어 먼저 지우고 다시 만든다.
drop function if exists public.case_records_view(uuid[]);
create function public.case_records_view(p_ids uuid[])
returns table (id uuid, case_id uuid, type text, side text, body text, link text, image text, created_at timestamptz,
               author_id uuid, author_nick text, anon_no int, mine boolean, real_id uuid, real_nick text)
language sql stable security definer set search_path = public as $$
  with nums as (
    select q.case_id, q.author_id,
           row_number() over (partition by q.case_id order by min(q.created_at), q.author_id)::int as n
    from public.case_records q
    where q.type = 'question' and q.case_id = any(p_ids)
    group by q.case_id, q.author_id
  )
  select r.id, r.case_id, r.type, r.side, r.body, r.link, r.image, r.created_at,
         case when r.type = 'question' then null else r.author_id end,
         case when r.type = 'question' then null else pa.nick end,
         case when r.type = 'question' then nu.n else null end,
         (r.type = 'question' and auth.uid() is not null and r.author_id = auth.uid()),
         case when r.type = 'question' and public.is_admin() and auth.uid() not in (c.plaintiff_id, c.defendant_id)
              then r.author_id else null end,
         case when r.type = 'question' and public.is_admin() and auth.uid() not in (c.plaintiff_id, c.defendant_id)
              then pa.nick else null end
  from public.case_records r
  join public.cases c on c.id = r.case_id
  left join public.profiles pa on pa.id = r.author_id
  left join nums nu on nu.case_id = r.case_id and nu.author_id = r.author_id
  where r.case_id = any(p_ids)
  order by r.created_at;
$$;

-- ───────────────────────── 가입 시 profile 자동 생성 ─────────────────────────
-- role/status 는 항상 기본값(member/active). 운영진 지정은 SQL 로 직접(README 참고).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_nick   text := normalize(btrim(coalesce(new.raw_user_meta_data->>'nick', '')), NFC);
  v_tier   text := btrim(coalesce(new.raw_user_meta_data->>'tier', ''));
  v_peak   text := btrim(coalesce(new.raw_user_meta_data->>'peak_tier', ''));
  v_feel   text := btrim(coalesce(new.raw_user_meta_data->>'feel_tier', ''));
  v_tiers  text[] := array['아이언','브론즈','실버','골드','플래티넘','에메랄드','다이아몬드','마스터 이상','언랭크'];
  v_gender text := lower(coalesce(new.raw_user_meta_data->>'gender', ''));
begin
  if v_nick !~ '^[0-9A-Za-z가-힣_-]{2,10}$' then
    raise exception '닉네임은 한글·영문·숫자·_·- 로 2~10자까지 쓸 수 있어요.';
  end if;
  if not (v_tier = any(v_tiers)) then raise exception '현재 티어를 골라 주세요.'; end if;
  if not (v_peak = any(v_tiers)) then raise exception '최대 티어를 골라 주세요.'; end if;
  if not (v_feel = any(v_tiers)) then raise exception '증바람 체감 티어를 골라 주세요.'; end if;
  if v_gender in ('male','남','m') and v_tier in ('아이언','브론즈','실버') then
    raise exception '남성은 골드 티어 이상부터 가입할 수 있어요.';
  end if;
  perform pg_advisory_xact_lock(7003);
  -- 5차: 운영진이 아직 한 명도 없으면 첫 가입자가 운영진
  insert into public.profiles (id, nick, tier, peak_tier, feel_tier, role)
  values (new.id, v_nick, v_tier, v_peak, v_feel,
          case when new.email_confirmed_at is not null and not exists (select 1 from public.profiles where role = 'admin')
               then 'admin' else 'member' end);
  return new;
exception when unique_violation then
  raise exception '이미 쓰는 닉네임이에요.';
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ───────────────────────── 모집 (정원 검사를 위해 함수로) ─────────────────────────

-- 예전(6개 인자) 버전은 지운다. 새 버전은 p_mode(일반/내전)를 받는다.
drop function if exists public.create_party(text, text, text, text, timestamptz, int);
create or replace function public.create_party(
  p_kind text, p_game text, p_title text, p_note text, p_starts_at timestamptz, p_slots int, p_mode text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_game text; v_mode text := '일반'; v_max int := 20;
begin
  if not public.is_active() then raise exception '로그인한 활동 중인 모임원만 모집글을 쓸 수 있어요.'; end if;
  if p_kind not in ('aram','game') then raise exception '모집 종류가 올바르지 않아요.'; end if;
  v_game := case when p_kind = 'aram' then '증바람' else btrim(coalesce(p_game, '')) end;
  if v_game = '' then raise exception '게임 이름을 입력해 주세요.'; end if;
  if char_length(v_game) > 20 then raise exception '게임 이름은 20자까지예요.'; end if;
  if btrim(coalesce(p_title, '')) = '' or char_length(btrim(p_title)) > 60 then raise exception '제목은 1~60자로 써 주세요.'; end if;
  if char_length(coalesce(p_note, '')) > 500 then raise exception '설명은 500자까지예요.'; end if;
  if p_starts_at is null then raise exception '시작 시간을 골라 주세요.'; end if;
  if p_kind = 'aram' then
    v_mode := coalesce(nullif(p_mode, ''), '일반');
    if v_mode not in ('일반','내전') then raise exception '증바람 방식은 일반이나 내전 중에서 골라 주세요.'; end if;
    v_max := case when v_mode = '내전' then 10 else 5 end;
  end if;
  if p_slots is null or p_slots < 2 or p_slots > v_max then
    if p_kind = 'aram' then raise exception '% 정원은 2~%명 사이로 정해 주세요.', v_mode, v_max;
    else raise exception '정원은 2~20명 사이로 정해 주세요.'; end if;
  end if;
  insert into public.parties (kind, mode, game, title, note, starts_at, slots, host_id)
  values (p_kind, v_mode, v_game, btrim(p_title), btrim(coalesce(p_note, '')), p_starts_at, p_slots, auth.uid())
  returning id into v_id;
  insert into public.party_members (party_id, user_id) values (v_id, auth.uid());
  return v_id;
end $$;

create or replace function public.join_party(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p public.parties%rowtype; n int;
begin
  if not public.is_active() then raise exception '로그인한 활동 중인 모임원만 참여할 수 있어요.'; end if;
  select * into p from public.parties where id = p_id for update;
  if not found then raise exception '모집글을 찾을 수 없어요.'; end if;
  if p.closed then raise exception '이미 마감된 모집이에요.'; end if;
  if exists (select 1 from public.party_members where party_id = p_id and user_id = auth.uid()) then
    raise exception '이미 참여 중이에요.';
  end if;
  select count(*) into n from public.party_members where party_id = p_id;
  if n >= p.slots then raise exception '정원이 가득 찼어요.'; end if;
  insert into public.party_members (party_id, user_id) values (p_id, auth.uid());
end $$;

create or replace function public.leave_party(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p public.parties%rowtype;
begin
  if not public.is_active() then raise exception '로그인한 활동 중인 모임원만 할 수 있어요.'; end if;
  select * into p from public.parties where id = p_id for update;
  if not found then raise exception '모집글을 찾을 수 없어요.'; end if;
  if p.host_id = auth.uid() then raise exception '방장은 나갈 수 없어요. 모집을 마감해 주세요.'; end if;
  delete from public.party_members where party_id = p_id and user_id = auth.uid();
  if not found then raise exception '참여 중이 아니에요.'; end if;
end $$;

create or replace function public.close_party(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p public.parties%rowtype;
begin
  if not public.is_active() then raise exception '로그인한 활동 중인 모임원만 할 수 있어요.'; end if;
  select * into p from public.parties where id = p_id for update;
  if not found then raise exception '모집글을 찾을 수 없어요.'; end if;
  if p.host_id <> auth.uid() and not public.is_admin() then raise exception '방장이나 운영진만 마감할 수 있어요.'; end if;
  update public.parties set closed = true where id = p_id;
end $$;

-- 팀 결과 저장: 방장·운영진만. 이름은 손님도 허용(회원 여부 안 봄), 각 1~10자, 합쳐 2~10명, 중복 불가. 다시 저장하면 덮어쓴다.
create or replace function public.save_teams(p_id uuid, p_a text[], p_b text[], p_method text) returns void
language plpgsql security definer set search_path = public as $$
declare p public.parties%rowtype; v_a text[]; v_b text[]; v_all text[]; v_nick text;
begin
  if not public.is_active() then raise exception '로그인한 활동 중인 모임원만 할 수 있어요.'; end if;
  select * into p from public.parties where id = p_id for update;
  if not found then raise exception '모집글을 찾을 수 없어요.'; end if;
  if p.host_id <> auth.uid() and not public.is_admin() then raise exception '방장이나 운영진만 팀을 저장할 수 있어요.'; end if;
  if p_method is null or p_method not in ('random','balance') then raise exception '팀 나누기 방식이 올바르지 않아요.'; end if;
  v_a := array(select normalize(btrim(x), NFC) from unnest(coalesce(p_a, '{}'::text[])) with ordinality as t(x, i) order by i);
  v_b := array(select normalize(btrim(x), NFC) from unnest(coalesce(p_b, '{}'::text[])) with ordinality as t(x, i) order by i);
  v_all := v_a || v_b;
  if exists (select 1 from unnest(v_all) x where x is null or char_length(x) not between 1 and 10) then
    raise exception '이름은 1~10자로 적어 주세요.';
  end if;
  if coalesce(cardinality(v_all), 0) < 2 or cardinality(v_all) > 10 then
    raise exception '팀 인원은 모두 합쳐 2~10명이어야 해요.';
  end if;
  if (select count(distinct lower(x)) from unnest(v_all) x) <> cardinality(v_all) then
    raise exception '같은 이름이 두 번 들어 있어요.';
  end if;
  select nick into v_nick from public.profiles where id = auth.uid();
  update public.parties
     set teams = jsonb_build_object('a', to_jsonb(v_a), 'b', to_jsonb(v_b), 'by', v_nick,
                                    'at', to_jsonb(now()), 'method', p_method,
                                    'count', coalesce((teams->>'count')::int, case when teams is null then 0 else 1 end) + 1)
   where id = p_id;
end $$;

-- ───────────────────────── 재판 ─────────────────────────

-- 사건 접수: 사건 번호 발급(2026트롤7), 원고는 나, 상태는 접수
create or replace function public.file_case(p_title text, p_charge text, p_defendant uuid, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_year int := extract(year from (now() at time zone 'Asia/Seoul'))::int; v_seq int; v_id uuid;
begin
  if not public.is_active() then raise exception '로그인한 활동 중인 모임원만 사건을 접수할 수 있어요.'; end if;
  if btrim(coalesce(p_title, '')) = '' or char_length(btrim(p_title)) > 80 then raise exception '사건 제목은 1~80자로 써 주세요.'; end if;
  if p_charge not in ('여미새·남미새 행위','분란 조장 및 분노조절 실패','고의적인 게임 방해','과도한 훈수 및 실력 비하',
                      '선을 넘는 장난','친목질 및 파벌 형성','기타 금지 행위','기타') then
    raise exception '혐의를 골라 주세요.';
  end if;
  if btrim(coalesce(p_body, '')) = '' or char_length(p_body) > 5000 then raise exception '사건 내용은 1~5000자로 써 주세요.'; end if;
  if p_defendant is null or not exists (select 1 from public.profiles where id = p_defendant) then raise exception '피고를 찾을 수 없어요.'; end if;
  if p_defendant = auth.uid() then raise exception '자기 자신을 고소할 수는 없어요.'; end if;
  perform pg_advisory_xact_lock(7001);
  select coalesce(max(seq), 0) + 1 into v_seq from public.cases where year = v_year;
  insert into public.cases (year, seq, no, title, charge, body, plaintiff_id, defendant_id)
  values (v_year, v_seq, v_year || '트롤' || v_seq, btrim(p_title), p_charge, btrim(p_body), auth.uid(), p_defendant)
  returning id into v_id;
  return v_id;
end $$;

-- 변론·증거·질문·답변 기록
create or replace function public.add_case_record(p_case uuid, p_type text, p_body text, p_link text, p_image text) returns uuid
language plpgsql security definer set search_path = public as $$
declare c public.cases%rowtype; v_side text; v_id uuid; v_link text := btrim(coalesce(p_link, ''));
begin
  if not public.is_active() then raise exception '로그인한 활동 중인 모임원만 기록을 남길 수 있어요.'; end if;
  select * into c from public.cases where id = p_case;
  if not found then raise exception '사건을 찾을 수 없어요.'; end if;
  if c.status in ('선고','기각') then raise exception '이미 끝난 사건이라 기록을 더 쓸 수 없어요.'; end if;
  v_side := case when auth.uid() = c.plaintiff_id then 'plaintiff' when auth.uid() = c.defendant_id then 'defendant' else 'juror' end;
  if v_side = 'juror' then
    if p_type <> 'question' then raise exception '당사자가 아닌 모임원은 질문만 남길 수 있어요.'; end if;
  elsif p_type not in ('statement','evidence','answer') then
    raise exception '당사자는 입장·증거·답변만 남길 수 있어요.';
  end if;
  if btrim(coalesce(p_body, '')) = '' or char_length(p_body) > 3000 then raise exception '내용은 1~3000자로 써 주세요.'; end if;
  if v_link <> '' and v_link !~* '^https?://' then raise exception '링크는 http:// 또는 https:// 로 시작해야 해요.'; end if;
  if char_length(v_link) > 500 then raise exception '링크가 너무 길어요.'; end if;
  if p_image is not null and p_image !~* '^(https?://|data:image/)' then raise exception '사진 주소가 올바르지 않아요.'; end if;
  insert into public.case_records (case_id, type, side, author_id, body, link, image)
  values (p_case, p_type, v_side, auth.uid(), btrim(p_body), v_link, p_image)
  returning id into v_id;
  return v_id;
end $$;

-- 진행(접수→변론→투표, 또는 기각): 당사자가 아닌 운영진만. '선고'는 close_vote 만 만들 수 있다.
create or replace function public.set_case_status(p_case uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare c public.cases%rowtype;
begin
  if not public.is_admin() then raise exception '운영진만 할 수 있어요.'; end if;
  select * into c from public.cases where id = p_case for update;
  if not found then raise exception '사건을 찾을 수 없어요.'; end if;
  if auth.uid() in (c.plaintiff_id, c.defendant_id) then raise exception '당사자인 운영진은 자기 사건을 진행할 수 없어요.'; end if;
  if p_status = '선고' then raise exception '선고는 투표를 마감하면 자동으로 이루어져요.'; end if;
  if not ((c.status = '접수' and p_status in ('변론','기각'))
       or (c.status = '변론' and p_status in ('투표','기각'))
       or (c.status = '투표' and p_status = '기각')) then
    raise exception '''%'' 단계에서 ''%''(으)로는 넘길 수 없어요.', c.status, p_status;
  end if;
  perform public.log_admin('사건 상태 변경', c.no || ' ' || c.title, c.status || ' → ' || p_status);
  update public.cases
     set status = p_status,
         vote_ends_at = case when p_status = '투표' then now() + interval '48 hours' else vote_ends_at end
   where id = p_case;
end $$;

-- 투표 마감 + 판결 + 처벌 반영
--  - 마감 시각이 지났으면 누구나(로그인 안 해도) 호출 가능
--  - 아직이면 당사자가 아닌 운영진만
--  - 유효표 3표 미만 → 징계 미확정 / 한쪽이 유효표 과반이어야 유죄
--  - 형량은 유죄 쪽 표 중 최다 형량(동률이면 가벼운 쪽)
--  - 경범죄·일반 범죄: 전과 기록만, 중범죄: 7일 정지, 최고형: 영구 추방
create or replace function public.close_vote(p_case uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c public.cases%rowtype;
  tp int; td int; tn int; valid int;
  v_guilty text := 'none'; v_sentence text := '무죄'; v_cnt int; v_reason text;
  v_ts jsonb; v_verdict jsonb; v_target uuid; v_early boolean := false;
begin
  select * into c from public.cases where id = p_case for update;
  if not found then raise exception '사건을 찾을 수 없어요.'; end if;
  if c.status = '선고' then return c.verdict; end if;          -- 이미 마감됨(중복 호출 안전)
  if c.status <> '투표' then raise exception '투표 중인 사건이 아니에요.'; end if;

  if c.vote_ends_at is not null and c.vote_ends_at > now() then
    if not public.is_admin() or auth.uid() in (c.plaintiff_id, c.defendant_id) then
      raise exception '아직 투표 시간이 남아 있어요. 당사자가 아닌 운영진만 먼저 마감할 수 있어요.';
    end if;
    v_early := true;                                              -- 운영진이 시간 전에 마감 → 운영 기록
  end if;

  select count(*) filter (where guilty = 'plaintiff'),
         count(*) filter (where guilty = 'defendant'),
         count(*) filter (where guilty = 'none')
    into tp, td, tn
    from public.votes where case_id = p_case and user_id not in (c.plaintiff_id, c.defendant_id);
  valid := tp + td + tn;

  select jsonb_build_object(
           '무죄',      count(*) filter (where sentence = '무죄'),
           '경범죄',    count(*) filter (where sentence = '경범죄'),
           '일반 범죄', count(*) filter (where sentence = '일반 범죄'),
           '중범죄',    count(*) filter (where sentence = '중범죄'),
           '최고형',    count(*) filter (where sentence = '최고형'))
    into v_ts
    from public.votes where case_id = p_case and user_id not in (c.plaintiff_id, c.defendant_id);

  if valid < 3 then
    v_reason := '유효표가 ' || valid || '표뿐이라 3표에 못 미쳐 징계를 확정하지 않습니다.';
  elsif tp * 2 > valid or td * 2 > valid then
    v_guilty := case when tp * 2 > valid then 'plaintiff' else 'defendant' end;
    select sentence, count(*)::int into v_sentence, v_cnt
      from public.votes
     where case_id = p_case and guilty = v_guilty and user_id not in (c.plaintiff_id, c.defendant_id)
     group by sentence
     order by count(*) desc,
              case sentence when '경범죄' then 1 when '일반 범죄' then 2 when '중범죄' then 3 else 4 end asc
     limit 1;
    v_reason := case when v_guilty = 'plaintiff' then '원고' else '피고' end
             || ' 유죄 ' || case when v_guilty = 'plaintiff' then tp else td end || '표로 유효표 ' || valid
             || '표의 과반이라 유죄, 형량은 가장 많이 나온 ''' || v_sentence || '''(' || v_cnt || '표)입니다.';
  elsif tn * 2 > valid then
    v_reason := '무죄 ' || tn || '표로 유효표 ' || valid || '표의 과반이라 혐의 없음으로 판단했습니다.';
  else
    v_reason := '어느 쪽도 유효표 ' || valid || '표의 과반에 이르지 못해 징계를 확정하지 않습니다.';
  end if;

  v_verdict := jsonb_build_object(
    'guilty', v_guilty, 'sentence', v_sentence, 'valid', valid,
    'tallyGuilty', jsonb_build_object('plaintiff', tp, 'defendant', td, 'none', tn),
    'tallySentence', v_ts, 'reason', v_reason);

  if v_early then
    perform public.log_admin('사건 상태 변경', c.no || ' ' || c.title, '투표 → 선고 (운영진이 투표 마감)');
  end if;
  update public.cases set status = '선고', verdict = v_verdict where id = p_case;

  if v_guilty <> 'none' then
    v_target := case when v_guilty = 'plaintiff' then c.plaintiff_id else c.defendant_id end;
    insert into public.member_records (user_id, case_id, case_no, sentence) values (v_target, c.id, c.no, v_sentence);
    if v_sentence = '최고형' then
      update public.profiles set status = 'banned', suspended_until = null where id = v_target;
    elsif v_sentence = '중범죄' then
      update public.profiles
         set status = 'suspended',
             suspended_until = greatest(now() + interval '7 days', coalesce(suspended_until, now()))
       where id = v_target and status <> 'banned';
    end if;
  end if;

  return v_verdict;
end $$;

-- ───────────────────────── 운영진 관리 (3차 변경) ─────────────────────────
-- 모두 security definer. 호출자가 지금 활동 가능한 운영진인지 함수 안에서 확인한다.
-- profiles 의 role/status 는 여전히 클라이언트가 직접 못 바꾼다(쓰기 정책 없음).

-- 운영 기록 한 줄 남기기(다른 함수 안에서만 부른다. 누구에게도 실행 권한을 주지 않는다)
create or replace function public.log_admin(p_action text, p_target text, p_detail text) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.admin_log (by_nick, action, target, detail)
  values (coalesce((select nick from public.profiles where id = auth.uid()), '(알 수 없음)'),
          p_action, coalesce(p_target, ''), coalesce(p_detail, ''));
end $$;

-- 성별은 공개 테이블(profiles)에 없고 가입 정보(auth)에만 있어서 운영진에게만 따로 보여 준다.
create or replace function public.admin_genders() returns table (id uuid, gender text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception '운영진만 할 수 있어요.'; end if;
  return query
    select u.id,
           case when lower(coalesce(u.raw_user_meta_data->>'gender', '')) in ('male','남','m') then 'male'
                when lower(coalesce(u.raw_user_meta_data->>'gender', '')) in ('female','여','f') then 'female'
                else null end
      from auth.users u;
end $$;

-- 권한·티어 수정. null 로 넘기면 그 항목은 그대로.
create or replace function public.admin_update_member(
  p_id uuid, p_role text, p_tier text, p_peak text, p_feel text
) returns void
language plpgsql security definer set search_path = public as $$
declare
  t public.profiles%rowtype;
  v_tiers text[] := array['아이언','브론즈','실버','골드','플래티넘','에메랄드','다이아몬드','마스터 이상','언랭크'];
  v_diff text[] := '{}';
  v_role_change boolean := false;
begin
  if not public.is_admin() then raise exception '운영진만 할 수 있어요.'; end if;
  perform pg_advisory_xact_lock(7002);
  select * into t from public.profiles where id = p_id for update;
  if not found then raise exception '모임원을 찾을 수 없어요.'; end if;
  if p_role is not null and p_role not in ('member','admin') then raise exception '권한 값이 올바르지 않아요.'; end if;
  if p_tier is not null and not (p_tier = any(v_tiers)) then raise exception '현재 티어 값이 올바르지 않아요.'; end if;
  if p_peak is not null and not (p_peak = any(v_tiers)) then raise exception '최대 티어 값이 올바르지 않아요.'; end if;
  if p_feel is not null and not (p_feel = any(v_tiers)) then raise exception '증바람 체감 티어 값이 올바르지 않아요.'; end if;

  v_role_change := p_role is not null and p_role <> t.role;
  if v_role_change and p_role = 'member' then
    if not exists (select 1 from public.profiles o
                    where o.role = 'admin' and o.id <> t.id
                      and (o.status = 'active'
                           or (o.status = 'suspended' and o.suspended_until is not null and o.suspended_until <= now()))) then
      raise exception '마지막 남은 운영진은 일반 회원으로 내릴 수 없어요.';
    end if;
  end if;

  if p_tier is not null and p_tier <> t.tier then v_diff := v_diff || ('현재 ' || t.tier || ' → ' || p_tier); end if;
  if p_peak is not null and p_peak <> t.peak_tier then v_diff := v_diff || ('최대 ' || t.peak_tier || ' → ' || p_peak); end if;
  if p_feel is not null and p_feel <> t.feel_tier then v_diff := v_diff || ('체감 ' || t.feel_tier || ' → ' || p_feel); end if;

  if v_role_change then
    update public.profiles set role = p_role where id = p_id;
    perform public.log_admin(case when p_role = 'admin' then '운영진 지정' else '운영진 해제' end, t.nick, '');
  end if;
  if cardinality(v_diff) > 0 then
    update public.profiles
       set tier = coalesce(p_tier, tier), peak_tier = coalesce(p_peak, peak_tier), feel_tier = coalesce(p_feel, feel_tier)
     where id = p_id;
    perform public.log_admin('티어 수정', t.nick, array_to_string(v_diff, ', '));
  end if;
end $$;

-- 활동 정지·추방·해제(복구). 자기 자신은 불가. 재판으로 추방된 회원의 복구도 가능(기록에 남음).
create or replace function public.admin_set_status(p_id uuid, p_status text, p_days int, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare t public.profiles%rowtype; v_reason text := btrim(coalesce(p_reason, ''));
begin
  if not public.is_admin() then raise exception '운영진만 할 수 있어요.'; end if;
  select * into t from public.profiles where id = p_id for update;
  if not found then raise exception '모임원을 찾을 수 없어요.'; end if;
  if t.id = auth.uid() then raise exception '자기 자신에게는 쓸 수 없어요.'; end if;
  if p_status is null or p_status not in ('active','suspended','banned') then raise exception '상태 값이 올바르지 않아요.'; end if;
  if p_status = 'suspended' and (p_days is null or p_days < 1 or p_days > 365) then
    raise exception '정지 기간은 1~365일 사이로 정해 주세요.';
  end if;
  if p_status <> 'active' and char_length(v_reason) < 2 then raise exception '사유를 2자 이상 적어 주세요.'; end if;
  if char_length(v_reason) > 200 then raise exception '사유는 200자까지예요.'; end if;
  if p_status = 'active' and t.status = 'active' then raise exception '이미 정상 상태인 모임원이에요.'; end if;
  if p_status = 'banned' and t.status = 'banned' then raise exception '이미 추방된 모임원이에요.'; end if;

  if p_status = 'suspended' then
    update public.profiles set status = 'suspended', suspended_until = now() + make_interval(days => p_days) where id = p_id;
    perform public.log_admin('활동 정지 ' || p_days || '일', t.nick, v_reason);
  elsif p_status = 'banned' then
    update public.profiles set status = 'banned', suspended_until = null where id = p_id;
    perform public.log_admin('추방', t.nick, v_reason);
  else
    update public.profiles set status = 'active', suspended_until = null where id = p_id;
    perform public.log_admin(case when t.status = 'banned' then '추방 복구' else '정지 해제' end, t.nick, v_reason);
  end if;
end $$;

-- 모집 삭제: 방장·운영진. 남의 모집을 지울 때만 운영 기록.
create or replace function public.delete_party(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p public.parties%rowtype;
begin
  if not public.is_active() then raise exception '로그인한 활동 중인 모임원만 할 수 있어요.'; end if;
  select * into p from public.parties where id = p_id for update;
  if not found then raise exception '모집글을 찾을 수 없어요.'; end if;
  if p.host_id <> auth.uid() and not public.is_admin() then raise exception '방장이나 운영진만 모집을 지울 수 있어요.'; end if;
  if p.host_id <> auth.uid() then perform public.log_admin('모집 삭제', p.title, ''); end if;
  delete from public.parties where id = p_id;
end $$;

-- 글 삭제: 글쓴이·운영진. 남의 글을 지울 때만 운영 기록. (화면은 테이블 직접 삭제 대신 이 함수를 쓴다)
create or replace function public.delete_post(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p public.posts%rowtype;
begin
  if not public.is_active() then raise exception '로그인한 활동 중인 모임원만 할 수 있어요.'; end if;
  select * into p from public.posts where id = p_id for update;
  if not found then raise exception '글을 찾을 수 없어요.'; end if;
  if p.author_id <> auth.uid() and not public.is_admin() then raise exception '글쓴이나 운영진만 지울 수 있어요.'; end if;
  if p.author_id <> auth.uid() then perform public.log_admin('글 삭제', p.title, ''); end if;
  delete from public.posts where id = p_id;
end $$;

create or replace function public.admin_stats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception '운영진만 할 수 있어요.'; end if;
  return jsonb_build_object(
    'members',     (select count(*) from public.profiles),
    -- 정지 기간이 지난 사람은 정상으로 센다(release_suspensions 가 아직 안 돌았어도)
    'active',      (select count(*) from public.profiles where status = 'active'
                      or (status = 'suspended' and suspended_until is not null and suspended_until <= now())),
    'suspended',   (select count(*) from public.profiles where status = 'suspended'
                      and (suspended_until is null or suspended_until > now())),
    'banned',      (select count(*) from public.profiles where status = 'banned'),
    'admins',      (select count(*) from public.profiles where role = 'admin'),
    'openParties', (select count(*) from public.parties where not closed),
    'openCases',   (select count(*) from public.cases where status in ('접수','변론','투표')),
    'votingCases', (select count(*) from public.cases where status = '투표'),
    'posts',       (select count(*) from public.posts));
end $$;

-- ───────────────────────── 권한(RLS) ─────────────────────────

alter table public.profiles       enable row level security;
alter table public.parties        enable row level security;
alter table public.party_members  enable row level security;
alter table public.posts          enable row level security;
alter table public.post_likes     enable row level security;
alter table public.comments       enable row level security;
alter table public.cases          enable row level security;
alter table public.case_records   enable row level security;
alter table public.votes          enable row level security;
alter table public.member_records enable row level security;
alter table public.admin_log      enable row level security;

-- 읽기는 로그인 없이도 가능(공개 사이트). 단 votes 는 본인 행만.
drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select using (true);
drop policy if exists parties_read on public.parties;
create policy parties_read on public.parties for select using (true);
drop policy if exists party_members_read on public.party_members;
create policy party_members_read on public.party_members for select using (true);
drop policy if exists posts_read on public.posts;
create policy posts_read on public.posts for select using (true);
drop policy if exists post_likes_read on public.post_likes;
create policy post_likes_read on public.post_likes for select using (true);
drop policy if exists comments_read on public.comments;
create policy comments_read on public.comments for select using (true);
drop policy if exists cases_read on public.cases;
create policy cases_read on public.cases for select using (true);
-- case_records 는 읽기 정책을 만들지 않는다(4차 변경: 질문자 익명). 위 case_records_view 함수로만 내려준다.
drop policy if exists case_records_read on public.case_records;
drop policy if exists member_records_read on public.member_records;
create policy member_records_read on public.member_records for select using (true);

drop policy if exists admin_log_read on public.admin_log;
create policy admin_log_read on public.admin_log for select using (true);   -- 운영 기록은 모두에게 공개

drop policy if exists votes_read_own on public.votes;
create policy votes_read_own on public.votes for select using (user_id = auth.uid());

-- profiles / parties / party_members / cases / case_records / member_records 는
-- 쓰기 정책을 일부러 만들지 않는다 → 위 함수(RPC)와 가입 트리거로만 바뀐다.
-- (profiles 의 role·status 를 본인이 못 바꾸는 이유)

-- 글: 로그인 + 활동 가능만 작성, 삭제는 글쓴이·운영진
drop policy if exists posts_insert on public.posts;
create policy posts_insert on public.posts for insert to authenticated
  with check (author_id = auth.uid() and public.is_active());
drop policy if exists posts_delete on public.posts;
create policy posts_delete on public.posts for delete to authenticated
  using (public.is_active() and (author_id = auth.uid() or public.is_admin()));

drop policy if exists post_likes_insert on public.post_likes;
create policy post_likes_insert on public.post_likes for insert to authenticated
  with check (user_id = auth.uid() and public.is_active());
drop policy if exists post_likes_delete on public.post_likes;
create policy post_likes_delete on public.post_likes for delete to authenticated
  using (user_id = auth.uid());

drop policy if exists comments_insert on public.comments;
create policy comments_insert on public.comments for insert to authenticated
  with check (author_id = auth.uid() and public.is_active());
drop policy if exists comments_delete on public.comments;
create policy comments_delete on public.comments for delete to authenticated
  using (public.is_active() and (author_id = auth.uid() or public.is_admin()));

-- 투표: 사건이 '투표' 상태이고 시간이 안 지났고 당사자가 아닐 때만 insert/update(다시 누르면 바꿈)
drop policy if exists votes_insert on public.votes;
create policy votes_insert on public.votes for insert to authenticated
  with check (user_id = auth.uid() and public.can_vote(case_id));
drop policy if exists votes_update on public.votes;
create policy votes_update on public.votes for update to authenticated
  using (user_id = auth.uid() and public.can_vote(case_id))
  with check (user_id = auth.uid() and public.can_vote(case_id));

-- ───────────────────────── 테이블·함수 권한 정리 ─────────────────────────

revoke insert, update, delete, truncate, references, trigger on all tables in schema public from anon, authenticated;
grant select on all tables in schema public to anon, authenticated;
revoke select on public.case_records from anon, authenticated;   -- 4차: 질문자 author_id 가 새지 않게 직접 읽기 차단
grant insert, delete on public.posts, public.comments, public.post_likes to authenticated;
grant insert, update on public.votes to authenticated;

-- 함수는 기본이 "모두 실행 가능"이라서 먼저 다 막고 필요한 것만 연다.
do $$
declare r record;
begin
  for r in select p.oid::regprocedure as f from pg_proc p where p.pronamespace = 'public'::regnamespace loop
    execute format('revoke all on function %s from public, anon, authenticated', r.f);
  end loop;
end $$;

grant execute on function
  public.create_party(text, text, text, text, timestamptz, int, text),
  public.join_party(uuid), public.leave_party(uuid), public.close_party(uuid),
  public.save_teams(uuid, text[], text[], text),
  public.file_case(text, text, uuid, text),
  public.add_case_record(uuid, text, text, text, text),
  public.set_case_status(uuid, text),
  public.admin_genders(), public.admin_update_member(uuid, text, text, text, text),
  public.admin_set_status(uuid, text, int, text), public.admin_stats(),
  public.delete_party(uuid), public.delete_post(uuid)
  to authenticated;
-- (log_admin 은 일부러 아무에게도 열지 않는다: 위 함수들 안에서만 호출된다)

-- 아래는 로그인 없이도 호출 가능해야 하는 것들(읽기용 집계, 시간 지난 사건의 자동 마감)
grant execute on function
  public.is_active(), public.is_admin(), public.can_vote(uuid),
  public.release_suspensions(),
  public.case_vote_count(uuid), public.case_vote_counts(uuid[]),
  public.case_records_view(uuid[]),
  public.close_vote(uuid)
  to anon, authenticated;

-- ───────────────────────── 사진 저장소 ─────────────────────────
-- 버킷 uploads: 누구나 주소로 볼 수 있고(공개), 올리기는 로그인한 활동 중 회원이 자기 폴더(<내 id>/...)에만.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('uploads', 'uploads', true, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

drop policy if exists uploads_insert_own on storage.objects;
create policy uploads_insert_own on storage.objects for insert to authenticated
  with check (bucket_id = 'uploads' and (storage.foldername(name))[1] = auth.uid()::text and public.is_active());
drop policy if exists uploads_delete_own on storage.objects;
create policy uploads_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'uploads' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

-- ───────────────────────── 5차 변경: 이메일 확인 없이 가입 + 첫 가입자 운영진 ─────────────────────────
-- 실제 서버(troll-hub 프로젝트)에는 migration "troll_hub_signup_member_and_first_admin" 으로 적용돼 있다.
-- 사이트는 sb.auth.signUp 대신 signup_member 함수를 부른 뒤 곧바로 로그인한다(대시보드의 Confirm email 을 끌 필요 없음).
-- handle_new_user 는 위 정의에 더해: 운영진이 한 명도 없을 때 가입한 첫 사람을 role='admin' 으로 만든다.
create or replace function public.signup_member(
  p_nick text, p_password text, p_tier text, p_peak text, p_feel text, p_gender text
) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_nick  text := normalize(btrim(coalesce(p_nick, '')), NFC);
  v_email text;
  v_id    uuid := gen_random_uuid();
  v_g     text := lower(btrim(coalesce(p_gender, '')));
begin
  if v_nick !~ '^[0-9A-Za-z가-힣_-]{2,10}$' then
    raise exception '닉네임은 한글·영문·숫자·_·- 로 2~10자까지 쓸 수 있어요.';
  end if;
  if p_password is null or char_length(p_password) < 6 then raise exception '비밀번호는 6자 이상이어야 해요.'; end if;
  if octet_length(p_password) > 72 then raise exception '비밀번호가 너무 길어요.'; end if;
  if v_g not in ('male','female') then raise exception '성별을 골라 주세요.'; end if;
  v_email := 'n' || encode(convert_to(lower(v_nick), 'UTF8'), 'hex') || '@troll.local';
  if exists (select 1 from public.profiles where lower(nick) = lower(v_nick))
     or exists (select 1 from auth.users where email = v_email) then
    raise exception '이미 쓰는 닉네임이에요.';
  end if;
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, email_change, email_change_token_new, recovery_token)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
          crypt(p_password, gen_salt('bf', 10)), now(),
          '{"provider":"email","providers":["email"]}'::jsonb,
          jsonb_build_object('nick', v_nick, 'tier', p_tier, 'peak_tier', p_peak, 'feel_tier', p_feel, 'gender', v_g),
          now(), now(), '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_id, v_id::text,
          jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true, 'phone_verified', false),
          'email', now(), now(), now());
  return v_id;
end $$;
revoke all on function public.signup_member(text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.signup_member(text, text, text, text, text, text) to anon, authenticated;
